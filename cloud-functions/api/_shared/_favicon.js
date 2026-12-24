import { parseDocument } from 'htmlparser2';
import { assertPublicHttpUrl, safeFetchBuffer, safeFetch } from './_ssrf.js';
import { getBlobStore, sniffImage } from './_blob.js';
import { ApiError } from './_http.js';

const HTML_MAX_BYTES = 1024 * 1024;
const ICON_MAX_BYTES = 2 * 1024 * 1024;

export function normalizeDomain(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) throw new ApiError(400, 'MISSING_DOMAIN', '缺少域名');
  if (raw.length > 300) throw new ApiError(400, 'INVALID_DOMAIN', '域名过长');
  let hostname = raw;
  try {
    const candidate = raw.includes('://') ? raw : `https://${raw}`;
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('protocol');
    }
    hostname = url.hostname.toLowerCase();
  } catch {
    throw new ApiError(400, 'INVALID_DOMAIN', '域名格式不正确');
  }
  hostname = hostname.replace(/^\[|\]$/g, '');
  if (!hostname || hostname.length > 253 || hostname === 'localhost' || hostname.endsWith('.local')) {
    throw new ApiError(400, 'INVALID_DOMAIN', '域名格式不正确');
  }
  // Reuse public URL validation for IP literal/private host checks.
  assertPublicHttpUrl(`https://${hostname}/`);
  return hostname;
}

function findIconHref(html, baseUrl) {
  const doc = parseDocument(html, { decodeEntities: true });
  const candidates = [];
  const visit = (node) => {
    if (!node) return;
    if (node.type === 'tag' && node.name === 'link' && node.attribs) {
      const rel = String(node.attribs.rel || '').toLowerCase();
      const href = String(node.attribs.href || '').trim();
      if (href && (rel.includes('icon') || rel.includes('apple-touch-icon'))) {
        const score = rel === 'icon' || rel === 'shortcut icon' ? 3 : rel.includes('apple-touch-icon') ? 2 : 1;
        try {
          candidates.push({ href: new URL(href, baseUrl).toString(), score });
        } catch {
          // ignore invalid href
        }
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) visit(child);
    }
  };
  visit(doc);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.href || '';
}

const FAVICON_PROVIDERS = {
  google: (domain) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
  gstatic: (domain) =>
    `https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(`https://${domain}`)}&size=128`,
  faviconextractor: (domain) =>
    `https://www.faviconextractor.com/favicon/${encodeURIComponent(domain)}?larger=true`,
  duckduckgo: (domain) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
  iconhorse: (domain) => `https://icon.horse/icon/${encodeURIComponent(domain)}`,
  faviconim: (domain) => `https://favicon.im/${encodeURIComponent(domain)}`,
  yandex: (domain) => `https://favicon.yandex.net/favicon/${encodeURIComponent(domain)}`,
  bitwarden: (domain) => `https://icons.bitwarden.net/${encodeURIComponent(domain)}/icon.png`,
};

export const ICON_SOURCE_IDS = [
  'upload-edgeone',
  'google',
  'faviconextractor',
  'duckduckgo',
  'iconhorse',
  'faviconim',
  'yandex',
  'gstatic',
  'bitwarden',
  'customurl',
  'customapi',
];

function sanitizeHeaders(headers) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return {};
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!key || typeof value !== 'string') continue;
    if (!/^[a-zA-Z0-9-]+$/.test(key)) continue;
    out[key] = value.slice(0, 1024);
  }
  return out;
}

async function tryFetchImage(url, source, extraHeaders = {}) {
  try {
    const result = await safeFetchBuffer(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; favorite/1.0)',
        Accept: 'image/*,*/*;q=0.8',
        ...sanitizeHeaders(extraHeaders),
      },
      timeoutMs: 8000,
      maxBytes: ICON_MAX_BYTES,
    });
    if (!result.response.ok) return null;
    const { mime } = await sniffImage(result.buffer);
    return { buffer: result.buffer, mime, source };
  } catch {
    return null;
  }
}

function buildCustomUrl(config, domain, pageUrl) {
  const template = String(config?.url || '').trim();
  if (!template) return '';
  return template
    .replace(/\{domain\}/g, encodeURIComponent(domain))
    .replace(/\{url\}/g, encodeURIComponent(pageUrl));
}

function buildCustomApiUrl(config, domain, pageUrl) {
  const base = String(config?.url || '').trim();
  if (!base) return '';
  if (base.includes('{domain}') || base.includes('{url}')) {
    return buildCustomUrl({ url: base }, domain, pageUrl);
  }
  const param = config?.param === 'URL' ? 'url' : 'domain';
  const value = param === 'url' ? pageUrl : domain;
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}${param}=${encodeURIComponent(value)}`;
}

async function fetchSiteIcon(domain, pageUrl) {
  let html = '';
  let finalPageUrl = pageUrl;
  try {
    const result = await safeFetchBuffer(pageUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; favorite/1.0)',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      timeoutMs: 8000,
      maxBytes: HTML_MAX_BYTES,
    });
    finalPageUrl = result.finalUrl || pageUrl;
    const contentType = (result.response.headers.get('content-type') || '').toLowerCase();
    if (result.response.ok && (!contentType || contentType.includes('html') || contentType.includes('xml'))) {
      html = new TextDecoder('utf-8').decode(result.buffer);
    }
  } catch {
    // Continue with direct favicon.ico fallback below.
  }

  if (html) {
    const href = findIconHref(html, finalPageUrl);
    if (href) {
      const direct = await tryFetchImage(href, 'site-html');
      if (direct) return { ...direct, domain };
    }
  }

  const directIco = await tryFetchImage(`https://${domain}/favicon.ico`, 'site-favicon-ico');
  if (directIco) return { ...directIco, domain };
  return null;
}

export async function fetchFaviconForDomain(inputDomain, iconConfig = {}) {
  const domain = normalizeDomain(inputDomain);
  const pageUrl = `https://${domain}/`;
  const source = String(iconConfig?.source || 'google');
  const customUrl = buildCustomUrl(iconConfig?.customurl, domain, pageUrl);
  const customApiUrl = buildCustomApiUrl(iconConfig?.customapi, domain, pageUrl);
  const customApiHeaders = sanitizeHeaders(iconConfig?.customapi?.headers);

  const tryProvider = async (id) => {
    if (id === 'customurl') {
      if (!customUrl) return null;
      return tryFetchImage(customUrl, 'customurl');
    }
    if (id === 'customapi') {
      if (!customApiUrl) return null;
      return tryFetchImage(customApiUrl, 'customapi', customApiHeaders);
    }
    const builder = FAVICON_PROVIDERS[id];
    if (!builder) return null;
    return tryFetchImage(builder(domain), id);
  };

  const buildFallbackProviders = (exclude = '') => {
    const list = [];
    if (iconConfig?.customurl?.enabled && customUrl && exclude !== 'customurl') list.push('customurl');
    if (iconConfig?.faviconextractor?.enabled !== false && exclude !== 'faviconextractor') {
      list.push('faviconextractor');
    }
    if (iconConfig?.google?.enabled !== false && exclude !== 'google') list.push('google');
    return list;
  };

  const tryProviders = async (ids) => {
    for (const id of ids) {
      const found = await tryProvider(id);
      if (found) return { ...found, domain };
    }
    return null;
  };

  const isAutoSource = source === 'google' || source === 'upload-edgeone' || !ICON_SOURCE_IDS.includes(source);
  if (!isAutoSource) {
    const primary = await tryProvider(source);
    if (primary) return { ...primary, domain };
  }

  const siteIcon = await fetchSiteIcon(domain, pageUrl);
  if (siteIcon) return siteIcon;

  const fallback = await tryProviders(buildFallbackProviders(isAutoSource ? '' : source));
  if (fallback) return fallback;

  throw new ApiError(502, 'FAVICON_FETCH_FAILED', '无法获取网站图标');
}

export async function fetchFaviconForLink(link, globalConfig = {}) {
  const domain = normalizeDomain(link?.url);
  const pageUrl = `https://${domain}/`;
  const iconType = String(link?.iconType || '');
  const iconConfig = link?.iconConfig && typeof link.iconConfig === 'object' ? link.iconConfig : {};

  if (iconType === 'customurl') {
    const customUrl = String(
      link?.customIconUrl || iconConfig.customUrl || link?.icon || '',
    ).trim();
    if (customUrl && /^https?:\/\//i.test(customUrl)) {
      const fetched = await tryFetchImage(customUrl, 'customurl');
      if (fetched) return { ...fetched, domain };
      throw new ApiError(502, 'FAVICON_FETCH_FAILED', '自定义图标下载失败');
    }
  }

  if (iconType === 'customapi') {
    const base = String(iconConfig.customApiUrl || iconConfig.customUrl || '').trim();
    if (base) {
      const param = iconConfig.customApiParam === 'DOMAIN' ? 'DOMAIN' : 'URL';
      const customApiUrl = buildCustomApiUrl({ url: base, param }, domain, pageUrl);
      const fetched = await tryFetchImage(
        customApiUrl,
        'customapi',
        sanitizeHeaders(iconConfig.headers),
      );
      if (fetched) return { ...fetched, domain };
      throw new ApiError(502, 'FAVICON_FETCH_FAILED', '自定义 API 图标下载失败');
    }
  }

  const source = ICON_SOURCE_IDS.includes(iconType)
    ? iconType
    : String(globalConfig?.source || 'google');
  return fetchFaviconForDomain(domain, { ...globalConfig, source });
}

export async function testFaviconSource(source, iconConfig = {}, domain = 'example.com') {
  const id = String(source || '');
  const started = Date.now();
  if (!ICON_SOURCE_IDS.includes(id)) {
    return { source: id, ok: false, latencyMs: 0, message: '不支持的图标来源' };
  }
  if (id === 'upload-edgeone') {
    try {
      const store = getBlobStore();
      await store.list({ prefix: 'favicon/', limit: 1 });
      return {
        source: id,
        ok: true,
        latencyMs: Date.now() - started,
        message: 'EdgeOne Blob 可用',
      };
    } catch (error) {
      return {
        source: id,
        ok: false,
        latencyMs: Date.now() - started,
        message: String(error?.message || 'EdgeOne Blob 不可用').slice(0, 200),
      };
    }
  }

  const pageUrl = `https://${domain}/`;
  let url = '';
  let headers = {};
  if (id === 'customurl') {
    url = buildCustomUrl(iconConfig?.customurl, domain, pageUrl);
    if (!url) {
      return { source: id, ok: false, latencyMs: 0, message: '未配置自定义 URL' };
    }
  } else if (id === 'customapi') {
    url = buildCustomApiUrl(iconConfig?.customapi, domain, pageUrl);
    if (!url) {
      return { source: id, ok: false, latencyMs: 0, message: '未配置自定义 API' };
    }
    headers = sanitizeHeaders(iconConfig?.customapi?.headers);
  } else {
    const builder = FAVICON_PROVIDERS[id];
    if (!builder) {
      return { source: id, ok: false, latencyMs: 0, message: '不支持的图标来源' };
    }
    url = builder(domain);
  }

  const found = await tryFetchImage(url, id, headers);
  return {
    source: id,
    ok: Boolean(found),
    latencyMs: Date.now() - started,
    message: found ? '连接成功' : '连接失败',
  };
}

export async function testFaviconSources(sources, iconConfig = {}) {
  const requested = Array.isArray(sources) ? sources.filter((id) => ICON_SOURCE_IDS.includes(id)) : [];
  const ids = requested.length > 0 ? requested : ICON_SOURCE_IDS;
  return Promise.all(ids.map((id) => testFaviconSource(id, iconConfig)));
}

export async function fetchHtmlTitleOrPage(url) {
  // Reserved for future metadata enrichment; kept small and safe.
  const result = await safeFetch(url, { method: 'HEAD', timeoutMs: 5000 });
  try {
    return result.response.status;
  } finally {
    await result.response.body?.cancel().catch(() => {});
    await result.close();
  }
}
