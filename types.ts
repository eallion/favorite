export interface LinkItem {
  id: string;
  title: string;
  url: string;
  icon?: string;
  description?: string;
  categoryId: string;
  createdAt: number;
  updatedAt?: number;
  pinned?: boolean;
  pinnedOrder?: number;
  order?: number;
  weight?: number;
  iconType?: string;
  iconConfig?: Record<string, unknown>;
  customIconUrl?: string;
  edgeoneBlobUrl?: string;
  cloudflareR2Url?: string;
  healthStatus?: HealthStatus;
  healthCheckedAt?: number;
  healthStatusCode?: number;
  healthError?: string;
  healthFailCount?: number;
  hidden?: boolean;
}

export type HealthStatus = 'unknown' | 'healthy' | 'unreachable' | 'blocked' | 'dead';

export interface Category {
  id: string;
  name: string;
  icon: string;
  hasPassword?: boolean;
  parentId?: string;
  isSubcategory?: boolean;
  weight?: number;
}

export interface AppState {
  links: LinkItem[];
  categories: Category[];
  darkMode: boolean;
}

export interface WebDavConfig {
  url: string;
  username: string;
  enabled: boolean;
  hasPassword?: boolean;
}

export interface BlobBackupConfig {
  enabled: boolean;
  storeName: string;
  includeIcons: boolean;
}

export type AIProvider = 'claude' | 'openai' | 'gemini' | 'grok' | 'deepseek' | 'custom';

export interface AIProviderConfig {
  baseUrl: string;
  model: string;
}

export interface AIPrompts {
  describe?: string;
  suggestCategory?: string;
}

export interface AIConfig {
  provider: AIProvider;
  baseUrl: string;
  model: string;
  hasApiKey?: boolean;
  apiKeySource?: 'settings' | 'env' | 'none';
  apiKey?: string;
  clearApiKey?: boolean;
  prompts?: AIPrompts;
}

export type NavigationNameTheme =
  | 'gradient'
  | 'ocean'
  | 'sunset'
  | 'forest'
  | 'gold'
  | 'neon'
  | 'solid'
  | 'mono';

export interface SiteConfig {
  siteTitle: string;
  navigationName: string;
  sidebarName: string;
  faviconUrl: string;
  navigationNameTheme?: NavigationNameTheme;
  sidebarNameTheme?: NavigationNameTheme;
  navigationNameColor?: string;
  sidebarNameColor?: string;
}

export interface FeatureConfig {
  deadLinkCheckEnabled: boolean;
  deadLinkHideAfter?: number;
  categoryDefaultExpandDepth?: number;
  customContextMenuEnabled?: boolean;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  role: 'admin' | 'editor';
  mustChangePassword: boolean;
}

export interface AccountSummary extends AuthUser {
  isActive: boolean;
  createdAt?: number;
  lastLoginAt?: number;
}

export interface PasskeyCredential {
  id: string;
  name: string;
  createdAt?: number;
  lastUsedAt?: number;
  deviceType?: string;
  backedUp?: boolean;
}

export interface TOTPStatus {
  enabled: boolean;
}

export interface ApiKeyPermissions {
  read: boolean;
  write: boolean;
  delete: boolean;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  permissions: ApiKeyPermissions;
  createdBy?: string;
  createdAt?: number;
  lastUsedAt?: number;
  updatedAt?: number;
}

// 视图模式类型
export type ViewMode = 'compact' | 'detailed' | 'app';

// 图标获取方式类型
export type IconSourceType =
  | 'google'
  | 'faviconextractor'
  | 'duckduckgo'
  | 'iconhorse'
  | 'faviconim'
  | 'yandex'
  | 'gstatic'
  | 'bitwarden'
  | 'customapi'
  | 'customurl'
  | 'upload-edgeone'
  | 'upload-cloudflare';

// 图标配置
export interface IconConfig {
  source: IconSourceType;
  overrideLinkSource?: boolean;
  faviconextractor?: {
    enabled: boolean;
  };
  google?: {
    enabled: boolean;
    apiKey?: string;
  };
  customapi?: {
    enabled: boolean;
    url: string;
    param?: 'URL' | 'DOMAIN';
    headers?: Record<string, string>;
  };
  customurl?: {
    enabled: boolean;
    url: string;
  };
}

// 密码过期时间单位
export type PasswordExpiryUnit = 'day' | 'week' | 'month' | 'year' | 'permanent';

// 密码过期时间配置
export interface PasswordExpiryConfig {
  value: number; // 数值
  unit: PasswordExpiryUnit; // 单位
}

// 网站配置
export interface WebsiteConfig {
  passwordExpiry: PasswordExpiryConfig;
  icp?: string;
  mps?: string;
}

// 搜索模式类型
export type SearchMode = 'internal' | 'external';

// 外部搜索源配置
export interface ExternalSearchSource {
  id: string;
  name: string;
  url: string;
  icon?: string;
  enabled: boolean;
  createdAt: number;
}

// 自定义搜索引擎
export interface CustomSearchEngine {
  id: string;
  name: string;
  url: string;
  icon?: string;
}

// 搜索配置
export interface SearchConfig {
  mode: SearchMode;
  externalSources: ExternalSearchSource[];
  selectedSource?: ExternalSearchSource | null; // 选中的搜索源
  defaultEngine?: string; // 默认搜索引擎 ID
  fallbackEngine?: string; // 默认站内搜索时用于切换的站外搜索引擎 ID
  customEngines?: CustomSearchEngine[]; // 自定义搜索引擎列表
  customEngineUrl?: string; // 旧版单自定义搜索引擎 URL
  customEngineIcon?: string; // 旧版单自定义搜索引擎 Logo (URL 或 SVG 代码)
}

// 滚动 Ticker 来源类型
export type TickerSource = 'mastodon' | 'memos' | 'custom';

// 滚动 Ticker 配置
export interface TickerConfig {
  enabled: boolean;
  source: TickerSource;
  // Mastodon
  mastodonInstance?: string;
  mastodonUsername?: string;
  mastodonLimit?: number;
  mastodonExcludeReplies?: boolean;
  mastodonExcludeReblogs?: boolean;
  // Memos
  memosHost?: string;
  memosToken?: string;
  memosLimit?: number;
  memosCreator?: string;
  memosVisibility?: 'PUBLIC' | 'PROTECTED' | 'PRIVATE';
  // Custom
  customItems?: string[];
}

// 天气 API 类型
export type WeatherProvider = 'jinrishici' | 'qweather' | 'openweather' | 'visualcrossing' | 'accuweather' | 'open-meteo';

// 天气配置
export interface WeatherConfig {
  enabled: boolean;
  provider: WeatherProvider;
  audience?: 'visitor' | 'owner';
  // QWeather
  qweatherHost?: string;
  qweatherApiKey?: string;
  qweatherLocation?: string;
  // OpenWeather
  openweatherApiKey?: string;
  openweatherCity?: string;
  // Visual Crossing
  visualcrossingApiKey?: string;
  visualcrossingLocation?: string;
  // AccuWeather
  accuweatherApiKey?: string;
  accuweatherLocationKey?: string;
  // Open-Meteo
  openMeteoCity?: string;
  // Common
  unit?: 'celsius' | 'fahrenheit';
}

// 完全统一的应用配置（包含所有配置）
export interface AppConfig {
  site?: SiteConfig;
  ai?: AIConfig;
  website?: WebsiteConfig;
  webdav?: WebDavConfig;
  blobBackup?: BlobBackupConfig;
  search?: SearchConfig;
  ticker?: TickerConfig;
  weather?: WeatherConfig;
  icon?: IconConfig;
  ui?: {
    defaultViewMode?: ViewMode;
    showPinnedWebsites?: boolean;
    showCommonCategory?: boolean;
    showGithubLink?: boolean;
    githubUrl?: string;
    darkMode?: boolean;
  };
  features?: FeatureConfig;
  preferences?: {
    [key: string]: any;
  };
}

export interface CatalogMeta {
  version: number;
  updatedAt: number;
  setupRequired: boolean;
}

export interface CatalogData {
  links: LinkItem[];
  categories: Category[];
  settings: {
    site: SiteConfig;
    website: WebsiteConfig;
    ui: {
      defaultViewMode: ViewMode;
      showPinnedWebsites: boolean;
      showCommonCategory: boolean;
      showGithubLink: boolean;
      githubUrl: string;
    };
    search: SearchConfig;
    ticker: TickerConfig;
    weather: WeatherConfig;
    icon: IconConfig;
    ai: AIConfig;
    webdav: WebDavConfig;
    blobBackup: BlobBackupConfig;
    features: FeatureConfig;
  };
  meta: CatalogMeta;
}

export interface AuthMeResponse {
  setupRequired: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'common', name: '常用推荐', icon: 'Star' },
  { id: 'tools', name: '工具', icon: 'Folder', isSubcategory: false },
  { id: 'life', name: '生活工具', icon: 'Target', parentId: 'tools', isSubcategory: true },
  { id: 'network', name: '网络工具', icon: 'Wifi', parentId: 'tools', isSubcategory: true },
];

export const INITIAL_LINKS: LinkItem[] = [
  { id: 'init1', title: '博客 Blog', url: 'https://www.eallion.com/', icon: '/favicons/eallion.png', description: '大大的小蜗牛的个人生活博客', categoryId: 'common', createdAt: Date.now(), pinned: true, pinnedOrder: 0 },
  { id: 'init2', title: 'Mastodon e5n.cc', url: 'https://e5n.cc/@eallion', icon: '/favicons/mastodon.svg', description: "Charles Chin's personal Mastodon.", categoryId: 'common', createdAt: Date.now(), pinned: true, pinnedOrder: 1 },
  { id: 'init3', title: 'Twitter 𝕏', url: 'https://x.com/eallion', icon: '/favicons/x.svg', description: 'Blaze your glory!', categoryId: 'common', createdAt: Date.now() },
  { id: 'init4', title: 'GitHub', url: 'https://github.com/eallion', icon: '/favicons/github.svg', description: 'Build and ship software on a single, collaborative platform', categoryId: 'common', createdAt: Date.now() },
  { id: 'init5', title: 'Cloudflare', url: 'https://dash.cloudflare.com/', icon: '/favicons/cloudflare.svg', description: 'Connect, protect, and build everywhere', categoryId: 'common', createdAt: Date.now() },
  { id: 'init6', title: 'Vercel', url: 'https://vercel.com', icon: '/favicons/vercel.svg', description: 'Build and deploy the best web experiences with the Frontend Cloud', categoryId: 'common', createdAt: Date.now() },
];
