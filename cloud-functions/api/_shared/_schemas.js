import { z } from 'zod';

export const DEFAULT_LINK_DESCRIPTION = '标记美好生活';

export const SETTINGS_KEYS = [
  'site',
  'website',
  'ui',
  'search',
  'ticker',
  'weather',
  'icon',
  'ai',
  'webdav',
  'blobBackup',
  'features',
];

export const AI_PROVIDERS = ['claude', 'openai', 'gemini', 'grok', 'deepseek', 'custom'];

export const AI_PROVIDER_DEFAULT_BASE_URL = {
  claude: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  grok: 'https://api.grok.com/v1',
  deepseek: 'https://api.deepseek.com',
  custom: '',
};

export function normalizeAiBaseUrl(provider, rawBaseUrl) {
  const baseUrl = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return '';
  try {
    const url = new URL(baseUrl);
    if (provider === 'gemini' && url.hostname === 'generativelanguage.googleapis.com') {
      const path = url.pathname.replace(/\/+$/, '');
      if (path === '/v1beta/openai' || path === '/v1/openai') {
        return `${url.origin}${path.replace(/\/openai$/, '')}`;
      }
      if (!path) return `${url.origin}/v1beta`;
    }
    if (provider === 'grok') {
      if (baseUrl === 'https://api.x.ai' || baseUrl === 'https://api.x.ai/v1') return 'https://api.grok.com/v1';
      if (baseUrl === 'https://api.grok.com') return 'https://api.grok.com/v1';
    }
    if (provider === 'deepseek' && baseUrl === 'https://api.deepseek.com/v1') return 'https://api.deepseek.com';
    if (provider === 'claude' && baseUrl === 'https://api.anthropic.com') return 'https://api.anthropic.com/v1';
    if (provider === 'openai' && baseUrl === 'https://api.openai.com') return 'https://api.openai.com/v1';
  } catch {
    return baseUrl;
  }
  return baseUrl;
}

export const NAVIGATION_NAME_THEME_IDS = [
  'gradient',
  'ocean',
  'sunset',
  'forest',
  'gold',
  'neon',
  'solid',
  'mono',
];

export const DEFAULT_SITE = {
  siteTitle: '蜗牛个人导航',
  navigationName: '蜗牛个人导航',
  sidebarName: '蜗牛导航',
  faviconUrl: '',
  navigationNameTheme: 'gradient',
  sidebarNameTheme: 'gradient',
  navigationNameColor: '#2563eb',
  sidebarNameColor: '#2563eb',
};

export const DEFAULT_WEBSITE = {
  icp: '',
  mps: '',
  passwordExpiry: { value: 1, unit: 'week' },
};

export const DEFAULT_UI = {
  defaultViewMode: 'detailed',
  showPinnedWebsites: true,
  showCommonCategory: true,
  showGithubLink: true,
  githubUrl: 'https://github.com/eallion/favorite',
};

function sanitizeGithubUrl(value, fallback = DEFAULT_UI.githubUrl) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return trimmed;
  } catch {
    // Fall back to the default link for malformed values.
  }
  return fallback;
}

export const DEFAULT_SEARCH = {
  mode: 'internal',
  defaultEngine: 'internal',
  fallbackEngine: 'google',
  externalSources: [],
  customEngines: [],
};

export const DEFAULT_TICKER = {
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

export const DEFAULT_WEATHER = {
  enabled: false,
  provider: 'jinrishici',
  audience: 'visitor',
  unit: 'celsius',
  openMeteoCity: '',
};

export const ICON_SOURCE_IDS = [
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

export const DEFAULT_ICON = {
  source: 'google',
  overrideLinkSource: false,
  faviconextractor: { enabled: true },
  google: { enabled: true },
  customapi: { enabled: false, url: '', param: 'DOMAIN', headers: {} },
  customurl: { enabled: false, url: '' },
};

export const DEFAULT_BLOB_BACKUP = {
  enabled: false,
  storeName: 'favorite-backups',
  includeIcons: true,
};

export const DEFAULT_AI = {
  provider: 'deepseek',
  baseUrl: AI_PROVIDER_DEFAULT_BASE_URL.deepseek,
  model: '',
  prompts: {
    describe: '',
    suggestCategory: '',
  },
};

export const DEFAULT_WEBDAV = {
  enabled: false,
  url: '',
  username: '',
};

export const DEFAULT_FEATURES = {
  deadLinkCheckEnabled: false,
  deadLinkHideAfter: 0,
  categoryDefaultExpandDepth: 0,
  customContextMenuEnabled: true,
};

function normalizeTicker(raw, legacyMastodon) {
  if (raw && typeof raw === 'object') {
    return { ...DEFAULT_TICKER, ...raw };
  }
  if (legacyMastodon && typeof legacyMastodon === 'object') {
    return {
      ...DEFAULT_TICKER,
      enabled: Boolean(legacyMastodon.enabled),
      source: 'mastodon',
      mastodonInstance: legacyMastodon.instance || '',
      mastodonUsername: legacyMastodon.username || '',
      mastodonLimit: Number(legacyMastodon.limit) || 10,
      mastodonExcludeReplies: legacyMastodon.excludeReplies !== false,
      mastodonExcludeReblogs: Boolean(legacyMastodon.excludeReblogs),
    };
  }
  return { ...DEFAULT_TICKER };
}

function sanitizeCustomEngines(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim().slice(0, 128);
    const name = String(item.name || '').trim().slice(0, 128);
    const url = String(item.url || '').trim().slice(0, 2048);
    const icon = String(item.icon || '').trim().slice(0, 4096);
    if (!id || !name || !url || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, url, icon });
    if (out.length >= 50) break;
  }
  return out;
}

export function buildPublicSettings(rows = {}, env = {}) {
  const rawSite = rows.site && typeof rows.site === 'object' ? rows.site : {};
  const rawAi = rows.ai && typeof rows.ai === 'object' ? rows.ai : {};
  const site = sanitizeSite({
    ...DEFAULT_SITE,
    ...rawSite,
    siteTitle: rawSite.siteTitle || rawAi.websiteTitle || DEFAULT_SITE.siteTitle,
    navigationName: rawSite.navigationName || rawAi.navigationName || DEFAULT_SITE.navigationName,
    sidebarName:
      rawSite.sidebarName || rawAi.sidebarNavigationName || DEFAULT_SITE.sidebarName,
    faviconUrl: rawSite.faviconUrl || rawAi.faviconUrl || '',
  });
  const websiteRaw = rows.website && typeof rows.website === 'object' ? rows.website : {};
  const website = {
    ...DEFAULT_WEBSITE,
    ...websiteRaw,
    passwordExpiry: {
      ...DEFAULT_WEBSITE.passwordExpiry,
      ...(websiteRaw.passwordExpiry || {}),
    },
  };
  const uiRaw = rows.ui && typeof rows.ui === 'object' ? rows.ui : {};
  const legacyView = rows.view && typeof rows.view === 'object' ? rows.view : {};
  const ui = {
    defaultViewMode: uiRaw.defaultViewMode || legacyView.defaultMode || DEFAULT_UI.defaultViewMode,
    showPinnedWebsites:
      typeof uiRaw.showPinnedWebsites === 'boolean'
        ? uiRaw.showPinnedWebsites
        : DEFAULT_UI.showPinnedWebsites,
    showCommonCategory:
      typeof uiRaw.showCommonCategory === 'boolean'
        ? uiRaw.showCommonCategory
        : DEFAULT_UI.showCommonCategory,
    showGithubLink:
      typeof uiRaw.showGithubLink === 'boolean'
        ? uiRaw.showGithubLink
        : DEFAULT_UI.showGithubLink,
    githubUrl: sanitizeGithubUrl(uiRaw.githubUrl),
  };
  const rawSearch = rows.search && typeof rows.search === 'object' ? rows.search : {};
  const search = {
    ...DEFAULT_SEARCH,
    ...rawSearch,
  };
  if (!search.defaultEngine || search.defaultEngine === 'duckduckgo') search.defaultEngine = 'internal';
  if (!search.fallbackEngine || search.fallbackEngine === 'internal') search.fallbackEngine = 'google';
  if (search.defaultEngine === 'bing' && (!rawSearch.fallbackEngine || rawSearch.fallbackEngine === 'bing')) {
    search.defaultEngine = 'internal';
    search.fallbackEngine = 'google';
  }
  search.customEngines = sanitizeCustomEngines(search.customEngines);
  if (search.customEngines.length === 0 && search.customEngineUrl) {
    search.customEngines = sanitizeCustomEngines([
      {
        id: 'custom',
        name: '自定义',
        url: search.customEngineUrl,
        icon: search.customEngineIcon || '',
      },
    ]);
  }
  const ticker = normalizeTicker(rows.ticker, rows.mastodon);
  const weatherRaw = rows.weather && typeof rows.weather === 'object' ? rows.weather : {};
  const weather = {
    ...DEFAULT_WEATHER,
    ...weatherRaw,
    audience:
      weatherRaw.audience === 'owner' || weatherRaw.audience === 'visitor'
        ? weatherRaw.audience
        : (weatherRaw.provider || DEFAULT_WEATHER.provider) === 'jinrishici'
          ? 'visitor'
          : 'owner',
    openMeteoCity: typeof weatherRaw.openMeteoCity === 'string' ? weatherRaw.openMeteoCity : '',
  };
  const icon = mergeIcon(rows.icon, {});
  const provider = AI_PROVIDERS.includes(rawAi.provider) ? rawAi.provider : 'custom';
  const rawPrompts = rawAi.prompts && typeof rawAi.prompts === 'object' ? rawAi.prompts : {};
  const storedAiKey = typeof rawAi.apiKey === 'string' ? rawAi.apiKey.trim() : '';
  const envAiKey = String(env?.AI_API_KEY || '').trim();
  const ai = {
    provider,
    baseUrl: normalizeAiBaseUrl(provider, rawAi.baseUrl || ''),
    model: rawAi.model || '',
    prompts: {
      describe: typeof rawPrompts.describe === 'string' ? rawPrompts.describe : '',
      suggestCategory: typeof rawPrompts.suggestCategory === 'string' ? rawPrompts.suggestCategory : '',
    },
    hasApiKey: Boolean(storedAiKey || envAiKey),
    apiKeySource: storedAiKey ? 'settings' : envAiKey ? 'env' : 'none',
  };
  if (!rawAi.provider && !rawAi.baseUrl && !rawAi.model) {
    ai.provider = DEFAULT_AI.provider;
    ai.baseUrl = DEFAULT_AI.baseUrl;
    ai.model = DEFAULT_AI.model;
  }
  const webdavRaw = rows.webdav && typeof rows.webdav === 'object' ? rows.webdav : {};
  const webdav = {
    enabled: Boolean(webdavRaw.enabled),
    url: webdavRaw.url || '',
    username: webdavRaw.username || '',
    hasPassword: Boolean(env?.WEBDAV_PASSWORD),
  };
  const blobBackupRaw = rows.blobBackup && typeof rows.blobBackup === 'object' ? rows.blobBackup : {};
  const blobBackup = sanitizeBlobBackup(blobBackupRaw, {});
  const features = sanitizeFeatures(rows.features);
  return { site, website, ui, search, ticker, weather, icon, ai, webdav, blobBackup, features };
}

function sanitizeAi(input, existing) {
  const base = existing && typeof existing === 'object' ? existing : {};
  const next = input && typeof input === 'object' ? input : {};
  const provider = AI_PROVIDERS.includes(next.provider)
    ? next.provider
    : AI_PROVIDERS.includes(base.provider)
      ? base.provider
      : 'custom';
  const basePrompts = base.prompts && typeof base.prompts === 'object' ? base.prompts : {};
  const nextPrompts = next.prompts && typeof next.prompts === 'object' ? next.prompts : {};
  const out = {
    provider,
    baseUrl: normalizeAiBaseUrl(
      provider,
      typeof next.baseUrl === 'string' ? next.baseUrl : base.baseUrl || '',
    ),
    model: typeof next.model === 'string' ? next.model : base.model || '',
    prompts: {
      describe:
        typeof nextPrompts.describe === 'string'
          ? nextPrompts.describe.slice(0, 4000)
          : typeof basePrompts.describe === 'string'
            ? basePrompts.describe
            : '',
      suggestCategory:
        typeof nextPrompts.suggestCategory === 'string'
          ? nextPrompts.suggestCategory.slice(0, 4000)
          : typeof basePrompts.suggestCategory === 'string'
            ? basePrompts.suggestCategory
            : '',
    },
  };
  if (next.clearApiKey === true) {
    // Explicitly remove the stored key.
  } else if (typeof next.apiKey === 'string' && next.apiKey.trim()) {
    out.apiKey = next.apiKey.trim().slice(0, 4096);
  } else if (provider === base.provider && typeof base.apiKey === 'string' && base.apiKey) {
    out.apiKey = base.apiKey;
  }
  return out;
}

function sanitizeWebdav(input, existing) {
  const base = existing && typeof existing === 'object' ? existing : {};
  const next = input && typeof input === 'object' ? input : {};
  return {
    enabled: typeof next.enabled === 'boolean' ? next.enabled : Boolean(base.enabled),
    url: typeof next.url === 'string' ? next.url : base.url || '',
    username: typeof next.username === 'string' ? next.username : base.username || '',
  };
}

function shallowObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function pickFields(obj, keys) {
  const out = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) out[key] = obj[key];
  }
  return out;
}

const SITE_KEYS = [
  'siteTitle',
  'navigationName',
  'sidebarName',
  'faviconUrl',
  'navigationNameTheme',
  'sidebarNameTheme',
  'navigationNameColor',
  'sidebarNameColor',
];
const WEBSITE_KEYS = ['icp', 'mps'];
const UI_KEYS = ['defaultViewMode', 'showPinnedWebsites', 'showCommonCategory', 'showGithubLink', 'githubUrl'];
const SEARCH_KEYS = ['mode', 'defaultEngine', 'fallbackEngine', 'externalSources', 'selectedSource', 'customEngines', 'customEngineUrl', 'customEngineIcon'];
const TICKER_KEYS = [
  'enabled', 'source', 'mastodonInstance', 'mastodonUsername', 'mastodonLimit',
  'mastodonExcludeReplies', 'mastodonExcludeReblogs', 'memosHost', 'memosToken',
  'memosLimit', 'memosCreator', 'memosVisibility', 'customItems',
];
const WEATHER_KEYS = [
  'enabled', 'provider', 'audience', 'unit', 'qweatherHost', 'qweatherApiKey', 'qweatherLocation',
  'openweatherApiKey', 'openweatherCity', 'visualcrossingApiKey', 'visualcrossingLocation',
  'accuweatherApiKey', 'accuweatherLocationKey', 'openMeteoCity',
];
const ICON_KEYS = ['source', 'overrideLinkSource', 'faviconextractor', 'google', 'customapi', 'customurl'];
const FEATURE_KEYS = ['deadLinkCheckEnabled', 'deadLinkHideAfter', 'categoryDefaultExpandDepth', 'customContextMenuEnabled'];

function sanitizeColor(value, fallback) {
  const color = String(value || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : fallback;
}

function sanitizeSite(raw) {
  const merged = { ...DEFAULT_SITE, ...shallowObject(raw) };
  merged.navigationNameTheme = NAVIGATION_NAME_THEME_IDS.includes(merged.navigationNameTheme)
    ? merged.navigationNameTheme
    : DEFAULT_SITE.navigationNameTheme;
  merged.sidebarNameTheme = NAVIGATION_NAME_THEME_IDS.includes(merged.sidebarNameTheme)
    ? merged.sidebarNameTheme
    : DEFAULT_SITE.sidebarNameTheme;
  merged.navigationNameColor = sanitizeColor(merged.navigationNameColor, DEFAULT_SITE.navigationNameColor);
  merged.sidebarNameColor = sanitizeColor(merged.sidebarNameColor, DEFAULT_SITE.sidebarNameColor);
  return pickFields(merged, SITE_KEYS);
}

function sanitizeFeatures(raw) {
  const merged = { ...DEFAULT_FEATURES, ...shallowObject(raw) };
  const depth = Number(merged.categoryDefaultExpandDepth);
  merged.categoryDefaultExpandDepth =
    Number.isFinite(depth) && depth >= -1 && depth <= 10
      ? Math.trunc(depth)
      : DEFAULT_FEATURES.categoryDefaultExpandDepth;
  merged.deadLinkCheckEnabled = Boolean(merged.deadLinkCheckEnabled);
  const hideAfter = Number(merged.deadLinkHideAfter);
  merged.deadLinkHideAfter =
    Number.isFinite(hideAfter) && hideAfter >= 0 && hideAfter <= 100
      ? Math.trunc(hideAfter)
      : DEFAULT_FEATURES.deadLinkHideAfter;
  merged.customContextMenuEnabled =
    typeof merged.customContextMenuEnabled === 'boolean'
      ? merged.customContextMenuEnabled
      : DEFAULT_FEATURES.customContextMenuEnabled;
  return pickFields(merged, FEATURE_KEYS);
}

function mergeIcon(existing, input) {
  const base = shallowObject(existing);
  const next = shallowObject(input);
  const merged = { ...DEFAULT_ICON, ...base, ...next };
  for (const key of ['faviconextractor', 'google', 'customapi', 'customurl']) {
    merged[key] = {
      ...DEFAULT_ICON[key],
      ...shallowObject(base[key]),
      ...shallowObject(next[key]),
    };
  }
  merged.source = ICON_SOURCE_IDS.includes(merged.source) ? merged.source : DEFAULT_ICON.source;
  merged.overrideLinkSource = Boolean(merged.overrideLinkSource);
  merged.customapi.param = merged.customapi.param === 'URL' ? 'URL' : 'DOMAIN';
  merged.customapi.url = typeof merged.customapi.url === 'string' ? merged.customapi.url.trim().slice(0, 2048) : '';
  merged.customurl.url = typeof merged.customurl.url === 'string' ? merged.customurl.url.trim().slice(0, 2048) : '';
  return pickFields(merged, ICON_KEYS);
}

function sanitizeBlobBackup(input, existing) {
  const base = existing && typeof existing === 'object' ? existing : {};
  const next = input && typeof input === 'object' ? input : {};
  const rawName = typeof next.storeName === 'string' ? next.storeName.trim() : base.storeName || DEFAULT_BLOB_BACKUP.storeName;
  const storeName = /^[a-zA-Z0-9._-]{1,64}$/.test(rawName) && rawName !== 'favicons' ? rawName : DEFAULT_BLOB_BACKUP.storeName;
  return {
    enabled: typeof next.enabled === 'boolean' ? next.enabled : Boolean(base.enabled),
    storeName,
    includeIcons:
      typeof next.includeIcons === 'boolean'
        ? next.includeIcons
        : base.includeIcons !== false,
  };
}

export function normalizeSettingsUpdate(input, existingRows = {}) {
  const src = shallowObject(input);
  const existing = shallowObject(existingRows);
  const updates = {};
  if (src.site) {
    updates.site = sanitizeSite({
      ...DEFAULT_SITE,
      ...shallowObject(existing.site),
      ...shallowObject(src.site),
    });
  }
  if (src.website) {
    const base = shallowObject(existing.website);
    const next = shallowObject(src.website);
    const expiry = {
      ...DEFAULT_WEBSITE.passwordExpiry,
      ...shallowObject(base.passwordExpiry),
      ...shallowObject(next.passwordExpiry),
    };
    const merged = { ...DEFAULT_WEBSITE, ...base, ...next, passwordExpiry: expiry };
    updates.website = {
      ...pickFields(merged, WEBSITE_KEYS),
      passwordExpiry: {
        value: Number.isFinite(Number(expiry.value)) && Number(expiry.value) > 0 ? Math.trunc(Number(expiry.value)) : 1,
        unit: ['day', 'week', 'month', 'year', 'permanent'].includes(expiry.unit) ? expiry.unit : 'week',
      },
    };
  }
  if (src.ui) {
    const mergedUi = { ...DEFAULT_UI, ...shallowObject(existing.ui), ...shallowObject(src.ui) };
    mergedUi.githubUrl = sanitizeGithubUrl(mergedUi.githubUrl);
    updates.ui = pickFields(mergedUi, UI_KEYS);
  }
  if (src.search) {
    const nextSearch = shallowObject(src.search);
    const merged = { ...DEFAULT_SEARCH, ...shallowObject(existing.search), ...nextSearch };
    if (!merged.defaultEngine || merged.defaultEngine === 'duckduckgo') merged.defaultEngine = 'internal';
    if (!merged.fallbackEngine || merged.fallbackEngine === 'internal') merged.fallbackEngine = 'google';
    if (merged.defaultEngine === 'bing' && merged.fallbackEngine === 'bing') {
      merged.defaultEngine = 'internal';
      merged.fallbackEngine = 'google';
    }
    const hasCustomEnginesInput = Array.isArray(nextSearch.customEngines);
    const customEngines = hasCustomEnginesInput
      ? sanitizeCustomEngines(nextSearch.customEngines)
      : sanitizeCustomEngines(merged.customEngines);
    merged.customEngines = customEngines;
    if (hasCustomEnginesInput) {
      merged.customEngineUrl = customEngines[0]?.url || '';
      merged.customEngineIcon = customEngines[0]?.icon || '';
    } else if (customEngines.length === 0 && merged.customEngineUrl) {
      merged.customEngines = sanitizeCustomEngines([
        {
          id: 'custom',
          name: '自定义',
          url: merged.customEngineUrl,
          icon: merged.customEngineIcon || '',
        },
      ]);
    }
    updates.search = pickFields(merged, SEARCH_KEYS);
  }
  if (src.ticker) {
    updates.ticker = pickFields(
      { ...DEFAULT_TICKER, ...shallowObject(existing.ticker), ...shallowObject(src.ticker) },
      TICKER_KEYS,
    );
  }
  if (src.weather) {
    const baseWeather = shallowObject(existing.weather);
    const nextWeather = shallowObject(src.weather);
    const mergedWeather = {
      ...DEFAULT_WEATHER,
      ...baseWeather,
      ...nextWeather,
    };
    const provider = mergedWeather.provider || DEFAULT_WEATHER.provider;
    const providerChanged = Boolean(nextWeather.provider && nextWeather.provider !== baseWeather.provider);
    const audienceSource =
      nextWeather.audience !== undefined
        ? nextWeather.audience
        : providerChanged
          ? undefined
          : baseWeather.audience;
    mergedWeather.audience =
      audienceSource === 'owner' || audienceSource === 'visitor'
        ? audienceSource
        : provider === 'jinrishici'
          ? 'visitor'
          : 'owner';
    updates.weather = pickFields(mergedWeather, WEATHER_KEYS);
  }
  if (src.icon) updates.icon = mergeIcon(existing.icon, src.icon);
  if (src.ai) updates.ai = sanitizeAi(src.ai, existing.ai);
  if (src.webdav) updates.webdav = sanitizeWebdav(src.webdav, existing.webdav);
  if (src.blobBackup) updates.blobBackup = sanitizeBlobBackup(src.blobBackup, existing.blobBackup);
  if (src.features) {
    updates.features = sanitizeFeatures({
      ...DEFAULT_FEATURES,
      ...shallowObject(existing.features),
      ...shallowObject(src.features),
    });
  }
  return updates;
}

export const urlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .transform((value, ctx) => {
    const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const u = new URL(normalized);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        ctx.addIssue({ code: 'custom', message: 'URL 只支持 http 或 https' });
        return z.NEVER;
      }
      return u.toString();
    } catch {
      ctx.addIssue({ code: 'custom', message: 'URL 格式不正确' });
      return z.NEVER;
    }
  });

export const linkCreateSchema = z.object({
  categoryId: z.string().trim().min(1).max(128).optional().default('common'),
  title: z.string().trim().min(1).max(300),
  url: urlSchema,
  description: z.string().max(2000).optional().default(DEFAULT_LINK_DESCRIPTION),
  icon: z.string().max(4096).optional().default(''),
  iconType: z.string().max(64).optional().default('google'),
  iconConfig: z.record(z.string(), z.unknown()).optional().default({}),
  customIconUrl: z.string().max(4096).optional().default(''),
  edgeoneBlobUrl: z.string().max(4096).optional().default(''),
  cloudflareR2Url: z.string().max(4096).optional().default(''),
  pinned: z.boolean().optional().default(false),
  pinnedOrder: z.number().int().nullable().optional(),
  order: z.number().int().optional().default(0),
  weight: z.number().int().optional().default(0),
  hidden: z.boolean().optional().default(false),
});

export const linkUpdateSchema = z.object({
  categoryId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  url: urlSchema.optional(),
  description: z.string().max(2000).optional(),
  icon: z.string().max(4096).optional(),
  iconType: z.string().max(64).optional(),
  iconConfig: z.record(z.string(), z.unknown()).optional(),
  customIconUrl: z.string().max(4096).optional(),
  edgeoneBlobUrl: z.string().max(4096).optional(),
  cloudflareR2Url: z.string().max(4096).optional(),
  pinned: z.boolean().optional(),
  pinnedOrder: z.number().int().nullable().optional(),
  order: z.number().int().optional(),
  weight: z.number().int().optional(),
  hidden: z.boolean().optional(),
});

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(128),
  icon: z.string().trim().min(1).max(64).optional().default('Folder'),
  parentId: z.string().trim().max(128).nullable().optional(),
  weight: z.number().int().optional().default(0),
  password: z.string().max(256).optional(),
});

export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(128).optional(),
  icon: z.string().trim().min(1).max(64).optional(),
  parentId: z.string().trim().max(128).nullable().optional(),
  weight: z.number().int().optional(),
  password: z.string().max(256).optional(),
  clearPassword: z.boolean().optional(),
});

export const categoryVerifySchema = z.object({
  password: z.string().min(1).max(256),
});

export const categoriesSyncSchema = z.object({
  categories: z.array(
    z.object({
      id: z.string().trim().min(1).max(128),
      name: z.string().trim().min(1).max(128),
      icon: z.string().trim().min(1).max(64).optional().default('Folder'),
      parentId: z.string().trim().max(128).nullable().optional(),
      weight: z.number().int().optional().default(0),
      password: z.string().max(256).optional(),
      clearPassword: z.boolean().optional(),
      createdAt: z.union([z.string(), z.number()]).optional(),
      hasPassword: z.boolean().optional(),
    }),
  ),
});

export const reorderSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1).max(128),
      order: z.number().int().optional(),
      weight: z.number().int().optional(),
      pinned: z.boolean().optional(),
      pinnedOrder: z.number().int().nullable().optional(),
    }),
  ).max(1000),
});

export const replaceNavigationSchema = z.object({
  links: z.array(z.record(z.string(), z.unknown())).max(5000),
  categories: z.array(z.record(z.string(), z.unknown())).max(1000),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256),
});

export const setupSchema = z.object({
  token: z.string().min(1).max(512),
  username: z.string().trim().min(2).max(64),
  displayName: z.string().trim().max(128).optional().default(''),
  password: z.string().min(8).max(256),
});

export const verifyCodeSchema = z.object({
  code: z.string().trim().min(6).max(64),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(256),
});

export const totpSetupSchema = z.object({
  password: z.string().min(1).max(256),
});

export const totpEnableSchema = z.object({
  code: z.string().trim().min(6).max(8),
});

export const totpDisableSchema = z.object({
  password: z.string().max(256).optional(),
  code: z.string().trim().max(12).optional(),
});

export const reauthSchema = z.object({
  password: z.string().min(1).max(256),
});

export const accountCreateSchema = z.object({
  username: z.string().trim().min(2).max(64),
  displayName: z.string().trim().max(128).optional().default(''),
  role: z.enum(['admin', 'editor']).default('editor'),
  password: z.string().min(8).max(256),
});

export const accountUpdateSchema = z.object({
  displayName: z.string().trim().max(128).optional(),
  avatarUrl: z
    .string()
    .trim()
    .max(4096)
    .refine(
      (value) => !value || value.startsWith('/api/favicon?key=') || /^https?:\/\//i.test(value),
      '头像地址无效',
    )
    .optional(),
  role: z.enum(['admin', 'editor']).optional(),
  isActive: z.boolean().optional(),
});

export const apiKeyPermissionsSchema = z
  .object({
    read: z.boolean(),
    write: z.boolean(),
    delete: z.boolean(),
  })
  .refine((value) => value.read || value.write || value.delete, {
    message: '至少选择一项权限',
  });

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  permissions: apiKeyPermissionsSchema.optional(),
});

export const aiSchema = z.object({
  action: z.enum(['describe', 'suggest-category', 'test', 'models']),
  title: z.string().max(500).optional().default(''),
  url: z.string().max(2048).optional().default(''),
  categories: z
    .array(z.object({ id: z.string(), name: z.string() }))
    .max(200)
    .optional()
    .default([]),
  config: z
    .object({
      provider: z.string().max(64).optional(),
      baseUrl: z.string().max(2048).optional(),
      model: z.string().max(256).optional(),
      apiKey: z.string().max(4096).optional(),
      clearApiKey: z.boolean().optional(),
    })
    .optional(),
});

export const webdavSchema = z.object({
  operation: z.enum(['check', 'upload', 'download']),
  config: z
    .object({
      url: z.string().max(2048).optional().default(''),
      username: z.string().max(256).optional().default(''),
      enabled: z.boolean().optional().default(false),
    })
    .optional()
    .default({}),
  payload: z.unknown().optional(),
});

export const blobBackupSchema = z.object({
  operation: z.enum(['check', 'upload', 'download', 'list', 'delete']),
  config: z
    .object({
      storeName: z.string().max(64).optional().default(''),
      enabled: z.boolean().optional().default(false),
      includeIcons: z.boolean().optional().default(true),
    })
    .optional()
    .default({}),
  versionId: z.string().max(128).optional(),
  includeIcons: z.boolean().optional(),
  payload: z.unknown().optional(),
});

export const healthBatchSchema = z.object({
  linkIds: z.array(z.string().min(1).max(128)).min(1).max(20),
});

export const iconCacheBatchSchema = z.object({
  linkIds: z.array(z.string().min(1).max(128)).min(1).max(20),
  source: z.enum(ICON_SOURCE_IDS).optional(),
});

export const iconSourceTestSchema = z.object({
  sources: z.array(z.enum(ICON_SOURCE_IDS)).max(20).optional(),
});

export const uploadUrlSchema = z.object({
  filename: z.string().max(256).optional().default('icon.png'),
  contentType: z.string().max(128).optional().default('image/png'),
});

export const iconFetchSchema = z.object({
  url: urlSchema,
  iconType: z.string().max(64).optional().default('google'),
  iconConfig: z.record(z.string(), z.unknown()).optional().default({}),
  customIconUrl: z.string().max(4096).optional().default(''),
});
