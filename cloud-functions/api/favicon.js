import { apiError, toErrorResponse } from './_shared/_http.js';
import { getBlobImage, buildFaviconUrl, isValidBlobKey } from './_shared/_blob.js';
import { getFaviconCacheRow } from './_shared/_icons.js';
import { fetchFaviconForDomain, ICON_SOURCE_IDS, normalizeDomain } from './_shared/_favicon.js';
import { getDb, getSetting } from './_shared/_db.js';
import {
  getClientIpHash,
  isRateLimited,
  recordAttempt,
} from './_shared/_ratelimit.js';

// 普通 onRequest 入口：平台保留完整路径（/api/favicon），也不会把它识别为框架函数。
// 若在此文件出现 new Hono()，构建器会要求文件名必须是 [[name]]，否则静默跳过。

function iconHeaders(mime, cacheControl = 'public, max-age=31536000, immutable') {
  const headers = {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };
  if (mime === 'image/svg+xml') {
    headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  }
  return headers;
}

function noStore(body, status = 200) {
  return new Response(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function handleFavicon(context) {
  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    apiError(405, 'METHOD_NOT_ALLOWED', '只支持 GET 或 HEAD 请求');
  }
  const url = new URL(context.request.url);
  const key = url.searchParams.get('key');
  const domainInput = url.searchParams.get('domain');
  const env = { ...(context.env || {}), __clientIp: context.clientIp || '' };

  if (key) {
    try {
      const { bytes, mime } = await getBlobImage(key);
      return new Response(method === 'HEAD' ? null : bytes, {
        status: 200,
        headers: iconHeaders(mime),
      });
    } catch (error) {
      if (error?.status === 400) return noStore('Invalid Key', 400);
      if (error?.status !== 404) {
        console.error('[favicon key error]', error?.message || error);
      }
      return noStore('File Not Found', 404);
    }
  }

  if (domainInput) {
    let domain;
    try {
      domain = normalizeDomain(domainInput);
    } catch {
      return noStore('Invalid Domain', 400);
    }
    const db = getDb(env);
    const ipHash = getClientIpHash({ env });
    const limited = await isRateLimited(db, 'favicon_fetch', domain, ipHash, {
      identifier: 20,
      ip: 100,
    }).catch(() => false);
    if (limited) {
      return new Response(null, {
        status: 302,
        headers: { Location: '/favicon.ico', 'Cache-Control': 'no-store' },
      });
    }
    try {
      const stored = await getSetting(db, 'icon', {}).catch(() => ({}));
      const sourceParam = url.searchParams.get('source');
      const overrideGlobal = stored?.overrideLinkSource === true;
      const useSourceParam =
        !overrideGlobal && sourceParam && ICON_SOURCE_IDS.includes(sourceParam);
      const iconSettings = useSourceParam ? { ...stored, source: sourceParam } : stored;
      const useCached =
        !sourceParam || (overrideGlobal && stored?.source === 'upload-edgeone');
      if (useCached) {
        const cached = await getFaviconCacheRow(db, domain);
        if (cached?.blob_key && isValidBlobKey(cached.blob_key)) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: buildFaviconUrl(cached.blob_key),
              'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
            },
          });
        }
      }
      const fetched = await fetchFaviconForDomain(domain, iconSettings);
      return new Response(method === 'HEAD' ? null : fetched.buffer, {
        status: 200,
        headers: iconHeaders(fetched.mime, 'public, max-age=60, stale-while-revalidate=300'),
      });
    } catch (error) {
      await recordAttempt(db, 'favicon_fetch', domain, ipHash).catch(() => {});
      if (error?.status && error.status !== 502) {
        console.warn('[favicon domain error]', error.code || '', error.message || '');
      }
      return new Response(null, {
        status: 302,
        headers: { Location: '/favicon.ico', 'Cache-Control': 'no-store' },
      });
    }
  }

  apiError(400, 'FAVICON_PARAM_REQUIRED', '需要 key 或 domain 参数');
}

export const onRequest = async (context) => {
  try {
    return await handleFavicon(context);
  } catch (error) {
    return toErrorResponse(error);
  }
};
