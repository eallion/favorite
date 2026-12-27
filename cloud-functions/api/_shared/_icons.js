import { fetchFaviconForDomain, fetchFaviconForLink } from './_favicon.js';
import {
  deleteBlobObjectByKey,
  extractBlobKeyFromUrl,
  isValidBlobKey,
  listBlobUsage,
  putImageBuffer,
} from './_blob.js';
import { apiError } from './_http.js';
import { getSetting, mapLinkRow, rpc, unwrap } from './_db.js';

export async function getFaviconCacheRow(db, domain) {
  return unwrap(
    await db.from('favorite_favicon_cache').select('*').eq('domain', domain).maybeSingle(),
  );
}

export async function cacheIconForLink(db, link, { force = false, iconSource = null } = {}) {
  if (!link?.id) apiError(400, 'LINK_MISSING', '缺少链接');
  const isBlobIcon =
    link.icon?.startsWith('/api/favicon?key=') ||
    link.edgeoneBlobUrl?.startsWith('/api/favicon?key=');
  if (!force) {
    if (link.icon?.startsWith('/icons/')) return { link, skipped: 'static' };
    if (isBlobIcon) return { link, skipped: 'cached' };
    if (
      !link.icon &&
      (link.iconType === 'upload-edgeone' ||
        link.iconType === 'upload-cloudflare' ||
        link.iconType === 'upload')
    ) {
      return { link, skipped: 'uploaded' };
    }
  } else if (link.icon?.startsWith('/icons/')) {
    return { link, skipped: 'static' };
  }
  let domain;
  try {
    domain = new URL(link.url).hostname;
  } catch {
    apiError(400, 'INVALID_LINK_URL', '无法解析链接域名');
  }
  const stored = await getSetting(db, 'icon', {}).catch(() => ({}));
  let fetched;
  if (iconSource) {
    fetched = await fetchFaviconForDomain(domain, { ...stored, source: iconSource });
  } else if (stored?.overrideLinkSource) {
    fetched = await fetchFaviconForDomain(domain, stored);
  } else {
    fetched = await fetchFaviconForLink(link, stored);
  }
  const storedBlob = await putImageBuffer(fetched.buffer, {
    prefix: 'favicon',
    basename: domain.replace(/[^a-z0-9.-]/g, '-'),
  });
  const oldKey = extractBlobKeyFromUrl(link.icon);
  unwrap(
    await db
      .from('favorite_links')
      .update({ icon: storedBlob.url, updated_at: new Date().toISOString() })
      .eq('id', link.id),
  );
  if (oldKey && oldKey !== storedBlob.key) {
    await cleanupBlobKeyIfUnreferenced(db, oldKey).catch(() => {});
  }
  const updated = unwrap(await db.from('favorite_links').select('*').eq('id', link.id).maybeSingle());
  return { link: mapLinkRow(updated), skipped: null, cached: true, key: storedBlob.key };
}

export async function fetchAndStoreIcon(
  db,
  { url, iconType = 'google', iconConfig = {}, customIconUrl = '' } = {},
) {
  if (!url) apiError(400, 'URL_REQUIRED', '缺少链接 URL');
  const stored = await getSetting(db, 'icon', {}).catch(() => ({}));
  const fetched = stored?.overrideLinkSource
    ? await fetchFaviconForDomain(url, stored)
    : await fetchFaviconForLink({ url, iconType, iconConfig, customIconUrl }, stored);
  const domain = fetched.domain || (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return 'icon';
    }
  })();
  const storedBlob = await putImageBuffer(fetched.buffer, {
    prefix: 'favicon',
    basename: domain.replace(/[^a-z0-9.-]/g, '-'),
  });
  return {
    url: storedBlob.url,
    key: storedBlob.key,
    mime: storedBlob.mime,
    source: fetched.source || iconType,
  };
}

export async function cleanupBlobKeyIfUnreferenced(db, key) {
  if (!key || !isValidBlobKey(key) || key.startsWith('snapshots/')) return false;
  const referenced = await isBlobKeyReferenced(db, key);
  if (referenced) return false;
  const { deleteBlobObject } = await import('./_blob.js');
  await deleteBlobObject(key);
  return true;
}

export async function isBlobKeyReferenced(db, key) {
  if (!key) return true;
  const cacheRow = unwrap(
    await db.from('favorite_favicon_cache').select('domain').eq('blob_key', key).limit(1),
  );
  if (Array.isArray(cacheRow) && cacheRow.length > 0) return true;

  const users = unwrap(await db.from('favorite_users').select('avatar_url'));
  if (Array.isArray(users)) {
    for (const row of users) {
      if (extractBlobKeyFromUrl(row.avatar_url) === key) return true;
    }
  }

  const links = unwrap(
    await db
      .from('favorite_links')
      .select('icon,custom_icon_url,edgeone_blob_url,cloudflare_r2_url'),
  );
  if (Array.isArray(links)) {
    for (const row of links) {
      for (const value of [row.icon, row.custom_icon_url, row.edgeone_blob_url, row.cloudflare_r2_url]) {
        if (extractBlobKeyFromUrl(value) === key) return true;
      }
    }
  }
  const settings = unwrap(await db.from('favorite_settings').select('value'));
  if (Array.isArray(settings)) {
    const needle = `/api/favicon?key=${encodeURIComponent(key)}`;
    const rawNeedle = key;
    const stack = settings.map((s) => s.value);
    while (stack.length) {
      const value = stack.pop();
      if (typeof value === 'string') {
        if (value.includes(needle)) return true;
        if (value.includes(rawNeedle) && value.includes('/api/favicon')) return true;
      } else if (Array.isArray(value)) {
        for (const item of value) stack.push(item);
      } else if (value && typeof value === 'object') {
        for (const item of Object.values(value)) stack.push(item);
      }
    }
  }
  return false;
}

export async function deleteLinkBlobsIfUnreferenced(db, links) {
  const keys = new Set();
  for (const link of links) {
    for (const value of [link.icon, link.customIconUrl, link.edgeoneBlobUrl, link.cloudflareR2Url]) {
      const key = extractBlobKeyFromUrl(value);
      if (key) keys.add(key);
    }
  }
  for (const key of keys) {
    await cleanupBlobKeyIfUnreferenced(db, key).catch(() => {});
  }
}

function collectKeysFromValue(value, keys) {
  if (typeof value === 'string') {
    const regex = /\/api\/favicon\?key=([^"'\s)]+)/g;
    let match;
    while ((match = regex.exec(value)) !== null) {
      try {
        keys.add(decodeURIComponent(match[1]));
      } catch {
        keys.add(match[1]);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectKeysFromValue(item, keys);
    return;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectKeysFromValue(item, keys);
  }
}

async function collectReferencedBlobKeys(db) {
  const keys = new Set();
  const cacheRows = unwrap(await db.from('favorite_favicon_cache').select('blob_key')) || [];
  for (const row of cacheRows) {
    if (row.blob_key) keys.add(row.blob_key);
  }
  const users = unwrap(await db.from('favorite_users').select('avatar_url')) || [];
  for (const row of users) {
    const key = extractBlobKeyFromUrl(row.avatar_url);
    if (key) keys.add(key);
  }
  const links = unwrap(
    await db
      .from('favorite_links')
      .select('icon,custom_icon_url,edgeone_blob_url,cloudflare_r2_url'),
  );
  if (Array.isArray(links)) {
    for (const row of links) {
      for (const value of [row.icon, row.custom_icon_url, row.edgeone_blob_url, row.cloudflare_r2_url]) {
        const key = extractBlobKeyFromUrl(value);
        if (key) keys.add(key);
      }
    }
  }
  const settings = unwrap(await db.from('favorite_settings').select('value'));
  if (Array.isArray(settings)) {
    for (const row of settings) collectKeysFromValue(row.value, keys);
  }
  return keys;
}

export async function getBlobStorageStats(db, env = {}) {
  const { blobs, totalBytes } = await listBlobUsage();
  const referenced = await collectReferencedBlobKeys(db);
  let referencedCount = 0;
  let orphanCount = 0;
  let orphanBytes = 0;
  for (const blob of blobs) {
    if (blob.key.startsWith('snapshots/') || referenced.has(blob.key)) {
      referencedCount += 1;
      continue;
    }
    orphanCount += 1;
    orphanBytes += blob.size;
  }
  const configuredLimit = Number(env?.BLOB_STORAGE_LIMIT_BYTES || 0);
  const limitBytes = Number.isFinite(configuredLimit) && configuredLimit > 0
    ? configuredLimit
    : 1024 * 1024 * 1024;
  return {
    usedBytes: totalBytes,
    limitBytes,
    remainingBytes: Math.max(0, limitBytes - totalBytes),
    blobCount: blobs.length,
    referencedCount,
    orphanCount,
    orphanBytes,
  };
}

export async function cleanupUnusedBlobs(db) {
  const { blobs } = await listBlobUsage();
  const referenced = await collectReferencedBlobKeys(db);
  const existingKeys = new Set(blobs.map((blob) => blob.key));
  const deletedKeys = new Set();
  const failedBlobs = [];
  let deletedBlobs = 0;
  let freedBytes = 0;
  for (const blob of blobs) {
    if (blob.key.startsWith('snapshots/') || referenced.has(blob.key)) continue;
    try {
      await deleteBlobObjectByKey(blob.key);
      deletedKeys.add(blob.key);
      deletedBlobs += 1;
      freedBytes += blob.size;
    } catch (error) {
      failedBlobs.push({ key: blob.key, error: error?.message || '删除失败' });
    }
  }
  const cacheRows = unwrap(await db.from('favorite_favicon_cache').select('domain,blob_key')) || [];
  const staleDomains = [];
  for (const row of cacheRows) {
    if (!existingKeys.has(row.blob_key) || deletedKeys.has(row.blob_key)) {
      staleDomains.push(row.domain);
    }
  }
  if (staleDomains.length > 0) {
    unwrap(await db.from('favorite_favicon_cache').delete().in('domain', staleDomains));
  }
  return {
    deletedBlobs,
    freedBytes,
    deletedCacheRows: staleDomains.length,
    failedBlobs,
  };
}

async function cleanupLegacyKv(env = {}) {
  const kv = env?.KV || env?.FAVORITE_KV || env?.STORAGE_KV || env?.KV_NAMESPACE;
  if (!kv || typeof kv.list !== 'function' || typeof kv.delete !== 'function') {
    return { configured: false, cleared: 0 };
  }
  let cleared = 0;
  let cursor;
  try {
    do {
      const result = cursor ? await kv.list({ cursor }) : await kv.list();
      const keys = Array.isArray(result?.keys) ? result.keys : Array.isArray(result) ? result : [];
      for (const item of keys) {
        const key = typeof item === 'string' ? item : item?.name || item?.key;
        if (!key) continue;
        await kv.delete(key);
        cleared += 1;
      }
      cursor = result?.list_complete === false ? result.cursor : undefined;
    } while (cursor);
    return { configured: true, cleared };
  } catch (error) {
    return { configured: true, cleared, error: error?.message || 'KV 清理失败' };
  }
}

export async function cleanupGlobalStorage(db, env = {}) {
  const errors = [];
  let blob = { deletedBlobs: 0, freedBytes: 0, deletedCacheRows: 0 };
  let postgres = { sessions: 0, challenges: 0, attempts: 0 };
  let kv = { configured: false, cleared: 0 };

  const [blobResult, pgResult, kvResult] = await Promise.allSettled([
    cleanupUnusedBlobs(db),
    rpc(db, 'favorite_cleanup_expired_auth_data', {}),
    cleanupLegacyKv(env),
  ]);

  if (blobResult.status === 'fulfilled') {
    blob = blobResult.value || blob;
    if (Array.isArray(blob.failedBlobs) && blob.failedBlobs.length > 0) {
      errors.push(`blob: ${blob.failedBlobs.length} 个文件删除失败（${blob.failedBlobs[0]?.error || '未知错误'}）`);
    }
  } else {
    errors.push(`blob: ${blobResult.reason?.message || '清理失败'}`);
  }

  if (pgResult.status === 'fulfilled') {
    const value = pgResult.value || {};
    postgres = {
      sessions: Number(value.sessions || 0),
      challenges: Number(value.challenges || 0),
      attempts: Number(value.attempts || 0),
    };
  } else {
    errors.push(`postgres: ${pgResult.reason?.message || '清理失败'}`);
  }

  if (kvResult.status === 'fulfilled') {
    kv = kvResult.value || kv;
    if (kv.error) errors.push(`kv: ${kv.error}`);
  } else {
    errors.push(`kv: ${kvResult.reason?.message || '清理失败'}`);
  }

  return {
    deletedBlobs: blob.deletedBlobs || 0,
    freedBytes: blob.freedBytes || 0,
    deletedCacheRows: blob.deletedCacheRows || 0,
    failedBlobs: blob.failedBlobs || [],
    postgres,
    kv: { configured: Boolean(kv.configured), cleared: Number(kv.cleared || 0) },
    errors,
  };
}
