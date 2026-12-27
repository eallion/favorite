#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { createClient } from '@edgeone/makers-pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const force = args.includes('--force');
const dryRun = args.includes('--dry-run');
const sample = args.includes('--sample');
const backupArgIndex = args.indexOf('--backup');
const backupPath =
  backupArgIndex >= 0 ? args[backupArgIndex + 1] : process.env.SEED_BACKUP_PATH || '';

const DEFAULT_ICON = {
  source: 'google',
  overrideLinkSource: false,
  faviconextractor: { enabled: true },
  google: { enabled: true },
  customapi: { enabled: false, url: '', param: 'DOMAIN', headers: {} },
  customurl: { enabled: false, url: '' },
};
const DEFAULT_TICKER = {
  enabled: false,
  source: 'mastodon',
  mastodonInstance: '',
  mastodonUsername: '',
  mastodonLimit: 10,
  mastodonExcludeReplies: true,
  mastodonExcludeReblogs: false,
  memosHost: '',
  memosToken: '',
  memosLimit: 10,
  customItems: [],
};
const AI_PROVIDERS = ['claude', 'openai', 'gemini', 'grok', 'deepseek', 'custom'];
const ICON_SOURCE_IDS = [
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

function toIso(ms) {
  if (ms === null || ms === undefined || ms === '') return new Date().toISOString();
  const n = Number(ms);
  if (Number.isFinite(n)) return new Date(n).toISOString();
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function parseJsonSafe(value, fallback = {}) {
  if (value && typeof value === 'object') return value;
  try {
    return JSON.parse(String(value || ''));
  } catch {
    return fallback;
  }
}

async function loadSeedSql() {
  const sqlFile = path.join(ROOT, '.migration/seed.sql');
  if (!fs.existsSync(sqlFile)) {
    return { categories: [], links: [], settings: {} };
  }
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(ROOT, 'node_modules/sql.js/dist', file),
  });
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE categories (
      id TEXT PRIMARY KEY, name TEXT, icon TEXT, parent_id TEXT, sort_order INTEGER,
      password_hash TEXT, created_at INTEGER, updated_at INTEGER
    );
    CREATE TABLE links (
      id TEXT PRIMARY KEY, category_id TEXT, title TEXT, url TEXT, description TEXT,
      icon_key TEXT, icon_status TEXT, icon_error TEXT, icon_color TEXT, icon_source TEXT,
      pinned INTEGER, pinned_order INTEGER, sort_order INTEGER, weight INTEGER,
      health_status TEXT, health_checked_at INTEGER, health_status_code INTEGER,
      health_error TEXT, created_at INTEGER, updated_at INTEGER
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  `);
  const sqlText = fs.readFileSync(path.join(ROOT, '.migration/seed.sql'), 'utf8');
  db.run(sqlText);
  const read = (sql) => {
    const result = db.exec(sql);
    if (!result.length) return [];
    const { columns, values } = result[0];
    return values.map((row) => Object.fromEntries(columns.map((col, i) => [col, row[i]])));
  };
  const categories = read('SELECT * FROM categories ORDER BY sort_order ASC');
  const links = read('SELECT * FROM links ORDER BY sort_order ASC');
  const settings = Object.fromEntries(read('SELECT key, value FROM settings').map((r) => [r.key, parseJsonSafe(r.value)]));
  db.close();
  return { categories, links, settings };
}

function loadBackup() {
  if (!backupPath) return null;
  const resolved = path.resolve(backupPath);
  if (!fs.existsSync(resolved)) {
    console.warn(`[seed] 备份文件不存在，忽略: ${resolved}`);
    return null;
  }
  const data = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return data && typeof data === 'object' ? data : null;
}

function loadSample() {
  const sampleFile = path.join(ROOT, 'db/seed.example.json');
  if (!fs.existsSync(sampleFile)) return null;
  const data = JSON.parse(fs.readFileSync(sampleFile, 'utf8'));
  return data && typeof data === 'object' ? data : null;
}

function normalizeSettings(raw) {
  const siteRaw = raw.site || {};
  const aiRaw = raw.ai || {};
  const websiteRaw = raw.website || {};
  const uiRaw = raw.ui || {};
  const searchRaw = raw.search || {};
  const mastodon = raw.mastodon || {};
  const webdavRaw = raw.webdav || {};
  const blobBackupRaw = raw.blobBackup || {};
  const iconRaw = raw.icon || {};
  const weatherRaw = raw.weather || {};
  const featuresRaw = raw.features || {};

  const site = {
    siteTitle: siteRaw.siteTitle || aiRaw.websiteTitle || '蜗牛个人导航',
    navigationName: siteRaw.navigationName || aiRaw.navigationName || '蜗牛个人导航',
    sidebarName: siteRaw.sidebarName || aiRaw.sidebarNavigationName || '蜗牛导航',
    faviconUrl: siteRaw.faviconUrl || aiRaw.faviconUrl || '',
    navigationNameTheme: siteRaw.navigationNameTheme || 'gradient',
    sidebarNameTheme: siteRaw.sidebarNameTheme || 'gradient',
    navigationNameColor: siteRaw.navigationNameColor || '#2563eb',
    sidebarNameColor: siteRaw.sidebarNameColor || '#2563eb',
  };
  const website = {
    icp: websiteRaw.icp || '',
    mps: websiteRaw.mps || '',
    passwordExpiry: {
      value: 1,
      unit: 'week',
      ...(websiteRaw.passwordExpiry && typeof websiteRaw.passwordExpiry === 'object'
        ? websiteRaw.passwordExpiry
        : {}),
    },
  };
  const ui = {
    defaultViewMode: uiRaw.defaultViewMode || raw.view?.defaultMode || 'detailed',
    showPinnedWebsites:
      typeof uiRaw.showPinnedWebsites === 'boolean' ? uiRaw.showPinnedWebsites : true,
    showCommonCategory:
      typeof uiRaw.showCommonCategory === 'boolean' ? uiRaw.showCommonCategory : true,
    showGithubLink:
      typeof uiRaw.showGithubLink === 'boolean' ? uiRaw.showGithubLink : true,
    githubUrl:
      typeof uiRaw.githubUrl === 'string' && uiRaw.githubUrl.trim()
        ? uiRaw.githubUrl.trim()
        : 'https://github.com/eallion/favorite',
  };
  const search = {
    mode: searchRaw.mode || 'internal',
    defaultEngine:
      !searchRaw.defaultEngine || searchRaw.defaultEngine === 'duckduckgo'
        ? 'internal'
        : searchRaw.defaultEngine,
    fallbackEngine:
      !searchRaw.fallbackEngine || searchRaw.fallbackEngine === 'internal'
        ? 'google'
        : searchRaw.fallbackEngine,
    externalSources: Array.isArray(searchRaw.externalSources) ? searchRaw.externalSources : [],
  };
  if (search.defaultEngine === 'bing' && (!searchRaw.fallbackEngine || searchRaw.fallbackEngine === 'bing')) {
    search.defaultEngine = 'internal';
    search.fallbackEngine = 'google';
  }
  const ticker = raw.ticker && typeof raw.ticker === 'object'
    ? { ...DEFAULT_TICKER, ...raw.ticker }
    : {
        enabled: Boolean(mastodon.enabled),
        source: 'mastodon',
        mastodonInstance: mastodon.instance || '',
        mastodonUsername: mastodon.username || '',
        mastodonLimit: Number(mastodon.limit) || 20,
        mastodonExcludeReplies: mastodon.excludeReplies !== false,
        mastodonExcludeReblogs: Boolean(mastodon.excludeReblogs),
        memosHost: '',
        memosToken: '',
        memosLimit: 10,
        customItems: [],
      };
  const weather = {
    enabled: false,
    provider: 'jinrishici',
    audience: 'visitor',
    unit: 'celsius',
    openMeteoCity: '',
    ...weatherRaw,
  };
  if (weather.audience !== 'owner' && weather.audience !== 'visitor') {
    weather.audience = weather.provider === 'jinrishici' ? 'visitor' : 'owner';
  }
  const icon = {
    ...DEFAULT_ICON,
    ...iconRaw,
    source: ICON_SOURCE_IDS.includes(iconRaw.source) ? iconRaw.source : DEFAULT_ICON.source,
    overrideLinkSource: Boolean(iconRaw.overrideLinkSource),
    customapi: {
      ...DEFAULT_ICON.customapi,
      ...(iconRaw.customapi || {}),
      param: iconRaw.customapi?.param === 'URL' ? 'URL' : 'DOMAIN',
    },
    customurl: { ...DEFAULT_ICON.customurl, ...(iconRaw.customurl || {}) },
  };
  const provider = AI_PROVIDERS.includes(aiRaw.provider) ? aiRaw.provider : 'custom';
  const ai = {
    provider,
    baseUrl: aiRaw.baseUrl || (provider === 'deepseek' ? 'https://api.deepseek.com' : ''),
    model: aiRaw.model || '',
    prompts: {
      describe:
        aiRaw.prompts && typeof aiRaw.prompts.describe === 'string' ? aiRaw.prompts.describe : '',
      suggestCategory:
        aiRaw.prompts && typeof aiRaw.prompts.suggestCategory === 'string'
          ? aiRaw.prompts.suggestCategory
          : '',
    },
  };
  if (!aiRaw.provider && !aiRaw.baseUrl && !aiRaw.model) {
    ai.provider = 'deepseek';
    ai.baseUrl = 'https://api.deepseek.com';
    ai.model = '';
  }
  const webdav = {
    enabled: Boolean(webdavRaw.enabled),
    url: webdavRaw.url || '',
    username: webdavRaw.username || '',
  };
  const blobBackupStoreName =
    typeof blobBackupRaw.storeName === 'string' ? blobBackupRaw.storeName.trim() : '';
  const blobBackup = {
    enabled: Boolean(blobBackupRaw.enabled),
    storeName:
      /^[a-zA-Z0-9._-]{1,64}$/.test(blobBackupStoreName) && blobBackupStoreName !== 'favicons'
        ? blobBackupStoreName
        : 'favorite-backups',
    includeIcons: blobBackupRaw.includeIcons !== false,
  };
  const features = {
    deadLinkCheckEnabled: Boolean(featuresRaw.deadLinkCheckEnabled),
    deadLinkHideAfter:
      Number.isFinite(Number(featuresRaw.deadLinkHideAfter)) &&
      Number(featuresRaw.deadLinkHideAfter) >= 0 &&
      Number(featuresRaw.deadLinkHideAfter) <= 100
        ? Math.trunc(Number(featuresRaw.deadLinkHideAfter))
        : 0,
    categoryDefaultExpandDepth: Number.isFinite(Number(featuresRaw.categoryDefaultExpandDepth))
      ? Math.trunc(Number(featuresRaw.categoryDefaultExpandDepth))
      : 0,
    customContextMenuEnabled: featuresRaw.customContextMenuEnabled !== false,
  };
  return {
    site,
    website,
    ui,
    search,
    ticker,
    weather,
    icon,
    ai,
    webdav,
    blobBackup,
    features,
  };
}

function mapCategories(seedCategories) {
  return seedCategories.map((cat) => ({
    id: String(cat.id),
    name: cat.name || '未命名分类',
    icon: cat.icon || 'Folder',
    parentId: cat.parent_id ? String(cat.parent_id) : null,
    weight: Number(cat.sort_order || 0),
    passwordHash: null,
    createdAt: toIso(cat.created_at),
    updatedAt: toIso(cat.updated_at),
  }));
}

function mapLinks(seedLinks, backupLinksById, validCategoryIds) {
  const categoryIds = new Set(validCategoryIds);
  return seedLinks.map((link) => {
    const id = String(link.id);
    const backup = backupLinksById.get(id) || null;
    const iconKey = link.icon_key ? String(link.icon_key) : '';
    let icon = iconKey ? `/icons/${iconKey}` : '';
    if (!icon && backup?.icon) icon = String(backup.icon);
    if (!icon) {
      try {
        icon = `/api/favicon?domain=${encodeURIComponent(new URL(link.url).hostname)}`;
      } catch {
        icon = '';
      }
    }
    const iconSource = link.icon_source || '';
    let iconType = backup?.iconType || (iconSource === 'upload' ? 'upload-edgeone' : 'google');
    if (iconType === 'upload') iconType = 'upload-edgeone';
    const rawPinned = backup && typeof backup.pinned === 'boolean' ? backup.pinned : String(link.pinned) === '1';
    const rawPinnedOrder =
      backup && backup.pinnedOrder !== undefined && backup.pinnedOrder !== null
        ? Number(backup.pinnedOrder)
        : link.pinned_order === null || link.pinned_order === undefined
          ? null
          : Number(link.pinned_order);
    const rawOrder =
      backup && backup.order !== undefined && backup.order !== null
        ? Number(backup.order)
        : Number(link.sort_order || 0);
    const rawWeight =
      backup && backup.weight !== undefined && backup.weight !== null
        ? Number(backup.weight)
        : Number(link.weight || 0);
    const healthStatus = ['healthy', 'unreachable', 'blocked', 'dead'].includes(link.health_status)
      ? link.health_status
      : 'unknown';
    return {
      id,
      categoryId: categoryIds.has(String(link.category_id)) ? String(link.category_id) : 'common',
      title: link.title || '',
      url: link.url || '',
      description: link.description || '',
      icon,
      iconType,
      iconConfig: backup?.iconConfig && typeof backup.iconConfig === 'object' ? backup.iconConfig : {},
      customIconUrl: backup?.customIconUrl || '',
      edgeoneBlobUrl: '',
      cloudflareR2Url: '',
      pinned: Boolean(rawPinned),
      pinnedOrder: rawPinned ? rawPinnedOrder : rawPinnedOrder,
      order: rawOrder,
      weight: rawWeight,
      healthStatus,
      healthCheckedAt: link.health_checked_at ? toIso(link.health_checked_at) : null,
      healthStatusCode: link.health_status_code ?? null,
      healthError: link.health_error || null,
      healthFailCount: Number(backup?.healthFailCount ?? link.health_fail_count ?? 0) || 0,
      hidden: Boolean(backup?.hidden ?? link.hidden),
      createdAt: toIso(link.created_at),
      updatedAt: toIso(link.updated_at),
    };
  });
}

function mapBackupCategories(backupCategories) {
  return (Array.isArray(backupCategories) ? backupCategories : [])
    .filter((cat) => cat && cat.id)
    .map((cat) => ({
      id: String(cat.id),
      name: cat.name || '未命名分类',
      icon: cat.icon || 'Folder',
      parentId: cat.parentId ? String(cat.parentId) : null,
      weight: Number(cat.weight ?? 0),
      passwordHash: null,
      createdAt: toIso(cat.createdAt),
      updatedAt: toIso(cat.updatedAt),
    }));
}

function mapBackupLinks(backupLinks, validCategoryIds) {
  const categoryIds = new Set(validCategoryIds);
  return (Array.isArray(backupLinks) ? backupLinks : [])
    .filter((link) => link && link.url)
    .map((link) => ({
      id: String(link.id || crypto.randomUUID()),
      categoryId: categoryIds.has(String(link.categoryId)) ? String(link.categoryId) : 'common',
      title: link.title || '',
      url: link.url || '',
      description: link.description || '',
      icon: link.icon || '',
      iconType: link.iconType || 'google',
      iconConfig: link.iconConfig && typeof link.iconConfig === 'object' ? link.iconConfig : {},
      customIconUrl: link.customIconUrl || '',
      edgeoneBlobUrl: link.edgeoneBlobUrl || '',
      cloudflareR2Url: link.cloudflareR2Url || '',
      pinned: Boolean(link.pinned),
      pinnedOrder: link.pinnedOrder ?? null,
      order: Number(link.order ?? 0),
      weight: Number(link.weight ?? 0),
      healthStatus: ['healthy', 'unreachable', 'blocked', 'dead'].includes(link.healthStatus)
        ? link.healthStatus
        : 'unknown',
      healthCheckedAt: link.healthCheckedAt ? toIso(link.healthCheckedAt) : null,
      healthStatusCode: link.healthStatusCode ?? null,
      healthError: link.healthError || null,
      healthFailCount: Number(link.healthFailCount ?? 0) || 0,
      hidden: Boolean(link.hidden),
      createdAt: toIso(link.createdAt),
      updatedAt: toIso(link.updatedAt),
    }));
}

async function main() {
  const seed = await loadSeedSql();
  const backupFile = loadBackup();
  const sampleData = !backupFile && sample ? loadSample() : null;
  const backup = backupFile || sampleData;
  const sampleUsed = Boolean(sampleData);
  const backupLinksById = new Map(
    (Array.isArray(backup?.links) ? backup.links : []).map((l) => [String(l.id), l]),
  );
  const hasSeed = seed.categories.length > 0 || seed.links.length > 0;
  const hasBackup = Boolean(backup && Array.isArray(backup.links) && backup.links.length > 0);
  if (!hasSeed && !hasBackup) {
    console.error(
      '[seed] 没有可导入的数据：缺少 .migration/seed.sql，也未通过 --backup 提供备份文件；新用户可使用 --sample 导入示例数据',
    );
    process.exit(1);
  }
  let categories;
  let links;
  if (hasSeed) {
    categories = mapCategories(seed.categories);
    links = mapLinks(seed.links, backupLinksById, categories.map((c) => c.id));
  } else {
    categories = mapBackupCategories(backup.categories);
    if (!categories.some((c) => c.id === 'common')) {
      categories.unshift({
        id: 'common',
        name: '常用推荐',
        icon: 'Star',
        parentId: null,
        weight: 0,
        passwordHash: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    links = mapBackupLinks(backup.links, categories.map((c) => c.id));
  }
  const settings = normalizeSettings({ ...seed.settings, ...(backup?.config || {}) });

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          categories: categories.length,
          links: links.length,
          settingsKeys: Object.keys(settings),
          icons: links.filter((l) => l.icon.startsWith('/icons/')).length,
          backupUsed: Boolean(backupFile),
          sampleUsed,
        },
        null,
        2,
      ),
    );
    return;
  }

  const url = process.env.FAVORITE_URL;
  const secret = process.env.FAVORITE_SECRET_KEY;
  if (!url || !secret) {
    console.error('[seed] 缺少 FAVORITE_URL / FAVORITE_SECRET_KEY，请在本地 .env.local 或临时环境变量中提供');
    process.exit(1);
  }
  const db = createClient(url, secret);
  const existing = await db.from('favorite_settings').select('value').eq('key', 'seed_meta').maybeSingle();
  if (existing?.error) throw new Error(existing.error.message || '查询 seed_meta 失败');
  if (existing?.data && !force) {
    console.log('[seed] 已导入过，跳过。如需强制重导请加 --force');
    return;
  }

  const oldRows = await db.from('favorite_links').select('icon,custom_icon_url,edgeone_blob_url,cloudflare_r2_url');
  const oldIcons = [];
  for (const row of oldRows?.data || []) {
    for (const value of [row.icon, row.custom_icon_url, row.edgeone_blob_url, row.cloudflare_r2_url]) {
      if (typeof value === 'string' && value.startsWith('/api/favicon?key=')) oldIcons.push(value);
    }
  }
  const navResult = await db.rpc('favorite_replace_navigation', {
    p_links: links,
    p_categories: categories,
  });
  if (navResult?.error) throw new Error(navResult.error.message || 'replace_navigation 失败');
  if (Array.isArray(navResult?.data?.oldIcons)) oldIcons.push(...navResult.data.oldIcons);

  const now = new Date().toISOString();
  const rows = Object.entries({
    ...settings,
    seed_meta: {
      version: '2026-12-24-v1',
      importedAt: now,
      source: hasSeed ? (backup ? 'backup+seed.sql' : 'seed.sql') : sampleUsed ? 'sample' : 'backup',
      categories: categories.length,
      links: links.length,
    },
  }).map(([key, value]) => ({ key, value, updated_at: now }));
  const upsert = await db.from('favorite_settings').upsert(rows);
  if (upsert?.error) throw new Error(upsert.error.message || '写入 settings 失败');
  const cleanup = await db.from('favorite_settings').delete().in('key', ['mastodon', 'view']);
  if (cleanup?.error) console.warn('[seed] 清理旧设置键失败:', cleanup.error.message || '');
  await cleanupOldIcons(db, oldIcons);

  console.log(
    JSON.stringify(
      {
        success: true,
        categories: categories.length,
        links: links.length,
        settingsKeys: Object.keys(settings),
        icons: links.filter((l) => l.icon.startsWith('/icons/')).length,
      },
      null,
      2,
    ),
  );
}

function extractBlobKey(value) {
  if (!value || typeof value !== 'string' || !value.startsWith('/api/favicon?key=')) return null;
  try {
    return new URL(value, 'https://local.invalid').searchParams.get('key') || null;
  } catch {
    return null;
  }
}

async function cleanupOldIcons(db, oldIcons) {
  if (!Array.isArray(oldIcons) || oldIcons.length === 0) return;
  let store;
  try {
    const { getStore } = await import('@edgeone/pages-blob');
    store = getStore({ name: 'favicons', consistency: 'strong' });
  } catch (error) {
    console.warn('[seed] 无法初始化 Blob 清理旧图标:', error?.message || error);
    return;
  }
  for (const url of oldIcons) {
    const key = extractBlobKey(url);
    if (!key || key.startsWith('snapshots/') || !/^(uploads|favicon)\/[a-zA-Z0-9._\-/]+$/.test(key)) continue;
    try {
      const cache = await db.from('favorite_favicon_cache').select('domain').eq('blob_key', key).limit(1);
      if (Array.isArray(cache?.data) && cache.data.length > 0) continue;
      const links = await db.from('favorite_links').select('icon,custom_icon_url,edgeone_blob_url,cloudflare_r2_url');
      const linkReferenced = (links?.data || []).some((row) =>
        [row.icon, row.custom_icon_url, row.edgeone_blob_url, row.cloudflare_r2_url].some(
          (value) => extractBlobKey(value) === key,
        ),
      );
      if (linkReferenced) continue;
      const settings = await db.from('favorite_settings').select('value');
      const needle = `/api/favicon?key=${encodeURIComponent(key)}`;
      const settingsReferenced = (settings?.data || []).some((row) => {
        const text = JSON.stringify(row.value || '');
        return text.includes(needle) || text.includes(key);
      });
      if (settingsReferenced) continue;
      await store.delete(key);
    } catch (error) {
      console.warn('[seed] 清理旧图标失败:', key, error?.message || error);
    }
  }
}

main().catch((error) => {
  console.error('[seed] 失败:', error?.message || error);
  process.exit(1);
});
