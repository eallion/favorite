import { createClient } from '@edgeone/makers-pg';
import { ApiError, apiError } from './_http.js';

const ERROR_MESSAGES = {
  INITIAL_SETUP_COMPLETE: [409, '已完成初始化'],
  LAST_ADMIN: [409, '至少保留一个有效管理员'],
  FORBIDDEN: [403, '无操作权限'],
  ACCOUNT_NOT_FOUND: [404, '账号不存在'],
  CANNOT_DELETE_SELF: [400, '不能删除当前登录账号'],
  CANNOT_DELETE_COMMON: [400, '默认分类不能删除'],
  INVALID_ROLE: [400, '无效的角色'],
  '23505': [409, '数据已存在'],
  '23514': [400, '数据不符合约束条件'],
  '22P02': [400, '数据格式错误'],
  '22007': [400, '日期格式错误'],
  '22003': [400, '数值超出范围'],
  PGRST116: [404, '记录不存在'],
  PGRST102: [400, '批量写入字段不一致'],
  PGRST202: [500, '数据库函数不存在'],
  DATABASE_STORAGE_FULL: [429, '数据库存储空间已满'],
  DATABASE_UNAVAILABLE: [503, '数据库暂时不可用'],
  DATABASE_PERMISSION_DENIED: [403, '无操作权限'],
};

export function getDb(env) {
  if (!env?.FAVORITE_URL || !env?.FAVORITE_SECRET_KEY) {
    throw new ApiError(503, 'DB_NOT_CONFIGURED', '数据库环境变量未配置，请检查 PostgreSQL 绑定（FAVORITE 前缀）并重新部署');
  }
  return createClient(env.FAVORITE_URL, env.FAVORITE_SECRET_KEY);
}

export function mapDbError(error) {
  if (!error) return new ApiError(500, 'DB_ERROR', '数据库操作失败');
  const code = String(error.code || '');
  const message = String(error.message || error.error || '');
  if (ERROR_MESSAGES[code]) {
    const [status, msg] = ERROR_MESSAGES[code];
    return new ApiError(status, code, msg);
  }
  for (const key of Object.keys(ERROR_MESSAGES)) {
    if (message.includes(key)) {
      const [status, msg] = ERROR_MESSAGES[key];
      return new ApiError(status, key, msg);
    }
  }
  for (const [key, value] of Object.entries(ERROR_MESSAGES)) {
    if (/^[0-9A-Z]+$/.test(key) && message.includes(key)) {
      return new ApiError(value[0], key, value[1]);
    }
  }
  console.error('[db error]', code, message);
  return new ApiError(500, 'DB_ERROR', '数据库操作失败');
}

export function unwrap(result) {
  if (result?.error) throw mapDbError(result.error);
  return result?.data ?? null;
}

export async function rpc(db, name, args = {}) {
  const result = await db.rpc(name, args);
  if (result?.error) throw mapDbError(result.error);
  const data = result?.data;
  return Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
}

export function toMs(value) {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : ms;
}

export function toIso(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return new Date(value).toISOString();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function mapCategoryRow(row, includePasswordHash = false) {
  const out = {
    id: row.id,
    name: row.name,
    icon: row.icon || 'Folder',
    parentId: row.parent_id || undefined,
    isSubcategory: Boolean(row.parent_id),
    weight: row.weight ?? 0,
    hasPassword: Boolean(row.password_hash),
  };
  if (includePasswordHash) out.passwordHash = row.password_hash || null;
  return out;
}

export function mapLinkRow(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    title: row.title,
    url: row.url,
    description: row.description || '',
    icon: row.icon || '',
    iconType: row.icon_type || 'google',
    iconConfig: row.icon_config || {},
    customIconUrl: row.custom_icon_url || '',
    edgeoneBlobUrl: row.edgeone_blob_url || '',
    cloudflareR2Url: row.cloudflare_r2_url || '',
    pinned: Boolean(row.pinned),
    pinnedOrder: row.pinned_order ?? undefined,
    order: row.sort_order ?? 0,
    weight: row.weight ?? 0,
    healthStatus: row.health_status || 'unknown',
    healthCheckedAt: toMs(row.health_checked_at),
    healthStatusCode: row.health_status_code ?? undefined,
    healthError: row.health_error || undefined,
    healthFailCount: row.health_fail_count ?? 0,
    hidden: Boolean(row.hidden),
    createdAt: toMs(row.created_at) ?? Date.now(),
    updatedAt: toMs(row.updated_at),
  };
}

export function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || '',
    avatarUrl: row.avatar_url || '',
    role: row.role,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
    lastLoginAt: toMs(row.last_login_at),
  };
}

export function publicUser(row) {
  const u = mapUserRow(row);
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
    role: u.role,
    mustChangePassword: u.mustChangePassword,
  };
}

export function mapApiKeyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || '',
    prefix: row.key_prefix || '',
    permissions: {
      read: Boolean(row.can_read),
      write: Boolean(row.can_write),
      delete: Boolean(row.can_delete),
    },
    createdBy: row.created_by || undefined,
    createdAt: toMs(row.created_at),
    lastUsedAt: toMs(row.last_used_at),
    updatedAt: toMs(row.updated_at),
  };
}

export async function getSettingsMap(db) {
  const rows = unwrap(await db.from('favorite_settings').select('key,value,updated_at'));
  const map = {};
  if (Array.isArray(rows)) {
    for (const row of rows) map[row.key] = row.value ?? {};
  }
  return map;
}

export async function getSetting(db, key, fallback = {}) {
  const row = unwrap(
    await db.from('favorite_settings').select('value,updated_at').eq('key', key).maybeSingle(),
  );
  return row?.value ?? fallback;
}

export async function upsertSettings(db, entries) {
  const now = new Date().toISOString();
  const rows = Object.entries(entries).map(([key, value]) => ({
    key,
    value,
    updated_at: now,
  }));
  if (rows.length === 0) return;
  unwrap(await db.from('favorite_settings').upsert(rows));
}

export async function getCatalogVersion(db) {
  const row = unwrap(
    await db.from('favorite_catalog_state').select('version,updated_at').eq('id', 1).maybeSingle(),
  );
  return {
    version: Number(row?.version ?? 1),
    updatedAt: toMs(row?.updated_at) ?? Date.now(),
  };
}

export async function hasUsers(db) {
  const rows = unwrap(await db.from('favorite_users').select('id').limit(1));
  return Array.isArray(rows) && rows.length > 0;
}

export async function getUserById(db, id) {
  return unwrap(await db.from('favorite_users').select('*').eq('id', id).maybeSingle());
}

export async function getActiveSession(db, tokenHash) {
  const now = new Date().toISOString();
  return unwrap(
    await db
      .from('favorite_sessions')
      .select('*')
      .eq('token_hash', tokenHash)
      .is('revoked_at', null)
      .gt('expires_at', now)
      .maybeSingle(),
  );
}

export function normalizeLinkPayload(input, existing = null) {
  const pick = (key, fallback) =>
    Object.prototype.hasOwnProperty.call(input, key) ? input[key] : fallback;
  const base = existing || {};
  return {
    category_id: pick('categoryId', base.category_id ?? 'common'),
    title: pick('title', base.title ?? ''),
    url: pick('url', base.url ?? ''),
    description: pick('description', base.description ?? ''),
    icon: pick('icon', base.icon ?? ''),
    icon_type: pick('iconType', base.icon_type ?? 'google'),
    icon_config: pick('iconConfig', base.icon_config ?? {}),
    custom_icon_url: pick('customIconUrl', base.custom_icon_url ?? ''),
    edgeone_blob_url: pick('edgeoneBlobUrl', base.edgeone_blob_url ?? ''),
    cloudflare_r2_url: pick('cloudflareR2Url', base.cloudflare_r2_url ?? ''),
    pinned: pick('pinned', base.pinned ?? false),
    pinned_order: pick('pinnedOrder', base.pinned_order ?? null),
    sort_order: pick('order', base.sort_order ?? 0),
    weight: pick('weight', base.weight ?? 0),
    hidden: pick('hidden', base.hidden ?? false),
    updated_at: new Date().toISOString(),
  };
}

export function normalizeCategoryPayload(input, existing = null) {
  const pick = (key, fallback) =>
    Object.prototype.hasOwnProperty.call(input, key) ? input[key] : fallback;
  const base = existing || {};
  const parentId = pick('parentId', base.parent_id ?? null);
  return {
    name: pick('name', base.name ?? ''),
    icon: pick('icon', base.icon ?? 'Folder'),
    parent_id: parentId || null,
    weight: pick('weight', base.weight ?? 0),
    updated_at: new Date().toISOString(),
  };
}

export function getExportData(links, categories) {
  return { links, categories };
}
