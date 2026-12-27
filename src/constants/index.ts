export const APP_CONFIG = {
  name: '蜗牛个人导航',
  version: '3.0.0',
  description: '现代化云端导航页面',
  githubUrl: 'https://github.com/eallion/favorite',
} as const;

export const STORAGE_KEYS = {
  VIEW_MODE_KEY: 'favorite_view_mode_preference',
  THEME_KEY: 'favorite_theme_preference',
  MARKER_COOKIE: 'favorite_has_session',
} as const;

export const API_ENDPOINTS = {
  CATALOG: '/api/catalog',
  CONFIG: '/api/config',
  AUTH: '/api/auth',
  ME: '/api/auth/me',
  WEBDAV: '/api/webdav',
  AI: '/api/ai',
  AI_CREDENTIALS: '/api/ai/credentials',
} as const;

export const SECURITY_CONFIG = {
  maxInputLength: 1000,
  maxUrlLength: 2048,
  passwordMinLength: 8,
  sessionTimeout: 24 * 60 * 60 * 1000,
  maxLoginAttempts: 5,
  lockoutDuration: 15 * 60 * 1000,
} as const;

export const UI_CONFIG = {
  gridBreakpoints: {
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
  },
  animationDuration: {
    fast: 150,
    normal: 300,
    slow: 500,
  },
  sidebarWidth: 320,
  headerHeight: 64,
} as const;

export const DEFAULT_ICON_CONFIG = {
  source: 'google' as const,
  overrideLinkSource: false,
  faviconextractor: {
    enabled: true,
  },
  google: {
    enabled: true,
  },
  customapi: {
    enabled: false,
    url: '',
    param: 'DOMAIN' as const,
    headers: {},
  },
  customurl: {
    enabled: false,
    url: '',
  },
} as const;

export const SEARCH_ENGINES = [
  { id: 'internal', name: '站内搜索', url: '' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=' },
  { id: 'baidu', name: 'Baidu', url: 'https://www.baidu.com/s?wd=' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  { id: 'yandex', name: 'Yandex', url: 'https://yandex.com/search/?text=' },
  { id: 'so', name: '360 搜索', url: 'https://www.so.com/s?q=' },
] as const;
