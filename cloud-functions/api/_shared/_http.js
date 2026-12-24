export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function apiError(status, code, message) {
  throw new ApiError(status, code, message);
}

export function jsonError(status, code, message) {
  return new Response(JSON.stringify({ error: message, code }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

// 统一错误响应：Hono 入口与普通 onRequest 入口共用同一套映射。
export function toErrorResponse(err) {
  if (err instanceof ApiError) {
    return jsonError(err.status, err.code, err.message);
  }
  // 不直接 import hono/http-exception：避免把 Hono 带进入口依赖图，导致普通函数入口被误判为框架函数。
  if (err && typeof err === 'object' && typeof err.status === 'number' && typeof err.getResponse === 'function') {
    return jsonError(err.status, 'HTTP_ERROR', err.message || '请求错误');
  }
  if (err?.name === 'ZodError' && Array.isArray(err.issues)) {
    const first = err.issues[0];
    return jsonError(400, 'VALIDATION_ERROR', first?.message || '请求参数不正确');
  }
  console.error('[api error]', err?.code || '', err?.message || err);
  return jsonError(500, 'INTERNAL_ERROR', '服务器内部错误');
}

export function setupErrorHandling(app) {
  app.notFound((c) => c.json({ error: '接口不存在', code: 'NOT_FOUND' }, 404));
  app.onError((err) => toErrorResponse(err));
}

export async function readJson(c) {
  try {
    return await c.req.json();
  } catch {
    apiError(400, 'INVALID_JSON', '无效的 JSON 请求体');
  }
}

export function parseCookiesHeader(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function getHeaderOrigin(c) {
  return c.req.header('origin') || '';
}

export function isHttps(c, env) {
  try {
    const appOrigin = env?.APP_ORIGIN || '';
    if (appOrigin.startsWith('https://')) return true;
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function checkOrigin(c, env, { allowExtension = false } = {}) {
  if (allowExtension) return;
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const origin = c.req.header('origin');
  const secFetchSite = (c.req.header('sec-fetch-site') || '').toLowerCase();
  const configured = (env?.APP_ORIGIN || '').replace(/\/$/, '');
  let expected = configured;
  if (!expected) {
    const reqUrl = new URL(c.req.url);
    const host = reqUrl.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      expected = reqUrl.origin;
    } else {
      apiError(503, 'APP_ORIGIN_MISSING', '服务端未配置 APP_ORIGIN');
    }
  }
  if (!origin) {
    if (secFetchSite === 'same-origin' && configured) return;
    apiError(403, 'CSRF_ORIGIN_MISSING', '缺少请求来源信息');
  }
  if (origin === 'null' || origin.replace(/\/$/, '') !== expected) {
    apiError(403, 'CSRF_ORIGIN_INVALID', '请求来源校验失败');
  }
}

export function requireValidOrigin(c, env, options) {
  checkOrigin(c, env, options);
}

export function parsePositiveInt(value, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function cacheHeaders(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    ...extra,
  };
}
