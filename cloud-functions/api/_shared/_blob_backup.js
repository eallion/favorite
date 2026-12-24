import { DEFAULT_BACKUP_STORE_NAME, getBackupBlobStore } from './_blob.js';
import { apiError } from './_http.js';

const BACKUP_PREFIX = 'backups/';
const BACKUP_INDEX_KEY = 'backups/index.json';
const LEGACY_BACKUP_KEY = 'favorite_backup.json';

function sanitizeVersionId(value) {
  const id = String(value || '').trim();
  if (!id) return '';
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(id)) {
    apiError(400, 'INVALID_BACKUP_VERSION', '备份版本标识不正确');
  }
  return id;
}

function versionKey(id) {
  return `${BACKUP_PREFIX}${id}.json`;
}

function createVersionId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:T.]/g, '').slice(0, 17);
  const random = Math.random().toString(36).slice(2, 6);
  return `${stamp}-${random}`;
}

function payloadSize(payload) {
  try {
    return new TextEncoder().encode(JSON.stringify(payload ?? {})).byteLength;
  } catch {
    return 0;
  }
}

function buildVersionMeta(id, key, payload) {
  const links = Array.isArray(payload?.links) ? payload.links.length : 0;
  const categories = Array.isArray(payload?.categories) ? payload.categories.length : 0;
  const iconCount = Array.isArray(payload?.uploadedIcons) ? payload.uploadedIcons.length : 0;
  return {
    id,
    key,
    createdAt: typeof payload?.createdAt === 'string' ? payload.createdAt : null,
    size: payloadSize(payload),
    includeIcons: payload?.includeIcons !== false,
    linkCount: links,
    categoryCount: categories,
    iconCount,
    legacy: id === 'legacy',
  };
}

function sortVersions(versions) {
  return [...versions].sort((a, b) => {
    const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
    return bTime - aTime || String(b.id).localeCompare(String(a.id));
  });
}

async function readIndex(store) {
  try {
    const index = await store.get(BACKUP_INDEX_KEY, { type: 'json' });
    if (Array.isArray(index?.versions)) return index.versions;
    if (Array.isArray(index)) return index;
  } catch {
    // Index may not exist yet.
  }
  return null;
}

async function writeIndex(store, versions) {
  await store.setJSON(BACKUP_INDEX_KEY, { versions });
}

async function listVersionKeys(store) {
  const result = await store.list({ prefix: BACKUP_PREFIX });
  const blobs = Array.isArray(result?.blobs)
    ? result.blobs
    : Array.isArray(result)
      ? result
      : [];
  return blobs
    .map((blob) => (typeof blob === 'string' ? blob : blob?.key))
    .filter(
      (key) =>
        typeof key === 'string' &&
        key.startsWith(BACKUP_PREFIX) &&
        key.endsWith('.json') &&
        key !== BACKUP_INDEX_KEY,
    );
}

async function loadVersions(store) {
  const indexed = await readIndex(store);
  if (indexed) return sortVersions(indexed);
  const keys = await listVersionKeys(store);
  const versions = [];
  for (const key of keys) {
    try {
      const payload = await store.get(key, { type: 'json' });
      if (!payload) continue;
      const id = key.slice(BACKUP_PREFIX.length, -'.json'.length);
      versions.push(buildVersionMeta(id, key, payload));
    } catch {
      // Skip unreadable version entries.
    }
  }
  return sortVersions(versions);
}

async function readLegacyVersion(store) {
  try {
    const payload = await store.get(LEGACY_BACKUP_KEY, { type: 'json' });
    if (!payload) return null;
    return { payload, meta: buildVersionMeta('legacy', LEGACY_BACKUP_KEY, payload) };
  } catch {
    return null;
  }
}

export async function runBlobBackupAction(env, body) {
  const storeName = String(body?.config?.storeName || env?.BLOB_BACKUP_STORE || DEFAULT_BACKUP_STORE_NAME).trim();
  const store = getBackupBlobStore(storeName);

  try {
    if (body.operation === 'check') {
      await store.list({ prefix: BACKUP_PREFIX, limit: 1 });
      return { success: true, storeName };
    }
    if (body.operation === 'list') {
      const versions = await loadVersions(store);
      const legacy = await readLegacyVersion(store);
      const all = legacy ? [...versions, legacy.meta] : versions;
      return { success: true, storeName, versions: sortVersions(all) };
    }
    if (body.operation === 'upload') {
      const rawPayload = body.payload && typeof body.payload === 'object' ? body.payload : {};
      const includeIcons =
        typeof body.includeIcons === 'boolean'
          ? body.includeIcons
          : rawPayload.includeIcons !== false;
      const payload = {
        ...rawPayload,
        includeIcons,
        uploadedIcons: includeIcons && Array.isArray(rawPayload.uploadedIcons)
          ? rawPayload.uploadedIcons
          : [],
      };
      const id = createVersionId();
      const key = versionKey(id);
      const createdAt = new Date().toISOString();
      const versionPayload = { ...payload, version: id, createdAt };
      await store.setJSON(key, versionPayload);
      const meta = buildVersionMeta(id, key, versionPayload);
      const existing = await loadVersions(store);
      await writeIndex(store, [meta, ...existing.filter((item) => item.id !== id)]);
      return { success: true, storeName, version: meta };
    }
    if (body.operation === 'download') {
      const versionId = sanitizeVersionId(body.versionId);
      if (versionId) {
        const key = versionId === 'legacy' ? LEGACY_BACKUP_KEY : versionKey(versionId);
        const data = await store.get(key, { type: 'json' });
        if (!data) apiError(404, 'BLOB_BACKUP_NOT_FOUND', '备份版本不存在');
        return data;
      }
      const versions = await loadVersions(store);
      for (const version of versions) {
        const data = await store.get(version.key, { type: 'json' });
        if (data) return data;
      }
      const legacy = await readLegacyVersion(store);
      if (legacy) return legacy.payload;
      apiError(404, 'BLOB_BACKUP_NOT_FOUND', '备份文件不存在');
    }
    if (body.operation === 'delete') {
      const versionId = sanitizeVersionId(body.versionId);
      if (!versionId) apiError(400, 'BACKUP_VERSION_REQUIRED', '缺少备份版本');
      const key = versionId === 'legacy' ? LEGACY_BACKUP_KEY : versionKey(versionId);
      await store.delete(key);
      if (versionId !== 'legacy') {
        const existing = await loadVersions(store);
        await writeIndex(store, existing.filter((item) => item.id !== versionId));
      }
      return { success: true, storeName, versionId };
    }
    apiError(400, 'INVALID_BLOB_BACKUP_OPERATION', '不支持的 Blob 备份操作');
  } catch (error) {
    if (error?.status) throw error;
    console.error('[blob backup error]', error?.message || error);
    apiError(502, 'BLOB_BACKUP_ERROR', 'EdgeOne 存储备份请求失败，请检查存储名称或权限');
  }
}
