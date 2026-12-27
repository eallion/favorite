import { apiError, toErrorResponse } from './_shared/_http.js';
import {
  getDb,
  getCatalogVersion,
  getSettingsMap,
  hasUsers,
  mapCategoryRow,
  mapLinkRow,
  unwrap,
} from './_shared/_db.js';
import { buildPublicSettings } from './_shared/_schemas.js';

// 普通 onRequest 入口：平台保留完整路径（/api/catalog），也不会把它识别为框架函数。
// 若在此文件出现 new Hono()，构建器会要求文件名必须是 [[name]]，否则静默跳过。

function catalogHeaders(etag) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
}

async function handleCatalog(context) {
  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    apiError(405, 'METHOD_NOT_ALLOWED', '只支持 GET 或 HEAD 请求');
  }
  const env = { ...(context.env || {}), __clientIp: context.clientIp || '' };
  const db = getDb(env);
  const [state, setupRequired] = await Promise.all([
    getCatalogVersion(db),
    hasUsers(db).then((v) => !v),
  ]);
  const etag = `W/"cv-${state.version}-${setupRequired ? 'setup' : 'ready'}"`;
  const ifNoneMatch = context.request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
    return new Response(null, { status: 304, headers: catalogHeaders(etag) });
  }

  const [linkRows, categoryRows, settingsRows] = await Promise.all([
    db.from('favorite_links').select('*'),
    db.from('favorite_categories').select('*').order('weight', { ascending: true }),
    getSettingsMap(db),
  ]);
  const links = (unwrap(linkRows) || []).map(mapLinkRow);
  const categories = (unwrap(categoryRows) || []).map((row) => mapCategoryRow(row));
  const settings = buildPublicSettings(settingsRows, env);
  const payload = {
    links,
    categories,
    settings,
    meta: {
      version: state.version,
      updatedAt: state.updatedAt,
      setupRequired,
    },
  };
  const body = method === 'HEAD' ? null : JSON.stringify(payload);
  return new Response(body, {
    status: 200,
    headers: catalogHeaders(etag),
  });
}

export const onRequest = async (context) => {
  try {
    return await handleCatalog(context);
  } catch (error) {
    return toErrorResponse(error);
  }
};
