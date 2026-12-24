import pLimit from 'p-limit';
import { safeFetchHeadOrGet } from './_ssrf.js';
import { ApiError } from './_http.js';

function classifyStatus(status) {
  if (status >= 200 && status < 400) return 'healthy';
  if (status === 404 || status === 410) return 'dead';
  if (status === 403 || status === 429 || status === 503) return 'blocked';
  if (status >= 500) return 'unreachable';
  return 'unreachable';
}

export async function checkSingleLinkHealth(link) {
  const checkedAt = new Date().toISOString();
  try {
    const result = await safeFetchHeadOrGet(link.url, { timeoutMs: 8000 });
    const status = classifyStatus(result.status);
    return {
      id: link.id,
      status,
      statusCode: result.status,
      error: status === 'healthy' ? null : `HTTP ${result.status}`,
      checkedAt,
    };
  } catch (error) {
    const message = error instanceof ApiError ? error.message : '请求失败';
    return {
      id: link.id,
      status: 'unreachable',
      statusCode: null,
      error: message.slice(0, 200),
      checkedAt,
    };
  }
}

export function applyHealthPolicy(links, results, features) {
  const hideAfter = Number(features?.deadLinkHideAfter || 0);
  const byId = new Map((links || []).map((link) => [link.id, link]));
  return (results || []).map((result) => {
    const link = byId.get(result.id);
    const failCount =
      result.status === 'dead' ? Number(link?.healthFailCount || 0) + 1 : 0;
    const update = { ...result, healthFailCount: failCount };
    if (hideAfter > 0 && failCount >= hideAfter) update.hidden = true;
    return update;
  });
}

export async function checkLinksHealth(links) {
  const limit = pLimit(5);
  return Promise.all(
    links.map((link) =>
      limit(async () => {
        try {
          return await checkSingleLinkHealth(link);
        } catch (error) {
          return {
            id: link.id,
            status: 'unreachable',
            statusCode: null,
            error: String(error?.message || '请求失败').slice(0, 200),
            checkedAt: new Date().toISOString(),
          };
        }
      }),
    ),
  );
}
