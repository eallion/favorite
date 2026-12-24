import crypto from 'node:crypto';
import pLimit from 'p-limit';
import { getStore } from '@edgeone/pages-blob';
import { fileTypeFromBuffer } from 'file-type';
import isSvg from 'is-svg';
import { ApiError } from './_http.js';

export const BLOB_STORE_NAME = 'favicons';
export const DEFAULT_BACKUP_STORE_NAME = 'favorite-backups';

export function getBlobStore() {
  return getStore({ name: BLOB_STORE_NAME, consistency: 'strong' });
}

export function normalizeBackupStoreName(value) {
  const name = String(value || '').trim();
  if (!name) throw new ApiError(400, 'BACKUP_STORE_MISSING', '请填写备份存储名称');
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(name)) {
    throw new ApiError(400, 'INVALID_BACKUP_STORE', '备份存储名称格式不正确');
  }
  if (name === BLOB_STORE_NAME) {
    throw new ApiError(400, 'BACKUP_STORE_CONFLICT', '备份存储不能使用当前图标存储 favicons');
  }
  return name;
}

export function getBackupBlobStore(storeName) {
  return getStore({ name: normalizeBackupStoreName(storeName), consistency: 'strong' });
}

export function buildFaviconUrl(key) {
  return `/api/favicon?key=${encodeURIComponent(key)}`;
}

export function extractBlobKeyFromUrl(value) {
  if (!value || typeof value !== 'string') return null;
  if (!value.startsWith('/api/favicon?key=')) return null;
  try {
    const url = new URL(value, 'https://local.invalid');
    return url.searchParams.get('key') || null;
  } catch {
    return null;
  }
}

export function isValidBlobKey(key) {
  if (!key || typeof key !== 'string') return false;
  if (key.length > 300 || key.startsWith('/') || key.includes('..') || key.includes('\\')) return false;
  if (!/^(uploads|favicon|snapshots)\/[a-zA-Z0-9._\-/]+$/.test(key)) return false;
  return true;
}

export async function sniffImage(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!bytes.byteLength) throw new ApiError(400, 'INVALID_IMAGE', '图片内容为空');
  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (isSvg(text)) {
      return { mime: 'image/svg+xml', ext: 'svg' };
    }
  } catch {
    // Not an SVG; continue with binary sniffing.
  }
  const detected = await fileTypeFromBuffer(bytes);
  if (!detected) throw new ApiError(400, 'INVALID_IMAGE', '无法识别的图片格式');
  const allowed = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
  };
  const ext = allowed[detected.mime];
  if (!ext) throw new ApiError(400, 'INVALID_IMAGE', '不支持的图片格式');
  return { mime: detected.mime, ext };
}

export async function putImageBuffer(buffer, { prefix = 'uploads', basename = 'icon', cacheControl = 'public, max-age=31536000, immutable' } = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const { ext } = await sniffImage(bytes);
  const safeBase = String(basename || 'icon')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'icon';
  const key = `${prefix}/${safeBase}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const store = getBlobStore();
  await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), {
    cacheControl,
  });
  return { key, mime: (await sniffImage(bytes)).mime, url: buildFaviconUrl(key), ext };
}

export async function getBlobImage(key) {
  if (!isValidBlobKey(key)) throw new ApiError(400, 'INVALID_KEY', '无效的图标 key');
  const store = getBlobStore();
  const arrayBuffer = await store.get(key, { type: 'arrayBuffer' });
  if (!arrayBuffer) throw new ApiError(404, 'ICON_NOT_FOUND', '图标不存在');
  const bytes = new Uint8Array(arrayBuffer);
  const { mime } = await sniffImage(bytes);
  return { bytes, mime };
}

export async function deleteBlobObject(key) {
  if (!isValidBlobKey(key) || key.startsWith('snapshots/')) {
    throw new ApiError(400, 'INVALID_KEY', '无效的 Blob key');
  }
  const store = getBlobStore();
  await store.delete(key);
}

export async function deleteBlobObjectByKey(key) {
  if (!key || typeof key !== 'string' || key.startsWith('/') || key.includes('..') || key.includes('\\') || key.startsWith('snapshots/')) {
    throw new ApiError(400, 'INVALID_KEY', '无效的 Blob key');
  }
  const store = getBlobStore();
  await store.delete(key);
}

export async function listBlobKeys(prefix = '') {
  const store = getBlobStore();
  const result = await store.list({ prefix });
  return (result.blobs || []).map((item) => item.key);
}

export async function getBlobSize(key) {
  const store = getBlobStore();
  try {
    const meta = await store.getMetadata(key);
    const headerSize = Number(meta?.headers?.['content-length'] || 0);
    if (Number.isFinite(headerSize) && headerSize > 0) return headerSize;
  } catch {
    // Fall back to reading the object when metadata is unavailable.
  }
  try {
    const buffer = await store.get(key, { type: 'arrayBuffer' });
    return buffer ? buffer.byteLength : 0;
  } catch {
    return 0;
  }
}

export async function listBlobUsage(prefix = '') {
  const store = getBlobStore();
  const result = await store.list({ prefix });
  const keys = (result.blobs || []).map((item) => item.key);
  const limit = pLimit(20);
  const blobs = await Promise.all(
    keys.map((key) =>
      limit(async () => ({ key, size: await getBlobSize(key) })),
    ),
  );
  const totalBytes = blobs.reduce((sum, item) => sum + item.size, 0);
  return { blobs, totalBytes };
}

export async function createUploadPresignedUrl(key, contentType, expireSeconds = 300) {
  const store = getBlobStore();
  return store.createUploadUrl(key, { contentType, expireSeconds });
}

export function makeUploadKey(filename = 'icon.png', contentType = 'image/png') {
  const extFromName = String(filename).toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
  };
  const ext = map[String(contentType).toLowerCase()] || extFromName || 'png';
  if (!['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'].includes(ext)) {
    throw new ApiError(400, 'INVALID_IMAGE_TYPE', '不支持的图片类型');
  }
  return `uploads/${crypto.randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`;
}
