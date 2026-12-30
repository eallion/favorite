import crypto from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import pLimit from 'p-limit';
import {
  apiError,
  checkOrigin,
  readJson,
  setupErrorHandling,
} from './_shared/_http.js';
import {
  getDb,
  getSetting,
  getSettingsMap,
  mapApiKeyRow,
  mapCategoryRow,
  mapLinkRow,
  rpc,
  unwrap,
  upsertSettings,
} from './_shared/_db.js';
import {
  DEFAULT_LINK_DESCRIPTION,
  SETTINGS_KEYS,
  apiKeyCreateSchema,
  buildPublicSettings,
  categoryCreateSchema,
  categoryUpdateSchema,
  categoriesSyncSchema,
  categoryVerifySchema,
  healthBatchSchema,
  iconCacheBatchSchema,
  iconFetchSchema,
  iconSourceTestSchema,
  linkCreateSchema,
  linkUpdateSchema,
  normalizeSettingsUpdate,
  reorderSchema,
  replaceNavigationSchema,
  uploadUrlSchema,
  urlSchema,
} from './_shared/_schemas.js';
import {
  getAuthContext,
  getClientIpHash,
  hashPassword,
  isRateLimited,
  recordAttempt,
  requireAuth,
  timingSafeEqualStr,
  verifyPassword,
} from './_shared/_auth.js';
import {
  deleteBlobObject,
  isValidBlobKey,
  makeUploadKey,
  putImageBuffer,
  createUploadPresignedUrl,
  extractBlobKeyFromUrl,
} from './_shared/_blob.js';
import {
  cacheIconForLink,
  cleanupBlobKeyIfUnreferenced,
  cleanupGlobalStorage,
  deleteLinkBlobsIfUnreferenced,
  fetchAndStoreIcon,
  getBlobStorageStats,
  isBlobKeyReferenced,
} from './_shared/_icons.js';
import {
  DEFAULT_API_KEY_PERMISSIONS,
  generateApiKey,
  requireApiKey,
} from './_shared/_api_keys.js';
import { applyHealthPolicy, checkLinksHealth, checkSingleLinkHealth } from './_shared/_health.js';
import { testFaviconSources } from './_shared/_favicon.js';
import { getAiRuntimeConfig, runAiAction } from './_shared/_ai.js';
import { runWebdavAction } from './_shared/_webdav.js';
import { runBlobBackupAction } from './_shared/_blob_backup.js';
import { assertPublicHttpUrl, safeFetchBuffer } from './_shared/_ssrf.js';
import { aiSchema, blobBackupSchema, webdavSchema } from './_shared/_schemas.js';

const HonoApp = Hono;
const app = new HonoApp().basePath('/api');
setupErrorHandling(app);
app.use('*', secureHeaders());
app.use('*', bodyLimit({ maxSize: 6 * 1024 * 1024 }));
app.use('*', async (c, next) => {
  const path = c.req.path;
  const isExtension =
    path === '/api/link' || path.startsWith('/api/link/') || path === '/api/storage';
  const isCron = path.startsWith('/api/cron/') || path.startsWith('/cron/');
  checkOrigin(c, c.env, { allowExtension: isExtension || isCron });
  await next();
});

const extensionCors = cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'x-auth-password', 'Accept'],
  maxAge: 86400,
});
app.use('/link', extensionCors);
app.use('/link/*', extensionCors);
app.use('/storage', extensionCors);

async function resolveCategoryId(db, categoryId) {
  const id = String(categoryId || 'common');
  const row = unwrap(
    await db.from('favorite_categories').select('id').eq('id', id).maybeSingle(),
  );
  if (row) return id;
  const common = unwrap(
    await db.from('favorite_categories').select('id').eq('id', 'common').maybeSingle(),
  );
  return common ? 'common' : id;
}

function linkInsertRow(body) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    category_id: body.categoryId || 'common',
    title: body.title,
    url: body.url,
    description: body.description || DEFAULT_LINK_DESCRIPTION,
    icon: body.icon || '',
    icon_type: body.iconType || 'google',
    icon_config: body.iconConfig || {},
    custom_icon_url: body.customIconUrl || '',
    edgeone_blob_url: body.edgeoneBlobUrl || '',
    cloudflare_r2_url: body.cloudflareR2Url || '',
    pinned: Boolean(body.pinned),
    pinned_order: body.pinnedOrder ?? null,
    sort_order: body.order ?? 0,
    weight: body.weight ?? 0,
    hidden: Boolean(body.hidden),
    created_at: now,
    updated_at: now,
  };
}

function linkPatchRow(body) {
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(body, 'categoryId')) patch.category_id = body.categoryId;
  if (Object.prototype.hasOwnProperty.call(body, 'title')) patch.title = body.title;
  if (Object.prototype.hasOwnProperty.call(body, 'url')) patch.url = body.url;
  if (Object.prototype.hasOwnProperty.call(body, 'description')) patch.description = body.description;
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) patch.icon = body.icon;
  if (Object.prototype.hasOwnProperty.call(body, 'iconType')) patch.icon_type = body.iconType;
  if (Object.prototype.hasOwnProperty.call(body, 'iconConfig')) patch.icon_config = body.iconConfig;
  if (Object.prototype.hasOwnProperty.call(body, 'customIconUrl')) patch.custom_icon_url = body.customIconUrl;
  if (Object.prototype.hasOwnProperty.call(body, 'edgeoneBlobUrl')) patch.edgeone_blob_url = body.edgeoneBlobUrl;
  if (Object.prototype.hasOwnProperty.call(body, 'cloudflareR2Url')) patch.cloudflare_r2_url = body.cloudflareR2Url;
  if (Object.prototype.hasOwnProperty.call(body, 'pinned')) patch.pinned = Boolean(body.pinned);
  if (Object.prototype.hasOwnProperty.call(body, 'pinnedOrder')) patch.pinned_order = body.pinnedOrder ?? null;
  if (Object.prototype.hasOwnProperty.call(body, 'order')) patch.sort_order = body.order;
  if (Object.prototype.hasOwnProperty.call(body, 'weight')) patch.weight = body.weight;
  if (Object.prototype.hasOwnProperty.call(body, 'hidden')) patch.hidden = Boolean(body.hidden);
  patch.updated_at = new Date().toISOString();
  return patch;
}

async function getLinkOr404(db, id) {
  const row = unwrap(await db.from('favorite_links').select('*').eq('id', id).maybeSingle());
  if (!row) apiError(404, 'LINK_NOT_FOUND', '链接不存在');
  return row;
}

async function getCategoryOr404(db, id) {
  const row = unwrap(await db.from('favorite_categories').select('*').eq('id', id).maybeSingle());
  if (!row) apiError(404, 'CATEGORY_NOT_FOUND', '分类不存在');
  return row;
}

const HEALTH_STATUSES = new Set(['unknown', 'healthy', 'unreachable', 'blocked', 'dead']);

function toIsoTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const date = /^\d+$/.test(trimmed) ? new Date(Number(trimmed)) : new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function normalizeReplaceNavigation(body) {
  const now = new Date().toISOString();
  const categories = [];
  const categoryIds = new Set();
  for (const item of Array.isArray(body.categories) ? body.categories : []) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim().slice(0, 128);
    if (!id || categoryIds.has(id)) continue;
    categoryIds.add(id);
    categories.push({
      id,
      name: String(item.name || id).trim().slice(0, 128) || id,
      icon: String(item.icon || 'Folder').trim().slice(0, 64) || 'Folder',
      parentId: item.parentId ? String(item.parentId).trim().slice(0, 128) : null,
      weight: Number.isFinite(Number(item.weight)) ? Math.trunc(Number(item.weight)) : 0,
      createdAt: toIsoTimestamp(item.createdAt) || now,
      updatedAt: toIsoTimestamp(item.updatedAt) || now,
    });
  }
  if (!categoryIds.has('common')) {
    categories.unshift({ id: 'common', name: '常用推荐', icon: 'Star', parentId: null, weight: 0, createdAt: now, updatedAt: now });
    categoryIds.add('common');
  }
  for (const cat of categories) {
    if (cat.parentId && (!categoryIds.has(cat.parentId) || cat.parentId === cat.id)) cat.parentId = null;
  }
  const links = [];
  const linkIds = new Set();
  for (const item of Array.isArray(body.links) ? body.links : []) {
    if (!item || typeof item !== 'object') continue;
    const parsedUrl = urlSchema.safeParse(item.url);
    if (!parsedUrl.success) continue;
    const title = String(item.title || '').trim().slice(0, 300);
    if (!title) continue;
    let id = String(item.id || crypto.randomUUID()).trim().slice(0, 128) || crypto.randomUUID();
    if (linkIds.has(id)) id = crypto.randomUUID();
    linkIds.add(id);
    const categoryId = categoryIds.has(String(item.categoryId || '')) ? String(item.categoryId) : 'common';
    const healthStatus = HEALTH_STATUSES.has(String(item.healthStatus || '')) ? String(item.healthStatus) : 'unknown';
    const iconConfig = item.iconConfig && typeof item.iconConfig === 'object' && !Array.isArray(item.iconConfig) ? item.iconConfig : {};
    const pinnedOrder = item.pinnedOrder === null || item.pinnedOrder === undefined || item.pinnedOrder === ''
      ? null
      : Number.isFinite(Number(item.pinnedOrder)) ? Math.trunc(Number(item.pinnedOrder)) : null;
    const healthStatusCode = item.healthStatusCode === null || item.healthStatusCode === undefined || item.healthStatusCode === ''
      ? null
      : Number.isFinite(Number(item.healthStatusCode)) ? Math.trunc(Number(item.healthStatusCode)) : null;
    links.push({
      id,
      categoryId,
      title,
      url: parsedUrl.data,
      description: String(item.description || '').slice(0, 2000),
      icon: String(item.icon || '').slice(0, 4096),
      iconType: String(item.iconType || 'google').slice(0, 64) || 'google',
      iconConfig,
      customIconUrl: String(item.customIconUrl || '').slice(0, 4096),
      edgeoneBlobUrl: String(item.edgeoneBlobUrl || '').slice(0, 4096),
      cloudflareR2Url: String(item.cloudflareR2Url || '').slice(0, 4096),
      pinned: Boolean(item.pinned),
      pinnedOrder,
      order: Number.isFinite(Number(item.order)) ? Math.trunc(Number(item.order)) : 0,
      weight: Number.isFinite(Number(item.weight)) ? Math.trunc(Number(item.weight)) : 0,
      healthStatus,
      healthCheckedAt: toIsoTimestamp(item.healthCheckedAt),
      healthStatusCode,
      healthError: item.healthError ? String(item.healthError).slice(0, 500) : null,
      healthFailCount: Number.isFinite(Number(item.healthFailCount))
        ? Math.max(0, Math.trunc(Number(item.healthFailCount)))
        : 0,
      hidden: Boolean(item.hidden),
      createdAt: toIsoTimestamp(item.createdAt) || now,
      updatedAt: toIsoTimestamp(item.updatedAt) || now,
    });
  }
  return { links, categories };
}

async function requireDeadLinkFeature(db) {
  const features = await getSetting(db, 'features', {});
  if (!features.deadLinkCheckEnabled) {
    apiError(403, 'FEATURE_DISABLED', '死链检测功能未开启');
  }
  return features;
}



const CRON_COOLDOWN_MS = 60 * 60 * 1000;

async function authorizeCron(c, db, task) {
  const ctx = await getAuthContext(c, c.env, db);
  if (ctx && ctx.user?.role === 'admin' && !ctx.user.must_change_password) {
    return { bypassCooldown: true, source: 'admin' };
  }
  let body = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const secret = String(c.env?.CRON_SECRET || '').trim();
  const providedSecret = String(
    c.req.header('x-cron-secret') ||
      c.req.query('secret') ||
      (body && typeof body.secret === 'string' ? body.secret : '') ||
      '',
  ).trim();
  if (secret && providedSecret) {
    if (!timingSafeEqualStr(providedSecret, secret)) {
      apiError(401, 'CRON_UNAUTHORIZED', '定时任务密钥无效');
    }
    return { bypassCooldown: true, source: 'secret' };
  }
  if (!body || typeof body !== 'object' || !body.task) {
    apiError(400, 'CRON_TASK_REQUIRED', '缺少定时任务标识');
  }
  if (body.task !== task) {
    apiError(400, 'CRON_TASK_MISMATCH', '定时任务类型不匹配');
  }
  return { bypassCooldown: false, source: 'schedule' };
}

async function getCronState(db) {
  const state = await getSetting(db, 'cron_state', {});
  return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
}

async function checkCronCooldown(db, task, bypassCooldown) {
  if (bypassCooldown) return { allowed: true };
  const state = await getCronState(db);
  const lastRunAt = Number(state?.[task]?.lastRunAt || 0);
  const now = Date.now();
  if (lastRunAt && now - lastRunAt < CRON_COOLDOWN_MS) {
    return { allowed: false, lastRunAt, nextRunAt: lastRunAt + CRON_COOLDOWN_MS };
  }
  return { allowed: true };
}

async function recordCronRun(db, task, result) {
  const state = await getCronState(db);
  await upsertSettings(db, {
    cron_state: {
      ...state,
      [task]: { lastRunAt: Date.now(), result },
    },
  });
}

async function runDeadLinkCheckCron(db, features) {
  const rows = unwrap(await db.from('favorite_links').select('*')) || [];
  const links = rows.map(mapLinkRow);
  links.sort((a, b) => (a.healthCheckedAt || 0) - (b.healthCheckedAt || 0));
  const started = Date.now();
  let processed = 0;
  const batchSize = 10;
  for (let i = 0; i < links.length; i += batchSize) {
    if (Date.now() - started > 35000) break;
    const batch = links.slice(i, i + batchSize);
    const results = await checkLinksHealth(batch);
    const updates = applyHealthPolicy(batch, results, features);
    await rpc(db, 'favorite_update_link_health', { p_updates: updates });
    processed += batch.length;
  }
  return {
    total: links.length,
    processed,
    remaining: Math.max(0, links.length - processed),
  };
}

app.post('/cron/dead-link-check', async (c) => {
  const db = getDb(c.env);
  const auth = await authorizeCron(c, db, 'dead-link-check');
  const features = await getSetting(db, 'features', {});
  if (!features.deadLinkCheckEnabled) {
    return c.json({ success: true, skipped: true, reason: 'feature_disabled' });
  }
  const cooldown = await checkCronCooldown(db, 'dead-link-check', auth.bypassCooldown);
  if (!cooldown.allowed) {
    return c.json({
      success: true,
      skipped: true,
      reason: 'cooldown',
      lastRunAt: cooldown.lastRunAt,
      nextRunAt: cooldown.nextRunAt,
    });
  }
  const result = await runDeadLinkCheckCron(db, features);
  await recordCronRun(db, 'dead-link-check', result);
  return c.json({ success: true, ...result });
});

// ---- Links ----
app.post('/links', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = linkCreateSchema.parse(await readJson(c));
  const categoryId = await resolveCategoryId(db, body.categoryId);
  const row = linkInsertRow({ ...body, categoryId });
  unwrap(await db.from('favorite_links').insert(row));
  const saved = await getLinkOr404(db, row.id);
  return c.json({ link: mapLinkRow(saved) }, 201);
});

app.post('/links/batch-delete', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const raw = await readJson(c);
  const ids = Array.isArray(raw?.ids) ? raw.ids.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) apiError(400, 'IDS_REQUIRED', '缺少要删除的链接 ID');
  const rows = unwrap(await db.from('favorite_links').select('*').in('id', ids)) || [];
  unwrap(await db.from('favorite_links').delete().in('id', ids));
  await deleteLinkBlobsIfUnreferenced(db, rows.map(mapLinkRow));
  return c.json({ success: true, deleted: rows.length });
});

app.post('/links/reorder', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = reorderSchema.parse(await readJson(c));
  const result = await rpc(db, 'favorite_reorder_links', { p_items: body.items });
  return c.json({ success: true, result });
});

app.post('/links/health-check', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const features = await requireDeadLinkFeature(db);
  const body = healthBatchSchema.parse(await readJson(c));
  const rows = unwrap(await db.from('favorite_links').select('*').in('id', body.linkIds)) || [];
  const links = rows.map(mapLinkRow);
  const results = await checkLinksHealth(links);
  const updates = applyHealthPolicy(links, results, features);
  await rpc(db, 'favorite_update_link_health', { p_updates: updates });
  return c.json({ results: updates });
});

app.post('/links/:id/health-check', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const features = await requireDeadLinkFeature(db);
  const row = await getLinkOr404(db, c.req.param('id'));
  const link = mapLinkRow(row);
  const result = await checkSingleLinkHealth(link);
  const [update] = applyHealthPolicy([link], [result], features);
  await rpc(db, 'favorite_update_link_health', { p_updates: [update] });
  const updated = await getLinkOr404(db, row.id);
  return c.json({ result: update, link: mapLinkRow(updated) });
});

app.patch('/links/:id', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const id = c.req.param('id');
  const existing = await getLinkOr404(db, id);
  const body = linkUpdateSchema.parse(await readJson(c));
  const patch = linkPatchRow(body);
  if (patch.category_id) patch.category_id = await resolveCategoryId(db, patch.category_id);
  unwrap(await db.from('favorite_links').update(patch).eq('id', id));
  const updated = await getLinkOr404(db, id);
  return c.json({ link: mapLinkRow(updated) });
});

app.delete('/links/:id', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const id = c.req.param('id');
  const existing = await getLinkOr404(db, id);
  unwrap(await db.from('favorite_links').delete().eq('id', id));
  await deleteLinkBlobsIfUnreferenced(db, [mapLinkRow(existing)]);
  return c.json({ success: true });
});

// ---- Categories ----
app.post('/categories', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = categoryCreateSchema.parse(await readJson(c));
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    name: body.name,
    icon: body.icon || 'Folder',
    parent_id: body.parentId || null,
    weight: body.weight ?? 0,
    password_hash: body.password ? await hashPassword(body.password) : null,
    created_at: now,
    updated_at: now,
  };
  unwrap(await db.from('favorite_categories').insert(row));
  return c.json({ category: mapCategoryRow(row) }, 201);
});

app.post('/categories/:id/verify', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const body = categoryVerifySchema.parse(await readJson(c));
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'category_verify', id, ipHash, { identifier: 10, ip: 40 })) {
    apiError(429, 'RATE_LIMITED', '尝试过于频繁，请稍后再试');
  }
  const row = await getCategoryOr404(db, id);
  if (!row.password_hash) return c.json({ valid: true });
  const valid = await verifyPassword(body.password, row.password_hash);
  if (!valid) {
    await recordAttempt(db, 'category_verify', id, ipHash);
    return c.json({ valid: false });
  }
  return c.json({ valid: true });
});

app.patch('/categories/:id', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const id = c.req.param('id');
  const existing = await getCategoryOr404(db, id);
  const body = categoryUpdateSchema.parse(await readJson(c));
  const patch = { updated_at: new Date().toISOString() };
  if (Object.prototype.hasOwnProperty.call(body, 'name')) patch.name = body.name;
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) patch.icon = body.icon;
  if (Object.prototype.hasOwnProperty.call(body, 'parentId')) patch.parent_id = body.parentId || null;
  if (Object.prototype.hasOwnProperty.call(body, 'weight')) patch.weight = body.weight;
  if (body.clearPassword) patch.password_hash = null;
  else if (body.password) patch.password_hash = await hashPassword(body.password);
  unwrap(await db.from('favorite_categories').update(patch).eq('id', id));
  const updated = await getCategoryOr404(db, id);
  return c.json({ category: mapCategoryRow(updated) });
});

app.delete('/categories/:id', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const id = c.req.param('id');
  const result = await rpc(db, 'favorite_delete_category_cascade', { p_category_id: id });
  return c.json({ success: true, result });
});

app.put('/categories', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = categoriesSyncSchema.parse(await readJson(c));
  const payload = [];
  for (const item of body.categories) {
    const row = {
      id: item.id,
      name: item.name,
      icon: item.icon || 'Folder',
      parentId: item.parentId || null,
      weight: item.weight ?? 0,
      createdAt: toIsoTimestamp(item.createdAt) || undefined,
    };
    if (item.clearPassword) row.passwordHash = null;
    else if (item.password) row.passwordHash = await hashPassword(item.password);
    payload.push(row);
  }
  await rpc(db, 'favorite_sync_categories', { p_categories: payload });
  const rows = unwrap(await db.from('favorite_categories').select('*').order('weight', { ascending: true })) || [];
  return c.json({ categories: rows.map((row) => mapCategoryRow(row)) });
});

// ---- Config ----
app.get('/config', async (c) => {
  const db = getDb(c.env);
  const rows = await getSettingsMap(db);
  return c.json({ settings: buildPublicSettings(rows, c.env) });
});

app.put('/config', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db, { admin: true });
  const body = await readJson(c);
  const existing = await getSettingsMap(db);
  const updates = normalizeSettingsUpdate(body, existing);
  if (Object.keys(updates).length === 0) apiError(400, 'EMPTY_CONFIG', '没有可保存的配置');
  await upsertSettings(db, updates);
  const rows = await getSettingsMap(db);
  return c.json({ success: true, settings: buildPublicSettings(rows, c.env) });
});

// ---- Navigation replace ----
app.post('/navigation/replace', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = replaceNavigationSchema.parse(await readJson(c));
  const normalized = normalizeReplaceNavigation(body);
  const oldRows = unwrap(
    await db.from('favorite_links').select('icon,custom_icon_url,edgeone_blob_url,cloudflare_r2_url'),
  ) || [];
  const oldIcons = new Set();
  for (const row of oldRows) {
    for (const value of [row.icon, row.custom_icon_url, row.edgeone_blob_url, row.cloudflare_r2_url]) {
      if (typeof value === 'string' && value.startsWith('/api/favicon?key=')) oldIcons.add(value);
    }
  }
  const result = await rpc(db, 'favorite_replace_navigation', {
    p_links: normalized.links,
    p_categories: normalized.categories,
  });
  if (Array.isArray(result?.oldIcons)) {
    for (const url of result.oldIcons) oldIcons.add(url);
  }
  for (const url of oldIcons) {
    const key = extractBlobKeyFromUrl(url);
    if (key) await cleanupBlobKeyIfUnreferenced(db, key).catch(() => {});
  }
  return c.json({ success: true, links: result?.links ?? 0, categories: result?.categories ?? 0 });
});

// ---- Uploads / icons ----
app.post('/upload/url', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = uploadUrlSchema.parse(await readJson(c));
  const key = makeUploadKey(body.filename, body.contentType);
  const presigned = await createUploadPresignedUrl(key, body.contentType, 300);
  return c.json({ success: true, ...presigned, key });
});

app.post('/upload', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const contentType = c.req.header('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    apiError(400, 'INVALID_UPLOAD', '请使用 multipart/form-data 上传');
  }
  const body = await c.req.parseBody();
  const file = body.file;
  let bytes;
  let basename = 'icon';
  if (file && typeof file === 'object' && typeof file.arrayBuffer === 'function') {
    if (file.size > 2 * 1024 * 1024) apiError(413, 'FILE_TOO_LARGE', '图片大小不能超过 2MB');
    bytes = new Uint8Array(await file.arrayBuffer());
    basename = String(file.name || 'icon').replace(/\.[^.]+$/, '');
  } else if (typeof body.url === 'string' && body.url.trim()) {
    const url = assertPublicHttpUrl(body.url.trim());
    const result = await safeFetchBuffer(url.toString(), {
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; favorite/1.0)', Accept: 'image/*,*/*;q=0.8' },
      timeoutMs: 8000,
      maxBytes: 2 * 1024 * 1024,
    });
    if (!result.response.ok) apiError(400, 'FETCH_FAILED', '转存图片下载失败');
    bytes = result.buffer;
    basename = url.hostname.replace(/[^a-z0-9.-]/gi, '-');
  } else {
    apiError(400, 'UPLOAD_DATA_MISSING', '缺少文件或图片 URL');
  }
  const stored = await putImageBuffer(bytes, { prefix: 'uploads', basename });
  return c.json({ success: true, url: stored.url, key: stored.key, mime: stored.mime });
});

app.delete('/upload', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const key = c.req.query('key') || '';
  if (!isValidBlobKey(key) || key.startsWith('snapshots/')) {
    apiError(400, 'INVALID_KEY', '无效的 Blob key');
  }
  if (await isBlobKeyReferenced(db, key)) {
    apiError(409, 'BLOB_IN_USE', '该图标仍被引用，不能删除');
  }
  await deleteBlobObject(key);
  return c.json({ success: true });
});

app.post('/links/:id/cache-icon', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const row = await getLinkOr404(db, c.req.param('id'));
  const result = await cacheIconForLink(db, mapLinkRow(row));
  return c.json({ success: true, ...result });
});

app.post('/icons/cache', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = iconCacheBatchSchema.parse(await readJson(c));
  const rows = unwrap(await db.from('favorite_links').select('*').in('id', body.linkIds)) || [];
  const limit = pLimit(4);
  const results = await Promise.all(
    rows.map((row) =>
      limit(async () => {
        try {
          const result = await cacheIconForLink(db, mapLinkRow(row), {
            iconSource: body.source || null,
          });
          return { id: row.id, skipped: result.skipped, cached: result.cached, link: result.link };
        } catch (error) {
          return { id: row.id, error: error?.message || '缓存失败' };
        }
      }),
    ),
  );
  return c.json({ results });
});

app.post('/icons/fetch', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = iconFetchSchema.parse(await readJson(c));
  const result = await fetchAndStoreIcon(db, body);
  return c.json({ success: true, ...result });
});

app.post('/icons/test-sources', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = iconSourceTestSchema.parse(await readJson(c));
  const iconSettings = await getSetting(db, 'icon', {}).catch(() => ({}));
  const results = await testFaviconSources(body.sources, iconSettings);
  return c.json({ results });
});

app.get('/icons/storage', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const stats = await getBlobStorageStats(db, c.env);
  return c.json(stats);
});

app.post('/icons/cleanup', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db, { admin: true });
  const result = await cleanupGlobalStorage(db, c.env);
  return c.json({ success: true, ...result });
});

app.post('/storage/cleanup', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db, { admin: true });
  const result = await cleanupGlobalStorage(db, c.env);
  return c.json({ success: true, ...result });
});

// ---- AI / WebDAV ----
app.post('/ai/credentials', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const config = await getAiRuntimeConfig(db, c.env, null, { requireModel: false });
  c.header('Cache-Control', 'no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Vary', 'Cookie');
  return c.json({ ...config, hasApiKey: true });
});

app.post('/ai', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = aiSchema.parse(await readJson(c));
  const result = await runAiAction(db, c.env, body);
  return c.json(result);
});

app.post('/webdav', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = webdavSchema.parse(await readJson(c));
  const result = await runWebdavAction(c.env, body);
  return c.json(result);
});

app.post('/blob-backup', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db);
  const body = blobBackupSchema.parse(await readJson(c));
  const result = await runBlobBackupAction(c.env, body);
  return c.json(result);
});

// ---- API Keys ----
app.get('/api-keys', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db, { admin: true });
  const rows = unwrap(await db.from('favorite_api_keys').select('*').order('created_at', { ascending: false })) || [];
  return c.json({ keys: rows.map(mapApiKeyRow) });
});

app.post('/api-keys', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { admin: true });
  const body = apiKeyCreateSchema.parse(await readJson(c));
  const permissions = body.permissions || DEFAULT_API_KEY_PERMISSIONS;
  const generated = generateApiKey();
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    name: body.name,
    key_prefix: generated.prefix,
    key_hash: generated.hash,
    can_read: permissions.read,
    can_write: permissions.write,
    can_delete: permissions.delete,
    created_by: ctx.user.id,
    created_at: now,
    updated_at: now,
  };
  unwrap(await db.from('favorite_api_keys').insert(row));
  return c.json({ key: mapApiKeyRow(row), secret: generated.secret }, 201);
});

app.delete('/api-keys/:id', async (c) => {
  const db = getDb(c.env);
  await requireAuth(c, c.env, db, { admin: true });
  const id = c.req.param('id');
  const existing = unwrap(await db.from('favorite_api_keys').select('id').eq('id', id).maybeSingle());
  if (!existing) apiError(404, 'API_KEY_NOT_FOUND', 'API Key 不存在');
  unwrap(await db.from('favorite_api_keys').delete().eq('id', id));
  return c.json({ success: true });
});

// ---- External extension endpoints ----
app.post('/link', async (c) => {
  const db = getDb(c.env);
  await requireApiKey(c, db, 'write');
  const data = await readJson(c);
  if (!data?.title || !data?.url) apiError(400, 'MISSING_FIELDS', '缺少 title 或 url');
  const parsed = linkCreateSchema.parse({
    title: String(data.title),
    url: String(data.url),
    description: data.description ? String(data.description) : '',
    categoryId: data.categoryId ? String(data.categoryId) : 'common',
    icon: data.icon ? String(data.icon) : '',
  });
  const categories = unwrap(await db.from('favorite_categories').select('*')) || [];
  let target = categories.find((cat) => cat.id === parsed.categoryId);
  if (!target) {
    const keywords = ['收集', '未分类', 'inbox', 'temp', 'later'];
    target = categories.find((cat) =>
      keywords.some((k) => String(cat.name || '').toLowerCase().includes(k)),
    );
  }
  if (!target) target = categories.find((cat) => cat.id === 'common');
  if (!target && categories.length > 0) target = categories[0];
  const categoryId = target?.id || 'common';
  const row = linkInsertRow({ ...parsed, categoryId });
  unwrap(await db.from('favorite_links').insert(row));
  const saved = await getLinkOr404(db, row.id);
  return c.json({
    success: true,
    link: mapLinkRow(saved),
    categoryName: target?.name || '默认',
  });
});

app.delete('/link/:id', async (c) => {
  const db = getDb(c.env);
  await requireApiKey(c, db, 'delete');
  const id = c.req.param('id');
  const existing = await getLinkOr404(db, id);
  unwrap(await db.from('favorite_links').delete().eq('id', id));
  await deleteLinkBlobsIfUnreferenced(db, [mapLinkRow(existing)]);
  return c.json({ success: true });
});

function mapExtensionCategories(rows = []) {
  return rows.map((row) => ({
    ...mapCategoryRow(row),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : undefined,
  }));
}

app.get('/storage', async (c) => {
  const db = getDb(c.env);
  await requireApiKey(c, db, 'read');
  const key = c.req.query('key');
  const getConfig = c.req.query('getConfig');
  const category = c.req.query('category');
  const rows = await getSettingsMap(db);
  const publicSettings = buildPublicSettings(rows, c.env);
  if (getConfig === 'links') {
    const linkRows = unwrap(await db.from('favorite_links').select('*')) || [];
    const links = linkRows.map(mapLinkRow);
    return c.json(category ? links.filter((link) => link.categoryId === category) : links);
  }
  if (getConfig === 'categories') {
    const categoryRows = unwrap(await db.from('favorite_categories').select('*').order('weight', { ascending: true })) || [];
    return c.json(mapExtensionCategories(categoryRows));
  }
  if (key === 'config' || getConfig === 'true') {
    const categoryRows = unwrap(await db.from('favorite_categories').select('*').order('weight', { ascending: true })) || [];
    const payload = { ...publicSettings, categories: mapExtensionCategories(categoryRows) };
    return c.json({ ...payload, value: JSON.stringify(payload) });
  }
  if (getConfig) {
    return c.json(publicSettings[getConfig] || {});
  }
  if (key) {
    if (!SETTINGS_KEYS.includes(key)) return c.json({ value: null });
    const value = rows[key];
    return c.json({ value: value ? JSON.stringify(value) : null });
  }
  const categoryRows = unwrap(await db.from('favorite_categories').select('*').order('weight', { ascending: true })) || [];
  const payload = { ...publicSettings, categories: mapExtensionCategories(categoryRows) };
  return c.json({ ...payload, value: JSON.stringify(payload) });
});

app.post('/storage', async (c) => {
  const db = getDb(c.env);
  await requireApiKey(c, db, 'write');
  const body = await readJson(c);
  if (body.saveConfig === 'favicon') return c.json({ success: true });
  const section = String(body.saveConfig || '');
  if (section === 'links') {
    if (!Array.isArray(body.links)) apiError(400, 'INVALID_LINKS', 'links 必须是数组');
    const targetCategoryId = body.categoryId ? await resolveCategoryId(db, body.categoryId) : null;
    const existingRows = unwrap(await db.from('favorite_links').select('*')) || [];
    const existingIds = new Set(existingRows.map((row) => row.id));
    const existingUrls = new Set(
      existingRows.map((row) => {
        const parsed = urlSchema.safeParse(row.url);
        return `${row.category_id}\u0000${parsed.success ? parsed.data : row.url}`;
      }),
    );
    let added = 0;
    let skipped = 0;
    for (const item of body.links.slice(0, 5000)) {
      if (!item || typeof item !== 'object') {
        skipped += 1;
        continue;
      }
      const id = item.id ? String(item.id) : '';
      if (id && existingIds.has(id)) {
        skipped += 1;
        continue;
      }
      const categoryId = targetCategoryId || (item.categoryId ? await resolveCategoryId(db, item.categoryId) : 'common');
      let parsed;
      try {
        parsed = linkCreateSchema.parse({
          title: String(item.title || '').trim().slice(0, 300),
          url: String(item.url || ''),
          description: String(item.description || '').slice(0, 2000),
          icon: String(item.icon || '').slice(0, 4096),
          iconType: String(item.iconType || 'google').slice(0, 64) || 'google',
          categoryId,
        });
      } catch {
        skipped += 1;
        continue;
      }
      const urlKey = `${categoryId}\u0000${parsed.url}`;
      if (existingUrls.has(urlKey)) {
        skipped += 1;
        continue;
      }
      const row = linkInsertRow({ ...parsed, categoryId });
      unwrap(await db.from('favorite_links').insert(row));
      existingIds.add(row.id);
      existingUrls.add(urlKey);
      added += 1;
    }
    return c.json({ success: true, added, skipped });
  }
  if (!SETTINGS_KEYS.includes(section)) apiError(400, 'INVALID_CONFIG_KEY', '不支持的配置项');
  const existing = await getSettingsMap(db);
  const updates = normalizeSettingsUpdate({ [section]: body.config || {} }, existing);
  await upsertSettings(db, updates);
  return c.json({ success: true });
});

export const onRequest = (context) => {
  const env = { ...(context.env || {}), __clientIp: context.clientIp || context.env?.__clientIp || '' };
  return app.fetch(context.request, env, context);
};

// Makers 构建器会把导入 Hono 的函数识别为 framework 并剥离路由前缀；
// 保留 onRequest 与 fetch 两个入口，确保两种模式都能拿到完整 /api 路径。
export const fetch = (request, env = {}) => {
  const url = new URL(request.url);
  const path = url.pathname === '/' ? '/api' : `/api${url.pathname}`;
  const target = new URL(`${path}${url.search}`, url);
  const nextEnv = {
    ...(env || {}),
    __clientIp: env?.__clientIp || request.headers.get('eo-connecting-ip') || '',
  };
  return app.fetch(new Request(target, request), nextEnv);
};

export default { fetch };
