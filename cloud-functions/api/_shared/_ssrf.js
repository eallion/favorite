import dns from 'node:dns';
import { Agent, fetch as undiciFetch } from 'undici';
import ipaddr from 'ipaddr.js';
import { ApiError } from './_http.js';

export function isPublicIp(address) {
  try {
    let ip = ipaddr.parse(String(address));
    if (ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) {
      ip = ip.toIPv4Address();
    }
    const range = ip.range();
    return range === 'unicast';
  } catch {
    return false;
  }
}

export function assertPublicHttpUrl(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new ApiError(400, 'INVALID_URL', 'URL 格式不正确');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ApiError(400, 'INVALID_URL_PROTOCOL', '只允许 http 或 https URL');
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new ApiError(400, 'SSRF_BLOCKED', '禁止访问本机或内网地址');
  }
  if (ipaddr.isValid(hostname) && !isPublicIp(hostname)) {
    throw new ApiError(400, 'SSRF_BLOCKED', '禁止访问本机或内网地址');
  }
  return url;
}

function safeLookup(hostname, options, callback) {
  const original = typeof options === 'object' && options ? options : {};
  const wantAll = Boolean(original.all);
  const lookupOptions = { ...original, all: true };
  dns.lookup(hostname, lookupOptions, (err, addresses) => {
    if (err) {
      callback(err);
      return;
    }
    const list = Array.isArray(addresses) ? addresses : [];
    const allowed = list.filter((item) => isPublicIp(item.address));
    if (allowed.length === 0) {
      callback(Object.assign(new Error('SSRF_BLOCKED'), { code: 'SSRF_BLOCKED' }));
      return;
    }
    if (wantAll) {
      callback(null, allowed);
    } else {
      callback(null, allowed[0].address, allowed[0].family);
    }
  });
}

export function createSafeDispatcher(timeoutMs = 8000) {
  return new Agent({
    connect: {
      timeout: timeoutMs,
      lookup: safeLookup,
    },
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
  });
}

function isRedirect(status) {
  return [301, 302, 303, 307, 308].includes(status);
}

export async function safeFetch(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    timeoutMs = 8000,
    maxRedirects = 5,
    body,
  } = opts;
  let current = assertPublicHttpUrl(url);
  let currentMethod = method;
  let currentBody = body;
  let currentHeaders = { ...(headers || {}) };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const dispatcher = createSafeDispatcher(timeoutMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await undiciFetch(current.toString(), {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        redirect: 'manual',
        dispatcher,
        signal: controller.signal,
      });
      if (isRedirect(response.status)) {
        const location = response.headers.get('location');
        try {
          await response.body?.cancel();
        } catch {
          // ignore cancel errors
        }
        await dispatcher.close().catch(() => {});
        clearTimeout(timer);
        if (!location) throw new ApiError(502, 'REDIRECT_MISSING_LOCATION', '上游重定向缺少 Location');
        const next = assertPublicHttpUrl(new URL(location, current).toString());
        if (next.origin !== current.origin) {
          const safeHeaders = {};
          for (const [key, value] of Object.entries(currentHeaders)) {
            if (!['authorization', 'cookie', 'proxy-authorization', 'x-api-key'].includes(key.toLowerCase())) {
              safeHeaders[key] = value;
            }
          }
          currentHeaders = safeHeaders;
        }
        current = next;
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentBody = undefined;
          const safeHeaders = {};
          for (const [key, value] of Object.entries(currentHeaders)) {
            if (!['content-type', 'content-length'].includes(key.toLowerCase())) safeHeaders[key] = value;
          }
          currentHeaders = safeHeaders;
        }
        continue;
      }
      // Keep dispatcher alive until caller consumes response body; provide close helper.
      return {
        response,
        finalUrl: current.toString(),
        async close() {
          clearTimeout(timer);
          await dispatcher.close().catch(() => {});
        },
      };
    } catch (error) {
      clearTimeout(timer);
      await dispatcher.close().catch(() => {});
      if (error instanceof ApiError) throw error;
      const message = String(error?.code || error?.message || error);
      if (message.includes('SSRF_BLOCKED')) {
        throw new ApiError(400, 'SSRF_BLOCKED', '禁止访问本机或内网地址');
      }
      if (error?.name === 'AbortError') {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', '上游请求超时');
      }
      throw new ApiError(502, 'UPSTREAM_ERROR', '上游请求失败');
    }
  }
  throw new ApiError(508, 'TOO_MANY_REDIRECTS', '上游重定向次数过多');
}

export async function readResponseBuffer(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new ApiError(413, 'UPSTREAM_TOO_LARGE', '上游响应过大');
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, 'UPSTREAM_TOO_LARGE', '上游响应过大');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function safeFetchBuffer(url, opts = {}) {
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const result = await safeFetch(url, opts);
  try {
    const buffer = await readResponseBuffer(result.response, maxBytes);
    return {
      response: result.response,
      buffer,
      finalUrl: result.finalUrl,
    };
  } finally {
    await result.close();
  }
}

export async function safeFetchHeadOrGet(url, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const probe = async (method) => {
    const result = await safeFetch(url, {
      method,
      headers: opts.headers || {},
      timeoutMs,
    });
    try {
      const status = result.response.status;
      const location = result.response.headers.get('location') || '';
      await result.response.body?.cancel().catch(() => {});
      return { status, finalUrl: result.finalUrl, location };
    } finally {
      await result.close();
    }
  };
  const head = await probe('HEAD');
  if (head.status === 405 || head.status === 501) {
    return probe('GET');
  }
  return head;
}
