import React, { createContext, useContext, useCallback, useMemo, useReducer, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  AIConfig,
  FeatureConfig,
  IconConfig,
  SearchConfig,
  SiteConfig,
  TickerConfig,
  ViewMode,
  WeatherConfig,
  WebsiteConfig,
  WebDavConfig,
  BlobBackupConfig,
  CatalogData,
} from '../../types';
import { DEFAULT_ICON_CONFIG, STORAGE_KEYS } from '../constants';
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_PROVIDER } from '../constants/ai';
import { CATALOG_QUERY_KEY, useCatalogQuery } from '../hooks/useCatalogQuery';
import { saveConfig as apiSaveConfig } from '../api/config';
import { clearAICredentialsCache } from '../api/ai';

interface ConfigState {
  site: SiteConfig;
  ai: AIConfig;
  website: WebsiteConfig;
  webdav: WebDavConfig;
  blobBackup: BlobBackupConfig;
  search: SearchConfig;
  icon: IconConfig;
  ticker: TickerConfig;
  weather: WeatherConfig;
  features: FeatureConfig;
  viewMode: ViewMode;
  showPinnedWebsites: boolean;
  showCommonCategory: boolean;
  showGithubLink: boolean;
  githubUrl: string;
  darkMode: boolean;
}

type ConfigAction =
  | { type: 'SET_SITE'; payload: SiteConfig }
  | { type: 'SET_AI'; payload: AIConfig }
  | { type: 'SET_WEBSITE'; payload: WebsiteConfig }
  | { type: 'SET_WEBDAV'; payload: WebDavConfig }
  | { type: 'SET_BLOB_BACKUP'; payload: BlobBackupConfig }
  | { type: 'SET_SEARCH'; payload: SearchConfig }
  | { type: 'SET_ICON'; payload: IconConfig }
  | { type: 'SET_TICKER'; payload: TickerConfig }
  | { type: 'SET_WEATHER'; payload: WeatherConfig }
  | { type: 'SET_FEATURES'; payload: FeatureConfig }
  | { type: 'SET_VIEW_MODE'; payload: ViewMode }
  | { type: 'SET_SHOW_PINNED'; payload: boolean }
  | { type: 'SET_SHOW_COMMON'; payload: boolean }
  | { type: 'SET_SHOW_GITHUB'; payload: boolean }
  | { type: 'SET_GITHUB_URL'; payload: string }
  | { type: 'SET_DARK_MODE'; payload: boolean }
  | { type: 'LOAD_CONFIG'; payload: Partial<ConfigState> };

interface ConfigContextValue extends ConfigState {
  initConfig: (config: Partial<ConfigState>) => void;
  setSite: (config: SiteConfig) => void;
  setAI: (config: AIConfig) => void;
  setWebsite: (config: WebsiteConfig) => void;
  setWebDav: (config: WebDavConfig) => void;
  setBlobBackup: (config: BlobBackupConfig) => void;
  setSearch: (config: SearchConfig) => void;
  setIcon: (config: IconConfig) => void;
  setMastodon: (config: TickerConfig) => void;
  setWeather: (config: WeatherConfig) => void;
  setFeatures: (config: FeatureConfig) => void;
  setViewMode: (mode: ViewMode) => void;
  setShowPinned: (show: boolean) => void;
  setShowCommonCategory: (show: boolean) => void;
  setShowGithubLink: (show: boolean) => void;
  setGithubUrl: (url: string) => void;
  setDarkMode: (dark: boolean) => void;
  saveAll: (overrides?: Record<string, unknown>) => Promise<void>;
}

const defaultSite: SiteConfig = {
  siteTitle: '蜗牛个人导航',
  navigationName: '蜗牛个人导航',
  sidebarName: '蜗牛导航',
  faviconUrl: '',
  navigationNameTheme: 'gradient',
  sidebarNameTheme: 'gradient',
  navigationNameColor: '#2563eb',
  sidebarNameColor: '#2563eb',
};

const defaultAI: AIConfig = {
  provider: DEFAULT_AI_PROVIDER,
  baseUrl: DEFAULT_AI_BASE_URL,
  model: '',
  hasApiKey: false,
  apiKeySource: 'none',
  prompts: { describe: '', suggestCategory: '' },
};

const defaultWebsite: WebsiteConfig = {
  passwordExpiry: { value: 1, unit: 'week' },
  icp: '',
  mps: '',
};

const defaultWebDav: WebDavConfig = {
  url: '',
  username: '',
  enabled: false,
  hasPassword: false,
};

const defaultBlobBackup: BlobBackupConfig = {
  enabled: false,
  storeName: 'favorite-backups',
  includeIcons: true,
};

const defaultSearch: SearchConfig = {
  mode: 'internal',
  externalSources: [],
  selectedSource: null,
  defaultEngine: 'internal',
  fallbackEngine: 'google',
  customEngines: [],
};

const defaultTicker: TickerConfig = {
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

const defaultWeather: WeatherConfig = {
  enabled: false,
  provider: 'jinrishici',
  audience: 'visitor',
  unit: 'celsius',
  openMeteoCity: '',
};

const defaultFeatures: FeatureConfig = {
  deadLinkCheckEnabled: false,
  deadLinkHideAfter: 0,
  categoryDefaultExpandDepth: 0,
  customContextMenuEnabled: true,
};

function configReducer(state: ConfigState, action: ConfigAction): ConfigState {
  switch (action.type) {
    case 'SET_SITE':
      return { ...state, site: action.payload };
    case 'SET_AI':
      return { ...state, ai: action.payload };
    case 'SET_WEBSITE':
      return { ...state, website: action.payload };
    case 'SET_WEBDAV':
      return { ...state, webdav: action.payload };
    case 'SET_BLOB_BACKUP':
      return { ...state, blobBackup: action.payload };
    case 'SET_SEARCH':
      return { ...state, search: action.payload };
    case 'SET_ICON':
      return { ...state, icon: action.payload };
    case 'SET_TICKER':
      return { ...state, ticker: action.payload };
    case 'SET_WEATHER':
      return { ...state, weather: action.payload };
    case 'SET_FEATURES':
      return { ...state, features: action.payload };
    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.payload };
    case 'SET_SHOW_PINNED':
      return { ...state, showPinnedWebsites: action.payload };
    case 'SET_SHOW_COMMON':
      return { ...state, showCommonCategory: action.payload };
    case 'SET_SHOW_GITHUB':
      return { ...state, showGithubLink: action.payload };
    case 'SET_GITHUB_URL':
      return { ...state, githubUrl: action.payload };
    case 'SET_DARK_MODE':
      return { ...state, darkMode: action.payload };
    case 'LOAD_CONFIG':
      return { ...state, ...action.payload };
    default:
      return state;
  }
}

function applyTheme(dark: boolean) {
  if (dark) {
    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
  }
}

const ConfigContext = createContext<ConfigContextValue | null>(null);

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const catalogQuery = useCatalogQuery();
  const catalogSettings = catalogQuery.data?.settings;

  const savedTheme = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.THEME_KEY) : null;
  const systemPrefersDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const savedViewMode =
    typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.VIEW_MODE_KEY) : null;

  const [state, dispatch] = useReducer(configReducer, {
    site: defaultSite,
    ai: defaultAI,
    website: defaultWebsite,
    webdav: defaultWebDav,
    blobBackup: defaultBlobBackup,
    search: defaultSearch,
    icon: DEFAULT_ICON_CONFIG as unknown as IconConfig,
    ticker: defaultTicker,
    weather: defaultWeather,
    features: defaultFeatures,
    showCommonCategory: true,
    showGithubLink: true,
    githubUrl: 'https://github.com/eallion/favorite',
    viewMode:
      savedViewMode === 'detailed' || savedViewMode === 'compact' || savedViewMode === 'app'
        ? (savedViewMode as ViewMode)
        : 'detailed',
    showPinnedWebsites: true,
    darkMode: savedTheme ? savedTheme === 'dark' : systemPrefersDark,
  });

  useEffect(() => {
    applyTheme(state.darkMode);
  }, [state.darkMode]);

  useEffect(() => {
    if (!catalogSettings) return;
    const resolvedViewMode: ViewMode =
      savedViewMode === 'detailed' || savedViewMode === 'compact' || savedViewMode === 'app'
        ? (savedViewMode as ViewMode)
        : (catalogSettings.ui?.defaultViewMode || 'detailed');
    dispatch({
      type: 'LOAD_CONFIG',
      payload: {
        site: { ...defaultSite, ...catalogSettings.site },
        ai: {
          ...defaultAI,
          ...catalogSettings.ai,
          prompts: { ...defaultAI.prompts, ...(catalogSettings.ai?.prompts || {}) },
        },
        website: {
          ...defaultWebsite,
          ...catalogSettings.website,
          passwordExpiry: {
            ...defaultWebsite.passwordExpiry,
            ...(catalogSettings.website?.passwordExpiry || {}),
          },
        },
        webdav: { ...defaultWebDav, ...catalogSettings.webdav },
        blobBackup: { ...defaultBlobBackup, ...catalogSettings.blobBackup },
        search: { ...defaultSearch, ...catalogSettings.search },
        icon: { ...(DEFAULT_ICON_CONFIG as unknown as IconConfig), ...catalogSettings.icon },
        ticker: { ...defaultTicker, ...catalogSettings.ticker },
        weather: {
          ...defaultWeather,
          ...catalogSettings.weather,
          audience:
            catalogSettings.weather?.audience ||
            (catalogSettings.weather?.provider && catalogSettings.weather.provider !== 'jinrishici'
              ? 'owner'
              : 'visitor'),
        },
        features: { ...defaultFeatures, ...catalogSettings.features },
        showPinnedWebsites:
          typeof catalogSettings.ui?.showPinnedWebsites === 'boolean'
            ? catalogSettings.ui.showPinnedWebsites
            : true,
        showCommonCategory:
          typeof catalogSettings.ui?.showCommonCategory === 'boolean'
            ? catalogSettings.ui.showCommonCategory
            : true,
        showGithubLink:
          typeof catalogSettings.ui?.showGithubLink === 'boolean'
            ? catalogSettings.ui.showGithubLink
            : true,
        githubUrl:
          typeof catalogSettings.ui?.githubUrl === 'string' && catalogSettings.ui.githubUrl.trim()
            ? catalogSettings.ui.githubUrl
            : 'https://github.com/eallion/favorite',
        viewMode: resolvedViewMode,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogSettings]);

  useEffect(() => {
    document.title = state.site.siteTitle || '蜗牛个人导航';
    let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = state.site.faviconUrl || '/favicon.ico';
  }, [state.site.siteTitle, state.site.faviconUrl]);

  const setSite = useCallback((config: SiteConfig) => dispatch({ type: 'SET_SITE', payload: config }), []);
  const setAI = useCallback((config: AIConfig) => dispatch({ type: 'SET_AI', payload: config }), []);
  const setWebsite = useCallback((config: WebsiteConfig) => dispatch({ type: 'SET_WEBSITE', payload: config }), []);
  const setWebDav = useCallback((config: WebDavConfig) => dispatch({ type: 'SET_WEBDAV', payload: config }), []);
  const setBlobBackup = useCallback((config: BlobBackupConfig) => dispatch({ type: 'SET_BLOB_BACKUP', payload: config }), []);
  const setSearch = useCallback((config: SearchConfig) => dispatch({ type: 'SET_SEARCH', payload: config }), []);
  const setIcon = useCallback((config: IconConfig) => dispatch({ type: 'SET_ICON', payload: config }), []);
  const setMastodon = useCallback((config: TickerConfig) => dispatch({ type: 'SET_TICKER', payload: config }), []);
  const setWeather = useCallback((config: WeatherConfig) => dispatch({ type: 'SET_WEATHER', payload: config }), []);
  const setFeatures = useCallback((config: FeatureConfig) => dispatch({ type: 'SET_FEATURES', payload: config }), []);
  const setShowPinned = useCallback((show: boolean) => dispatch({ type: 'SET_SHOW_PINNED', payload: show }), []);
  const setShowCommonCategory = useCallback((show: boolean) => dispatch({ type: 'SET_SHOW_COMMON', payload: show }), []);
  const setShowGithubLink = useCallback((show: boolean) => dispatch({ type: 'SET_SHOW_GITHUB', payload: show }), []);
  const setGithubUrl = useCallback((url: string) => dispatch({ type: 'SET_GITHUB_URL', payload: url }), []);

  const setViewMode = useCallback((mode: ViewMode) => {
    dispatch({ type: 'SET_VIEW_MODE', payload: mode });
    try {
      localStorage.setItem(STORAGE_KEYS.VIEW_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setDarkMode = useCallback((dark: boolean) => {
    dispatch({ type: 'SET_DARK_MODE', payload: dark });
    try {
      localStorage.setItem(STORAGE_KEYS.THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, []);

  const initConfig = useCallback((config: Partial<ConfigState>) => {
    const filtered = Object.fromEntries(
      Object.entries(config).filter(([, value]) => {
        if (value === undefined || value === null) return false;
        if (typeof value === 'object') return Object.keys(value).length > 0;
        return true;
      }),
    );
    if (Object.keys(filtered).length > 0) {
      dispatch({ type: 'LOAD_CONFIG', payload: filtered });
    }
  }, []);

  const saveAll = useCallback(async (overrides: Record<string, unknown> = {}) => {
    const payload: Record<string, unknown> = {
      site: state.site,
      ai: {
        provider: state.ai.provider,
        baseUrl: state.ai.baseUrl,
        model: state.ai.model,
        prompts: state.ai.prompts || { describe: '', suggestCategory: '' },
        ...(state.ai.apiKey ? { apiKey: state.ai.apiKey } : {}),
        ...(state.ai.clearApiKey ? { clearApiKey: true } : {}),
      },
      website: state.website,
      webdav: { enabled: state.webdav.enabled, url: state.webdav.url, username: state.webdav.username },
      blobBackup: {
        enabled: state.blobBackup.enabled,
        storeName: state.blobBackup.storeName,
        includeIcons: state.blobBackup.includeIcons !== false,
      },
      search: state.search,
      icon: state.icon,
      ticker: state.ticker,
      weather: state.weather,
      features: state.features,
      ui: {
        defaultViewMode: state.viewMode,
        showPinnedWebsites: state.showPinnedWebsites,
        showCommonCategory: state.showCommonCategory,
        showGithubLink: state.showGithubLink,
        githubUrl: state.githubUrl,
      },
      ...overrides,
    };
    const result = await apiSaveConfig(payload);
    clearAICredentialsCache();
    queryClient.setQueryData<CatalogData>(CATALOG_QUERY_KEY, (old) =>
      old ? { ...old, settings: { ...old.settings, ...result.settings } } : old,
    );
  }, [
    state.site,
    state.ai,
    state.website,
    state.webdav,
    state.blobBackup,
    state.search,
    state.icon,
    state.ticker,
    state.weather,
    state.features,
    state.viewMode,
    state.showPinnedWebsites,
    state.showCommonCategory,
    state.showGithubLink,
    state.githubUrl,
    queryClient,
  ]);

  const value = useMemo<ConfigContextValue>(
    () => ({
      ...state,
      initConfig,
      setSite,
      setAI,
      setWebsite,
      setWebDav,
      setBlobBackup,
      setSearch,
      setIcon,
      setMastodon,
      setWeather,
      setFeatures,
      setViewMode,
      setShowPinned,
      setShowCommonCategory,
      setShowGithubLink,
      setGithubUrl,
      setDarkMode,
      saveAll,
    }),
    [
      state,
      initConfig,
      setSite,
      setAI,
      setWebsite,
      setWebDav,
      setBlobBackup,
      setSearch,
      setIcon,
      setMastodon,
      setWeather,
      setFeatures,
      setViewMode,
      setShowPinned,
      setShowCommonCategory,
      setShowGithubLink,
      setGithubUrl,
      setDarkMode,
      saveAll,
    ],
  );

  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export function useConfigContext() {
  const ctx = useContext(ConfigContext);
  if (!ctx) throw new Error('useConfigContext must be used within ConfigProvider');
  return ctx;
}
