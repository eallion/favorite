import crypto from 'node:crypto';
import { apiError } from './_http.js';
import { toMs, unwrap } from './_db.js';
import { sha256Hex } from './_ratelimit.js';

export const API_KEY_PREFIX = 'fav_';
export const DEFAULT_API_KEY_PERMISSIONS = {
  read: true,
  write: true,
  delete: false,
};

const PERMISSION_LABELS = {
  read: '读取',
  write: '写入',
  delete: '删除',
};

export function generateApiKey() {
  const secret = `${API_KEY_PREFIX}${crypto.randomBytes(24).toString('base64url')}`;
  return {
    secret,
    hash: sha256Hex(secret),
    prefix: secret.slice(0, 12),
  };
}

export async function requireApiKey(c, db, permission) {
  const provided = String(c.req.header('x-auth-password') || '').trim();
  if (!provided) apiError(401, 'API_KEY_REQUIRED', '缺少 API Key');
  if (provided.length > 512) apiError(401, 'API_KEY_INVALID', 'API Key 无效');

  const row = unwrap(
    await db.from('favorite_api_keys').select('*').eq('key_hash', sha256Hex(provided)).maybeSingle(),
  );
  if (!row) apiError(401, 'API_KEY_INVALID', 'API Key 无效');

  const allowed =
    permission === 'read'
      ? row.can_read
      : permission === 'write'
        ? row.can_write
        : row.can_delete;
  if (!allowed) {
    apiError(403, 'API_KEY_FORBIDDEN', `API Key 缺少${PERMISSION_LABELS[permission] || permission}权限`);
  }

  const lastUsed = toMs(row.last_used_at) || 0;
  if (Date.now() - lastUsed > 60_000) {
    try {
      unwrap(
        await db
          .from('favorite_api_keys')
          .update({ last_used_at: new Date().toISOString() })
          .eq('id', row.id),
      );
    } catch {
      // Usage timestamps are best-effort and must not block API requests.
    }
  }

  return row;
}
