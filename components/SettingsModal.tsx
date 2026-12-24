import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Save, Settings, Clock, LayoutGrid, MessageCircle, Cloud, BookOpen,
  CloudCog, Loader2, Plus, Trash2, Search, Shield, Link2,
  Activity, UserCog, HardDrive, RefreshCw, Globe,
} from 'lucide-react';
import type {
  AIConfig, CustomSearchEngine, FeatureConfig, IconConfig, IconSourceType, LinkItem, SearchConfig, SiteConfig,
  TickerConfig, TickerSource, ViewMode, WeatherConfig, WeatherProvider, WebsiteConfig,
} from '../types';
import { toast } from './Toast';
import { SEARCH_ENGINES } from '../src/constants';
import { useConfigContext } from '../src/contexts/ConfigContext';
import { useLinksContext } from '../src/contexts/LinksContext';
import { useCategoriesContext } from '../src/contexts/CategoriesContext';
import { useAuthContext } from '../src/contexts/AuthContext';
import { getCustomSearchEngines } from '../src/utils/searchEngines';
import BackupModal from './BackupModal';
import AccountSecurityModal from './AccountSecurityModal';
import AccountManagerModal from './AccountManagerModal';
import NavigationThemePicker from './NavigationThemePicker';
import { LogoSelect } from '../src/components/LogoSelect';
import { SearchEngineLogo } from '../src/components/SearchEngineLogo';
import { AI_PROVIDER_LOGOS } from '../src/components/icons/AILogos';
import { testAIConnection } from '../services/geminiService';
import { listAIModels } from '../src/api/ai';
import { clearLocalCatalogCache } from '../src/api/catalog';
import {
  cacheIcons,
  cleanupStorage,
  fetchIconStorage,
  testIconSources,
  type IconSourceTestResult,
  type IconStorageStats,
} from '../src/api/icons';
import { checkLinksHealth } from '../src/api/health';
import { useConfirm } from './ConfirmDialog';

export type SettingsView = 'main' | 'import' | 'backup' | 'account-security' | 'account-manager';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  supportsUpload?: boolean;
  initialView?: SettingsView;
}

const AI_PROVIDERS: Array<{ id: string; label: string; defaultBaseUrl: string; docUrl?: string }> = [
  { id: 'claude', label: 'Claude', defaultBaseUrl: 'https://api.anthropic.com/v1', docUrl: 'https://docs.anthropic.com' },
  { id: 'openai', label: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1', docUrl: 'https://platform.openai.com/docs' },
  { id: 'gemini', label: 'Gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', docUrl: 'https://ai.google.dev/gemini-api/docs/openai' },
  { id: 'grok', label: 'Grok', defaultBaseUrl: 'https://api.x.ai/v1', docUrl: 'https://docs.x.ai' },
  { id: 'deepseek', label: 'DeepSeek', defaultBaseUrl: 'https://api.deepseek.com/v1', docUrl: 'https://platform.deepseek.com' },
  { id: 'custom', label: 'OpenAI 兼容端点', defaultBaseUrl: '' },
];

const WEATHER_PROVIDERS: Array<{
  id: WeatherProvider;
  label: string;
  audience: 'visitor' | 'owner';
  needsKey: boolean;
  needsLocation: boolean;
  locationLabel?: string;
  locationPlaceholder?: string;
}> = [
  { id: 'jinrishici', label: '今日诗词（IP 自动定位，免费）', audience: 'visitor', needsKey: false, needsLocation: false },
  { id: 'qweather', label: '和风天气', audience: 'owner', needsKey: true, needsLocation: true, locationLabel: '城市名称或 Location ID', locationPlaceholder: '例如：北京 或 101010100' },
  { id: 'openweather', label: 'OpenWeather', audience: 'owner', needsKey: true, needsLocation: true, locationLabel: '城市名称', locationPlaceholder: '例如：Beijing' },
  { id: 'visualcrossing', label: 'Visual Crossing', audience: 'owner', needsKey: true, needsLocation: true, locationLabel: '城市或地址', locationPlaceholder: '例如：Beijing' },
  { id: 'accuweather', label: 'AccuWeather', audience: 'owner', needsKey: true, needsLocation: true, locationLabel: 'Location Key', locationPlaceholder: '例如：101924' },
  { id: 'open-meteo', label: 'Open-Meteo（免费，无需 API Key）', audience: 'owner', needsKey: false, needsLocation: true, locationLabel: '城市名称', locationPlaceholder: '例如：Beijing' },
];

const ICON_SOURCE_OPTIONS: Array<{ id: IconSourceType; label: string; description: string }> = [
  {
    id: 'upload-edgeone',
    label: 'EdgeOne Makers Blob',
    description: '抓取图标后写入 EdgeOne Makers Blob，适合长期保存；缓存仅在点击手动按钮时执行。',
  },
  {
    id: 'google',
    label: '自动获取网站图标（默认）',
    description: '优先读取站点 HTML 图标与 favicon.ico，失败时使用 Google / Favicon Extractor 兜底。',
  },
  { id: 'faviconextractor', label: 'Favicon Extractor', description: '使用 Favicon Extractor 获取高清网站图标。' },
  { id: 'duckduckgo', label: 'DuckDuckGo Icons', description: '使用 DuckDuckGo 图标服务。' },
  { id: 'iconhorse', label: 'IconHorse', description: '使用 IconHorse 图标服务。' },
  { id: 'faviconim', label: 'Favicon.im', description: '使用 Favicon.im 图标服务。' },
  { id: 'yandex', label: 'Yandex Favicon', description: '使用 Yandex 图标服务。' },
  { id: 'gstatic', label: 'Google Favicon V2', description: '使用 Google gstatic Favicon V2 接口。' },
  { id: 'bitwarden', label: 'Bitwarden Icons', description: '使用 Bitwarden 公共图标服务。' },
  { id: 'customurl', label: '自定义图片 URL', description: '使用自定义 URL 模板，支持 {domain} 与 {url} 占位符。' },
  { id: 'customapi', label: '自定义 API', description: '使用自定义 API 地址，支持 URL 或 DOMAIN 参数。' },
];

const DEFAULT_AI_PROMPTS = {
  describe: 'Title: {title}\nURL: {url}\n请用简体中文写一句不超过 15 个词的网站简介，只返回简介文本，不要引号。',
  suggestCategory:
    'Website: "{title}" ({url})\n\nAvailable Categories:\n{categories}\n\nReturn ONLY the id of the best matching category. If unsure, return \'common\'.',
};

interface Draft {
  site: SiteConfig;
  ai: AIConfig;
  website: WebsiteConfig;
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
}

function normalizeAiDraft(ai: AIConfig): AIConfig {
  return {
    ...ai,
    apiKey: '',
    clearApiKey: false,
    prompts: {
      describe: '',
      suggestCategory: '',
      ...(ai.prompts || {}),
    },
  };
}

function normalizeSearchDraft(search: SearchConfig): SearchConfig {
  const customEngines = getCustomSearchEngines(search);
  const validIds = new Set([
    ...SEARCH_ENGINES.map((engine) => engine.id),
    ...customEngines.map((engine) => engine.id),
  ]);
  const legacyBingDefault =
    search.defaultEngine === 'bing' && (!search.fallbackEngine || search.fallbackEngine === 'bing');
  const defaultEngine = legacyBingDefault
    ? 'internal'
    : search.defaultEngine && validIds.has(search.defaultEngine)
      ? search.defaultEngine
      : 'internal';
  const fallbackEngine = legacyBingDefault
    ? 'google'
    : search.fallbackEngine &&
        search.fallbackEngine !== 'internal' &&
        validIds.has(search.fallbackEngine)
      ? search.fallbackEngine
      : 'google';
  return { ...search, defaultEngine, fallbackEngine, customEngines };
}

function createCustomEngineId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function normalizeWeatherDraft(weather: WeatherConfig): WeatherConfig {
  const requested = weather.provider || 'jinrishici';
  const provider = WEATHER_PROVIDERS.some((item) => item.id === requested)
    ? requested
    : 'jinrishici';
  const audience =
    weather.audience || (provider === 'jinrishici' ? 'visitor' : 'owner');
  return {
    ...weather,
    provider,
    audience,
    openMeteoCity: weather.openMeteoCity || '',
  };
}

type SettingsConfig = ReturnType<typeof useConfigContext>;

function createDraftFromConfig(config: SettingsConfig): Draft {
  return {
    site: {
      ...config.site,
      navigationNameColor: config.site.navigationNameColor || '#2563eb',
      sidebarNameColor: config.site.sidebarNameColor || '#2563eb',
    },
    ai: normalizeAiDraft(config.ai),
    website: {
      ...config.website,
      passwordExpiry: {
        ...config.website.passwordExpiry,
        unit:
          config.website.passwordExpiry?.unit === 'permanent'
            ? 'year'
            : config.website.passwordExpiry?.unit || 'week',
      },
    },
    search: normalizeSearchDraft(config.search),
    icon: {
      ...config.icon,
      source: ICON_SOURCE_OPTIONS.some((option) => option.id === config.icon?.source)
        ? (config.icon?.source as IconSourceType)
        : 'google',
      overrideLinkSource: Boolean(config.icon?.overrideLinkSource),
      customurl: { enabled: false, url: '', ...(config.icon?.customurl || {}) },
      customapi: {
        enabled: false,
        url: '',
        headers: {},
        param: 'DOMAIN',
        ...(config.icon?.customapi || {}),
      },
    },
    ticker: config.ticker,
    weather: normalizeWeatherDraft(config.weather),
    features: {
      ...config.features,
      deadLinkHideAfter: config.features?.deadLinkHideAfter ?? 0,
    },
    viewMode: config.viewMode,
    showPinnedWebsites: config.showPinnedWebsites,
    showCommonCategory: config.showCommonCategory,
    showGithubLink: config.showGithubLink,
    githubUrl: config.githubUrl,
  };
}

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen, onClose, supportsUpload = true, initialView = 'main',
}) => {
  const config = useConfigContext();
  const { links, refreshCatalog, replaceAll, applyLinkUpdates } = useLinksContext();
  const { categories } = useCategoriesContext();
  const { user } = useAuthContext();
  const confirm = useConfirm();
  const accountSectionRef = useRef<HTMLElement>(null);
  const accountSecuritySectionRef = useRef<HTMLDivElement>(null);
  const accountManagerSectionRef = useRef<HTMLDivElement>(null);
  const backupSectionRef = useRef<HTMLDivElement>(null);
  const [scrollTarget, setScrollTarget] = useState<
    'account' | 'account-security' | 'account-manager' | 'backup' | null
  >(null);

  const [draft, setDraft] = useState<Draft>(() => createDraftFromConfig(config));
  const [saving, setSaving] = useState(false);
  const [testingAI, setTestingAI] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [caching, setCaching] = useState(false);
  const [cacheProgress, setCacheProgress] = useState('');
  const [testingIconSources, setTestingIconSources] = useState(false);
  const [iconTestResults, setIconTestResults] = useState<IconSourceTestResult[]>([]);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthProgress, setHealthProgress] = useState('');
  const [mastodonInput, setMastodonInput] = useState('');
  const [aiModels, setAiModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [storageStats, setStorageStats] = useState<IconStorageStats | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const cacheAbortRef = useRef<AbortController | null>(null);
  const healthAbortRef = useRef<AbortController | null>(null);
  const cleanupAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen || !scrollTarget) return;
    const frame = requestAnimationFrame(() => {
      const refs = {
        account: accountSectionRef,
        'account-security': accountSecuritySectionRef,
        'account-manager': accountManagerSectionRef,
        backup: backupSectionRef,
      };
      refs[scrollTarget].current?.scrollIntoView({ block: 'start', behavior: 'auto' });
      setScrollTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, scrollTarget]);

  const refreshStorageStats = async () => {
    if (!supportsUpload) return;
    setLoadingStorage(true);
    try {
      const stats = await fetchIconStorage();
      setStorageStats(stats);
    } catch {
      setStorageStats(null);
    } finally {
      setLoadingStorage(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setDraft(createDraftFromConfig(config));
    setAiTestResult(null);
    setAiModels([]);
    setIconTestResults([]);
    setScrollTarget(
      initialView === 'import' || initialView === 'backup'
        ? 'backup'
        : initialView === 'account-security'
          ? 'account-security'
          : initialView === 'account-manager'
            ? 'account-manager'
            : null,
    );
    void refreshStorageStats();
    const ticker = config.ticker;
    setMastodonInput(
      ticker?.mastodonUsername && ticker?.mastodonInstance
        ? `@${ticker.mastodonUsername}@${ticker.mastodonInstance}`
        : '',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialView]);

  const providerMeta = useMemo(
    () => AI_PROVIDERS.find((item) => item.id === draft.ai.provider) || AI_PROVIDERS[AI_PROVIDERS.length - 1],
    [draft.ai.provider],
  );
  const ProviderLogo = AI_PROVIDER_LOGOS[draft.ai.provider] || AI_PROVIDER_LOGOS.custom;

  const weatherMeta = useMemo(
    () => WEATHER_PROVIDERS.find((item) => item.id === draft.weather.provider) || WEATHER_PROVIDERS[0],
    [draft.weather.provider],
  );

  const getWeatherKey = () => {
    if (draft.weather.provider === 'qweather') return draft.weather.qweatherApiKey || '';
    if (draft.weather.provider === 'openweather') return draft.weather.openweatherApiKey || '';
    if (draft.weather.provider === 'visualcrossing') return draft.weather.visualcrossingApiKey || '';
    if (draft.weather.provider === 'accuweather') return draft.weather.accuweatherApiKey || '';
    return '';
  };

  const setWeatherKey = (key: string) => {
    if (draft.weather.provider === 'qweather') patch('weather', { ...draft.weather, qweatherApiKey: key });
    else if (draft.weather.provider === 'openweather') patch('weather', { ...draft.weather, openweatherApiKey: key });
    else if (draft.weather.provider === 'visualcrossing') patch('weather', { ...draft.weather, visualcrossingApiKey: key });
    else if (draft.weather.provider === 'accuweather') patch('weather', { ...draft.weather, accuweatherApiKey: key });
  };

  const getWeatherLocation = () => {
    if (draft.weather.provider === 'qweather') return draft.weather.qweatherLocation || '';
    if (draft.weather.provider === 'openweather') return draft.weather.openweatherCity || '';
    if (draft.weather.provider === 'visualcrossing') return draft.weather.visualcrossingLocation || '';
    if (draft.weather.provider === 'accuweather') return draft.weather.accuweatherLocationKey || '';
    if (draft.weather.provider === 'open-meteo') return draft.weather.openMeteoCity || '';
    return '';
  };

  const setWeatherLocation = (location: string) => {
    if (draft.weather.provider === 'qweather') patch('weather', { ...draft.weather, qweatherLocation: location });
    else if (draft.weather.provider === 'openweather') patch('weather', { ...draft.weather, openweatherCity: location });
    else if (draft.weather.provider === 'visualcrossing') patch('weather', { ...draft.weather, visualcrossingLocation: location });
    else if (draft.weather.provider === 'accuweather') patch('weather', { ...draft.weather, accuweatherLocationKey: location });
    else if (draft.weather.provider === 'open-meteo') patch('weather', { ...draft.weather, openMeteoCity: location });
  };

  const patch = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateIcon = (updates: Partial<IconConfig>) => {
    patch('icon', { ...draft.icon, ...updates });
  };

  const patchAI = (value: Partial<AIConfig>) => {
    setDraft((prev) => ({ ...prev, ai: { ...prev.ai, ...value } }));
  };

  const handleProviderChange = (providerId: string) => {
    const meta = AI_PROVIDERS.find((item) => item.id === providerId) || providerMeta;
    patchAI({
      provider: providerId as AIConfig['provider'],
      baseUrl: meta.defaultBaseUrl,
      model: '',
      apiKey: '',
      clearApiKey: true,
      hasApiKey: false,
      apiKeySource: 'none',
    });
    setAiModels([]);
    setAiTestResult(null);
  };

  const handleWeatherAudienceChange = (audience: 'visitor' | 'owner') => {
    const providers = WEATHER_PROVIDERS.filter((item) => item.audience === audience);
    const current = providers.find((item) => item.id === draft.weather.provider);
    patch('weather', {
      ...draft.weather,
      audience,
      provider: current ? current.id : providers[0]?.id || 'jinrishici',
    });
  };

  const handleWeatherProviderChange = (provider: WeatherProvider) => {
    patch('weather', { ...draft.weather, provider });
  };

  const addCustomEngine = () => {
    const nextEngine: CustomSearchEngine = {
      id: createCustomEngineId(),
      name: '',
      url: '',
      icon: '',
    };
    patch('search', {
      ...draft.search,
      customEngines: [...(draft.search.customEngines || []), nextEngine],
    });
  };

  const updateCustomEngine = (id: string, updates: Partial<CustomSearchEngine>) => {
    patch('search', {
      ...draft.search,
      customEngines: (draft.search.customEngines || []).map((engine) =>
        engine.id === id ? { ...engine, ...updates } : engine,
      ),
    });
  };

  const removeCustomEngine = (id: string) => {
    patch('search', {
      ...draft.search,
      customEngines: (draft.search.customEngines || []).filter((engine) => engine.id !== id),
      defaultEngine: draft.search.defaultEngine === id ? 'internal' : draft.search.defaultEngine,
      fallbackEngine: draft.search.fallbackEngine === id ? 'google' : draft.search.fallbackEngine,
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ticker = { ...draft.ticker };
      if (ticker.source === 'mastodon' && mastodonInput) {
        const match = mastodonInput.match(/^@?([^@]+)@(.+)$/);
        if (match) {
          ticker.mastodonUsername = match[1];
          ticker.mastodonInstance = match[2];
        }
      }
      const aiPayload: Record<string, unknown> = {
        provider: draft.ai.provider,
        baseUrl: draft.ai.baseUrl,
        model: draft.ai.model,
        prompts: draft.ai.prompts || { describe: '', suggestCategory: '' },
      };
      if (draft.ai.apiKey && draft.ai.apiKey.trim()) {
        aiPayload.apiKey = draft.ai.apiKey.trim();
      }
      if (draft.ai.clearApiKey) {
        aiPayload.clearApiKey = true;
      }
      const customEngines = (draft.search.customEngines || [])
        .map((engine) => ({
          id: String(engine.id || '').trim(),
          name: String(engine.name || '').trim(),
          url: String(engine.url || '').trim(),
          icon: String(engine.icon || '').trim(),
        }))
        .filter((engine) => engine.id && engine.name && engine.url);
      const defaultEngineValid =
        SEARCH_ENGINES.some((engine) => engine.id === draft.search.defaultEngine) ||
        customEngines.some((engine) => engine.id === draft.search.defaultEngine);
      const fallbackEngineValid =
        draft.search.fallbackEngine !== 'internal' &&
        (SEARCH_ENGINES.some((engine) => engine.id === draft.search.fallbackEngine && engine.id !== 'internal') ||
          customEngines.some((engine) => engine.id === draft.search.fallbackEngine));
      const searchPayload: SearchConfig = {
        ...draft.search,
        defaultEngine: defaultEngineValid ? draft.search.defaultEngine : 'internal',
        fallbackEngine: fallbackEngineValid ? draft.search.fallbackEngine : 'google',
        customEngines,
        customEngineUrl: customEngines[0]?.url || '',
        customEngineIcon: customEngines[0]?.icon || '',
      };
      const payload = {
        site: draft.site,
        ai: aiPayload,
        website: draft.website,
        webdav: {
          enabled: config.webdav.enabled,
          url: config.webdav.url,
          username: config.webdav.username,
        },
        search: searchPayload,
        icon: draft.icon,
        ticker,
        weather: draft.weather,
        features: draft.features,
        ui: {
          defaultViewMode: draft.viewMode,
          showPinnedWebsites: draft.showPinnedWebsites,
          showCommonCategory: draft.showCommonCategory,
          showGithubLink: draft.showGithubLink,
          githubUrl: draft.githubUrl,
        },
      };
      await config.saveAll(payload);
      const nextHasApiKey = draft.ai.clearApiKey
        ? false
        : draft.ai.apiKey && draft.ai.apiKey.trim()
          ? true
          : Boolean(draft.ai.hasApiKey);
      config.setSite(draft.site);
      config.setAI({
        ...draft.ai,
        hasApiKey: nextHasApiKey,
        apiKeySource: nextHasApiKey
          ? draft.ai.apiKey && draft.ai.apiKey.trim()
            ? 'settings'
            : draft.ai.apiKeySource || 'settings'
          : 'none',
        apiKey: undefined,
        clearApiKey: false,
      });
      config.setWebsite(draft.website);
      config.setSearch(searchPayload);
      config.setIcon(draft.icon);
      config.setMastodon(ticker);
      config.setWeather(draft.weather);
      config.setFeatures(draft.features);
      config.setViewMode(draft.viewMode);
      config.setShowPinned(draft.showPinnedWebsites);
      config.setShowCommonCategory(draft.showCommonCategory);
      config.setShowGithubLink(draft.showGithubLink);
      config.setGithubUrl(draft.githubUrl);
      toast.success('设置已保存');
      onClose();
    } catch (error: any) {
      toast.error(`保存失败: ${error?.message || '未知错误'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestAI = async () => {
    if (testingAI) return;
    if (!draft.ai.model) {
      toast.warning('请先获取并选择模型');
      return;
    }
    if (draft.ai.clearApiKey && !draft.ai.apiKey) {
      toast.warning('请先填写 API Key');
      return;
    }
    setTestingAI(true);
    setAiTestResult(null);
    const result = await testAIConnection({
      provider: draft.ai.provider,
      baseUrl: draft.ai.baseUrl,
      model: draft.ai.model,
      apiKey: draft.ai.apiKey || undefined,
    });
    setAiTestResult({
      ok: Boolean(result.ok),
      message: result.ok
        ? `连接成功 · ${result.provider || ''} ${result.model || ''} · ${result.latencyMs ?? 0}ms`
        : result.message || '连接失败',
    });
    setTestingAI(false);
  };

  const handleFetchModels = async () => {
    if (loadingModels) return;
    if (draft.ai.clearApiKey && !draft.ai.apiKey) {
      toast.warning('请先填写 API Key');
      return;
    }
    if (!draft.ai.apiKey && !draft.ai.hasApiKey) {
      toast.warning('请先填写 API Key');
      return;
    }
    setLoadingModels(true);
    setAiTestResult(null);
    try {
      const result = await listAIModels({
        provider: draft.ai.provider,
        baseUrl: draft.ai.baseUrl,
        apiKey: draft.ai.apiKey || undefined,
      });
      const models = Array.isArray(result.models) ? result.models : [];
      setAiModels(models);
      if (models.length === 0) {
        toast.info('未获取到模型，请手动输入模型名称');
      } else {
        toast.success(`已获取 ${models.length} 个模型，请从列表中选择`);
      }
    } catch (error: any) {
      toast.error(error?.message || '获取模型列表失败');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleCacheAllIcons = async () => {
    if (caching) return;
    const targets = links
      .filter((link) => {
        if (link.icon?.startsWith('/icons/')) return false;
        if (link.icon?.startsWith('/api/favicon?key=')) return false;
        if (link.edgeoneBlobUrl?.startsWith('/api/favicon?key=')) return false;
        if (
          !link.icon &&
          (link.iconType === 'upload-edgeone' ||
            link.iconType === 'upload-cloudflare' ||
            link.iconType === 'upload')
        ) {
          return false;
        }
        return true;
      })
      .map((link) => link.id);
    if (targets.length === 0) {
      toast.info('没有需要缓存的图标');
      return;
    }
    const controller = new AbortController();
    cacheAbortRef.current = controller;
    setCaching(true);
    let done = 0;
    let failed = 0;
    let cancelled = false;
    const batchSize = 20;
    try {
      for (let i = 0; i < targets.length; i += batchSize) {
        if (controller.signal.aborted) {
          cancelled = true;
          break;
        }
        const batch = targets.slice(i, i + batchSize);
        setCacheProgress(`${Math.min(i + batchSize, targets.length)}/${targets.length}`);
        try {
          const result = await cacheIcons(batch, {
            signal: controller.signal,
            ...(draft.icon?.overrideLinkSource ? { source: draft.icon.source } : {}),
          });
          const updatedLinks: LinkItem[] = [];
          for (const item of result.results || []) {
            if (item.error) failed += 1;
            else if (item.link) updatedLinks.push(item.link);
          }
          applyLinkUpdates(updatedLinks);
        } catch (error: any) {
          if (controller.signal.aborted || error?.name === 'AbortError') {
            cancelled = true;
            break;
          }
          failed += batch.length;
        }
        done += batch.length;
      }
      await refreshCatalog();
      await refreshStorageStats();
      if (cancelled) {
        toast.info(`已取消图标缓存：已处理 ${done} 条`);
      } else {
        toast.success(`图标缓存完成：处理 ${done} 条，失败 ${failed} 条`);
      }
    } catch (error: any) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        toast.info(`已取消图标缓存：已处理 ${done} 条`);
      } else {
        toast.error(`图标缓存失败: ${error?.message || '未知错误'}`);
      }
    } finally {
      cacheAbortRef.current = null;
      setCacheProgress('');
      setCaching(false);
    }
  };

  const handleCancelCache = () => {
    cacheAbortRef.current?.abort();
  };

  const handleTestIconSources = async () => {
    if (testingIconSources) return;
    setTestingIconSources(true);
    setIconTestResults([]);
    try {
      const result = await testIconSources();
      const results = result.results || [];
      setIconTestResults(results);
      const okCount = results.filter((item) => item.ok).length;
      toast.success(`连通性检测完成：${okCount}/${results.length} 个来源可用`);
    } catch (error: any) {
      toast.error(error?.message || '图标来源连通性检测失败');
    } finally {
      setTestingIconSources(false);
    }
  };

  const handleCheckAllHealth = async () => {
    if (checkingHealth) return;
    const ids = links.map((link) => link.id);
    if (ids.length === 0) return;
    const controller = new AbortController();
    healthAbortRef.current = controller;
    setCheckingHealth(true);
    const batchSize = 20;
    let cancelled = false;
    try {
      if (
        draft.features?.deadLinkCheckEnabled &&
        (!config.features?.deadLinkCheckEnabled ||
          draft.features?.deadLinkHideAfter !== config.features?.deadLinkHideAfter)
      ) {
        await config.saveAll({ features: draft.features });
      }
      for (let i = 0; i < ids.length; i += batchSize) {
        if (controller.signal.aborted) {
          cancelled = true;
          break;
        }
        const batch = ids.slice(i, i + batchSize);
        setHealthProgress(`${Math.min(i + batchSize, ids.length)}/${ids.length}`);
        await checkLinksHealth(batch, controller.signal);
      }
      await refreshCatalog();
      if (cancelled) {
        toast.info('已取消死链检测');
      } else {
        toast.success('死链检测完成');
      }
    } catch (error: any) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        toast.info('已取消死链检测');
      } else {
        toast.error(`死链检测失败: ${error?.message || '未知错误'}`);
      }
    } finally {
      healthAbortRef.current = null;
      setHealthProgress('');
      setCheckingHealth(false);
    }
  };

  const handleCancelHealth = () => {
    healthAbortRef.current?.abort();
  };

  const handleCleanupStorage = async () => {
    if (cleaningStorage) return;
    const ok = await confirm({
      title: '清理全局存储',
      description: '将清理未引用的 Blob 图标与失效缓存、PostgreSQL 过期会话/挑战/登录记录、旧 KV（如已配置）以及浏览器本地目录缓存。确定继续吗？',
      confirmText: '清理',
      danger: true,
    });
    if (!ok) return;
    const controller = new AbortController();
    cleanupAbortRef.current = controller;
    setCleaningStorage(true);
    try {
      const result = await cleanupStorage(controller.signal);
      clearLocalCatalogCache();
      await refreshCatalog();
      const postgres = result.postgres || { sessions: 0, challenges: 0, attempts: 0 };
      const kv = result.kv || { configured: false, cleared: 0 };
      const failedBlobs = result.failedBlobs?.length || 0;
      const parts = [
        `Blob 删除 ${result.deletedBlobs} 个文件，释放 ${formatBytes(result.freedBytes)}`,
        ...(failedBlobs > 0 ? [`${failedBlobs} 个文件删除失败`] : []),
        `PostgreSQL 清理 ${postgres.sessions} 个会话、${postgres.challenges} 个挑战、${postgres.attempts} 条登录记录`,
        kv.configured ? `KV 清理 ${kv.cleared} 个键` : 'KV 未配置',
        '本地缓存已清理',
        ...(result.errors?.length ? [`错误：${result.errors.join('；')}`] : []),
      ];
      if (result.errors?.length) {
        toast.warning(`清理完成（部分失败）：${parts.join('；')}`);
      } else {
        toast.success(`清理完成：${parts.join('；')}`);
      }
      await refreshStorageStats();
    } catch (error: any) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        toast.info('已取消全局存储清理');
        await refreshStorageStats();
      } else {
        toast.error(`清理失败: ${error?.message || '未知错误'}`);
      }
    } finally {
      cleanupAbortRef.current = null;
      setCleaningStorage(false);
    }
  };

  const handleCancelCleanup = () => {
    cleanupAbortRef.current?.abort();
  };

  if (!isOpen) return null;

  const inputClass =
    'w-full h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none';
  const selectAutoClass =
    'w-auto min-w-[7.5rem] h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none';
  const labelClass = 'block text-xs font-medium text-slate-500 mb-1';
  const sectionClass = 'pt-6 border-t border-slate-200 dark:border-slate-700';
  const sectionTitleClass = 'font-bold dark:text-white mb-3 text-sm flex items-center gap-2';
  const subSectionClass = 'rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50/50 dark:bg-slate-700/20 p-4';
  const subSectionTitleClass = 'font-semibold text-slate-700 dark:text-slate-200 mb-3 text-sm flex items-center gap-2';
  const searchEngineOptions = [
    ...SEARCH_ENGINES.map((engine) => ({
      id: engine.id,
      label: engine.name,
      logo: <SearchEngineLogo engine={engine.id} className="w-4 h-4 shrink-0" />,
    })),
    ...(draft.search.customEngines || []).map((engine) => ({
      id: engine.id,
      label: engine.name || '未命名自定义引擎',
      logo: <SearchEngineLogo engine={engine.id} customIcon={engine.icon} className="w-4 h-4 shrink-0" />,
    })),
  ];
  const externalSearchEngineOptions = searchEngineOptions.filter((option) => option.id !== 'internal');
  const fallbackEngineValue =
    draft.search.fallbackEngine &&
    draft.search.fallbackEngine !== 'internal' &&
    externalSearchEngineOptions.some((option) => option.id === draft.search.fallbackEngine)
      ? draft.search.fallbackEngine
      : 'google';
  const aiProviderOptions = AI_PROVIDERS.map((provider) => {
    const Logo = AI_PROVIDER_LOGOS[provider.id] || AI_PROVIDER_LOGOS.custom;
    return {
      id: provider.id,
      label: provider.label,
      logo: <Logo className="w-4 h-4 shrink-0" />,
    };
  });
  const aiModelOptions = (() => {
    const models = [...aiModels];
    if (draft.ai.model && !models.includes(draft.ai.model)) models.unshift(draft.ai.model);
    return models.map((model) => ({
      id: model,
      label: model,
      logo: <ProviderLogo className="w-4 h-4 shrink-0" />,
    }));
  })();
  const iconSourceOptions = ICON_SOURCE_OPTIONS.map((option) => ({
    id: option.id,
    label: option.label,
    logo:
      option.id === 'upload-edgeone' ? (
        <Cloud size={16} className="shrink-0 text-slate-400" />
      ) : option.id === 'customurl' || option.id === 'customapi' ? (
        <Link2 size={16} className="shrink-0 text-slate-400" />
      ) : (
        <Globe size={16} className="shrink-0 text-slate-400" />
      ),
  }));
  const iconSourceMeta =
    ICON_SOURCE_OPTIONS.find((option) => option.id === draft.icon?.source) ||
    ICON_SOURCE_OPTIONS.find((option) => option.id === 'google') ||
    ICON_SOURCE_OPTIONS[0];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[90vh]">
        <div className="flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Settings size={20} /> 设置面板
          </h2>
          <button onClick={onClose} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors">
            <X className="w-5 h-5 dark:text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          <section>
            <h4 className={sectionTitleClass}><Settings size={16} /> 网站名称与图标</h4>
            <div className="space-y-3">
              <div>
                <label className={labelClass}>网站标题</label>
                <input
                  type="text"
                  value={draft.site.siteTitle}
                  onChange={(e) => patch('site', { ...draft.site, siteTitle: e.target.value })}
                  placeholder="蜗牛个人导航"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
                <div className="min-w-0">
                  <label className={labelClass}>网页导航名称</label>
                  <input
                    type="text"
                    value={draft.site.navigationName}
                    onChange={(e) => patch('site', { ...draft.site, navigationName: e.target.value })}
                    placeholder="蜗牛导航"
                    className={inputClass}
                  />
                </div>
                <NavigationThemePicker
                  label="网页导航名称风格"
                  value={draft.site.navigationNameTheme}
                  color={draft.site.navigationNameColor}
                  onChange={(theme) => patch('site', { ...draft.site, navigationNameTheme: theme })}
                  onColorChange={(color) => patch('site', { ...draft.site, navigationNameColor: color })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
                <div className="min-w-0">
                  <label className={labelClass}>侧边栏导航名称</label>
                  <input
                    type="text"
                    value={draft.site.sidebarName}
                    onChange={(e) => patch('site', { ...draft.site, sidebarName: e.target.value })}
                    placeholder="留空则与网页导航名称相同"
                    className={inputClass}
                  />
                </div>
                <NavigationThemePicker
                  label="侧边栏导航名称风格"
                  value={draft.site.sidebarNameTheme}
                  color={draft.site.sidebarNameColor}
                  onChange={(theme) => patch('site', { ...draft.site, sidebarNameTheme: theme })}
                  onColorChange={(color) => patch('site', { ...draft.site, sidebarNameColor: color })}
                />
              </div>
              <div>
                <label className={labelClass}>网站图标 URL</label>
                <input
                  type="text"
                  value={draft.site.faviconUrl}
                  onChange={(e) => patch('site', { ...draft.site, faviconUrl: e.target.value })}
                  placeholder="/favicon.ico"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><Search size={16} /> 搜索设置</h4>
            <div className="space-y-4">
              <div>
                <label className={labelClass}>默认搜索引擎</label>
                <LogoSelect
                  value={draft.search.defaultEngine || 'internal'}
                  options={searchEngineOptions}
                  onChange={(id) => patch('search', { ...draft.search, defaultEngine: id })}
                  ariaLabel="默认搜索引擎"
                />
                <p className="text-xs text-slate-400 mt-1">默认使用站内搜索，也可以选择站外搜索引擎或下方添加的自定义引擎。</p>
              </div>
              {(draft.search.defaultEngine || 'internal') === 'internal' ? (
                <div>
                  <label className={labelClass}>切换用站外搜索</label>
                  <LogoSelect
                    value={fallbackEngineValue}
                    options={externalSearchEngineOptions}
                    onChange={(id) => patch('search', { ...draft.search, fallbackEngine: id })}
                    ariaLabel="切换用站外搜索"
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    默认使用站内搜索时，前台点击搜索图标会切换到该站外搜索引擎。
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  默认使用站外搜索时，站内搜索作为唯一备选，无需额外设置。
                </p>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className={labelClass}>自定义搜索引擎</label>
                  <button
                    type="button"
                    onClick={addCustomEngine}
                    className="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Plus size={14} /> 添加自定义引擎
                  </button>
                </div>
                {(draft.search.customEngines || []).length === 0 && (
                  <p className="text-xs text-slate-400">
                    还没有自定义引擎，点击“添加自定义引擎”可以持续添加多个搜索。
                  </p>
                )}
                {(draft.search.customEngines || []).map((engine, index) => (
                  <div
                    key={engine.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50/60 dark:bg-slate-700/30 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <SearchEngineLogo engine={engine.id} customIcon={engine.icon} className="w-4 h-4 shrink-0" />
                        自定义引擎 {index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeCustomEngine(engine.id)}
                        className="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
                        title="删除自定义引擎"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={engine.name}
                      onChange={(e) => updateCustomEngine(engine.id, { name: e.target.value })}
                      placeholder="名称，例如：知乎"
                      className={inputClass}
                    />
                    <input
                      type="text"
                      value={engine.url}
                      onChange={(e) => updateCustomEngine(engine.id, { url: e.target.value })}
                      placeholder="https://example.com/search?q="
                      className={inputClass}
                    />
                    <textarea
                      value={engine.icon || ''}
                      onChange={(e) => updateCustomEngine(engine.id, { icon: e.target.value })}
                      placeholder="Logo URL 或 <svg>...</svg>（可选）"
                      className="w-full h-20 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none text-xs"
                    />
                    <p className="text-xs text-slate-400">
                      搜索 URL 可使用 %s 作为关键词占位符；未包含时自动在末尾追加关键词。
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><LayoutGrid size={16} /> 默认视图、置顶与分类交互</h4>
            <div className="flex gap-3 mb-4">
              {(['compact', 'detailed', 'app'] as ViewMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => patch('viewMode', mode)}
                  className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    draft.viewMode === mode
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border-2 border-blue-500'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-2 border-transparent'
                  }`}
                >
                  {mode === 'compact' ? '简约' : mode === 'detailed' ? '详细' : '应用'}
                </button>
              ))}
            </div>
            <div className="space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showPinnedWebsites}
                  onChange={(e) => patch('showPinnedWebsites', e.target.checked)}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">显示置顶网站区域</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showCommonCategory}
                  onChange={(e) => patch('showCommonCategory', e.target.checked)}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">显示常用推荐分类</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.features?.customContextMenuEnabled !== false}
                  onChange={(e) =>
                    patch('features', {
                      ...draft.features,
                      customContextMenuEnabled: e.target.checked,
                    })
                  }
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">显示自定义右键菜单（登录用户）</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showGithubLink}
                  onChange={(e) => patch('showGithubLink', e.target.checked)}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">显示右上角 GitHub 链接</span>
              </label>
              {draft.showGithubLink && (
                <div>
                  <label className={labelClass}>GitHub 链接 URL</label>
                  <input
                    type="text"
                    value={draft.githubUrl}
                    onChange={(e) => patch('githubUrl', e.target.value)}
                    placeholder="https://github.com/eallion/favorite"
                    className={inputClass}
                  />
                </div>
              )}
            </div>
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 space-y-4">
              <div>
                <label className={labelClass}>多级分类默认展开</label>
                <select
                  value={draft.features?.categoryDefaultExpandDepth ?? 0}
                  onChange={(e) =>
                    patch('features', {
                      ...draft.features,
                      categoryDefaultExpandDepth: Number(e.target.value),
                    })
                  }
                  className={inputClass}
                >
                  <option value={0}>不展开</option>
                  <option value={1}>展开二级</option>
                  <option value={2}>展开三级</option>
                  <option value={3}>展开四级</option>
                  <option value={4}>展开五级</option>
                  <option value={-1}>展开全部</option>
                </select>
                <p className="text-xs text-slate-400 mt-1">控制侧边栏多级分类的默认展开深度，也可在分类管理中调整。</p>
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><Link2 size={16} /> 图标来源与缓存</h4>
            <div className="space-y-3">
              <div>
                <label className={labelClass}>图标来源</label>
                <LogoSelect
                  value={draft.icon?.source || 'google'}
                  options={iconSourceOptions}
                  onChange={(id) => updateIcon({ source: id as IconSourceType })}
                  ariaLabel="图标来源"
                />
                <p className="text-xs text-slate-400 mt-1">{iconSourceMeta.description}</p>
              </div>
              <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50/60 dark:bg-slate-700/30 p-3">
                <input
                  type="checkbox"
                  checked={Boolean(draft.icon?.overrideLinkSource)}
                  onChange={(e) => updateIcon({ overrideLinkSource: e.target.checked })}
                  className="w-5 h-5 mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-sm text-slate-700 dark:text-slate-300 block font-medium">
                    使用全局图标来源覆盖链接卡片设置
                  </span>
                  <span className="text-xs text-slate-400 block mt-0.5">
                    默认关闭：缓存图标时优先使用每个链接卡片自身的图标来源与自定义图标；勾选后统一使用上方全局来源。
                  </span>
                </div>
              </label>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleTestIconSources}
                  disabled={testingIconSources}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-sm rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors disabled:opacity-50"
                >
                  {testingIconSources ? (
                    <Loader2 className="animate-spin w-4 h-4" />
                  ) : (
                    <Activity size={16} />
                  )}
                  {testingIconSources ? '正在检测图标来源...' : '检测图标来源连通性'}
                </button>
                {iconTestResults.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {iconTestResults.map((item) => {
                      const meta = ICON_SOURCE_OPTIONS.find((option) => option.id === item.source);
                      return (
                        <div
                          key={item.source}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white/70 dark:bg-slate-700/30 px-2.5 py-1.5 text-xs"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                item.ok ? 'bg-green-500' : 'bg-red-500'
                              }`}
                            />
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {meta?.label || item.source}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 ${
                              item.ok ? 'text-green-600 dark:text-green-400' : 'text-red-500'
                            }`}
                            title={item.message}
                          >
                            {item.ok ? `${item.latencyMs}ms` : item.message}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {(draft.icon?.source || 'google') === 'customurl' && (
                <div>
                  <label className={labelClass}>自定义图标 URL 模板</label>
                  <input
                    type="text"
                    value={draft.icon?.customurl?.url || ''}
                    onChange={(e) =>
                      updateIcon({
                        customurl: {
                          ...(draft.icon?.customurl || { enabled: true, url: '' }),
                          enabled: true,
                          url: e.target.value,
                        },
                      })
                    }
                    placeholder="https://example.com/favicon/{domain}.png"
                    className={inputClass}
                  />
                  <p className="text-xs text-slate-400 mt-1">支持 {'{domain}'} 与 {'{url}'} 占位符。</p>
                </div>
              )}
              {(draft.icon?.source || 'google') === 'customapi' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_8rem] gap-3 items-end">
                    <div className="min-w-0">
                      <label className={labelClass}>自定义 API 地址</label>
                      <input
                        type="text"
                        value={draft.icon?.customapi?.url || ''}
                        onChange={(e) =>
                          updateIcon({
                            customapi: {
                              ...(draft.icon?.customapi || { enabled: true, url: '', headers: {}, param: 'DOMAIN' }),
                              enabled: true,
                              url: e.target.value,
                            },
                          })
                        }
                        placeholder="https://api.example.com/icon"
                        className={inputClass}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className={labelClass}>参数类型</label>
                      <select
                        value={draft.icon?.customapi?.param || 'DOMAIN'}
                        onChange={(e) =>
                          updateIcon({
                            customapi: {
                              ...(draft.icon?.customapi || { enabled: true, url: '', headers: {}, param: 'DOMAIN' }),
                              enabled: true,
                              param: e.target.value as 'URL' | 'DOMAIN',
                            },
                          })
                        }
                        className={inputClass}
                      >
                        <option value="DOMAIN">DOMAIN</option>
                        <option value="URL">URL</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">DOMAIN 传入域名；URL 传入完整页面地址。</p>
                </div>
              )}
              {(draft.icon?.source || 'google') === 'upload-edgeone' && supportsUpload && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={caching ? handleCancelCache : handleCacheAllIcons}
                    className={`w-full flex items-center justify-center gap-2 px-3 py-2.5 text-sm text-white disabled:opacity-50 rounded-lg transition-colors ${
                      caching ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {caching ? <Loader2 className="animate-spin w-4 h-4" /> : <Link2 size={16} />}
                    {caching ? `取消缓存 ${cacheProgress}` : '缓存外部图标到 EdgeOne Blob'}
                  </button>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    手动抓取外部图标并写入 EdgeOne Blob，链接改用 Blob 地址；默认优先使用链接卡片当前图标设置。
                  </p>
                </div>
              )}
              <p className="text-xs text-slate-400">图标缓存仅在点击按钮时手动执行，不会自动运行。</p>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><HardDrive size={16} /> 存储清理与死链检测</h4>
            <div className="space-y-4">
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  同时清理未引用的 Blob 图标与失效缓存、PostgreSQL 过期会话/挑战/登录记录、旧 KV（如已配置）以及浏览器本地目录缓存。
                </p>
                {supportsUpload && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/40 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                        <HardDrive size={14} /> EdgeOne 存储用量
                      </span>
                      <button
                        type="button"
                        onClick={refreshStorageStats}
                        disabled={loadingStorage}
                        className="p-1 text-slate-400 hover:text-blue-500 rounded transition-colors disabled:opacity-50"
                        title="刷新存储用量"
                      >
                        <RefreshCw size={13} className={loadingStorage ? 'animate-spin' : ''} />
                      </button>
                    </div>
                    {storageStats ? (
                      <>
                        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                          <span>已用</span>
                          <span>{formatBytes(storageStats.usedBytes)} / {formatBytes(storageStats.limitBytes)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-600 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-blue-500 transition-all"
                            style={{
                              width: `${Math.min(100, storageStats.limitBytes > 0 ? (storageStats.usedBytes / storageStats.limitBytes) * 100 : 0)}%`,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>剩余 {formatBytes(storageStats.remainingBytes)}</span>
                          <span>{storageStats.blobCount} 个文件 · 未引用 {storageStats.orphanCount}</span>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-slate-400">
                        {loadingStorage ? '正在读取存储用量...' : '点击刷新读取存储用量'}
                      </p>
                    )}
                  </div>
                )}
                {supportsUpload ? (
                  <>
                    <button
                      type="button"
                      onClick={cleaningStorage ? handleCancelCleanup : handleCleanupStorage}
                      disabled={!cleaningStorage && user?.role !== 'admin'}
                      className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm disabled:opacity-50 rounded-lg transition-colors ${
                        cleaningStorage
                          ? 'bg-amber-500 text-white hover:bg-amber-600'
                          : 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/30'
                      }`}
                    >
                      {cleaningStorage ? <Loader2 className="animate-spin w-4 h-4" /> : <Trash2 size={16} />}
                      {cleaningStorage ? '取消清理' : '一键清理全局存储'}
                    </button>
                    {user?.role !== 'admin' && (
                      <p className="text-xs text-amber-500 text-center">仅管理员可执行全局清理</p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-400">登录管理员账号后可执行全局清理。</p>
                )}
              </div>
              <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.features?.deadLinkCheckEnabled)}
                    disabled={checkingHealth}
                    onChange={(e) => patch('features', { ...draft.features, deadLinkCheckEnabled: e.target.checked })}
                    className="w-5 h-5 mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
                  />
                  <div>
                    <span className="text-sm text-slate-700 dark:text-slate-300 block font-medium">启用死链检测</span>
                    <span className="text-xs text-slate-400 block mt-0.5">开启后链接卡片显示健康状态，右键菜单提供单条检测。</span>
                  </div>
                </label>
                {draft.features?.deadLinkCheckEnabled && (
                  <div>
                    <label className={labelClass}>连续死链多少次后自动隐藏</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={draft.features?.deadLinkHideAfter ?? 0}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        patch('features', {
                          ...draft.features,
                          deadLinkHideAfter: Number.isFinite(value)
                            ? Math.max(0, Math.min(100, Math.trunc(value)))
                            : 0,
                        });
                      }}
                      className={inputClass}
                    />
                    <p className="text-xs text-slate-400 mt-1">
                      连续检测为已失效（404/410）达到此次数后自动隐藏链接；0 表示不自动隐藏。隐藏后可在右键菜单中取消隐藏。
                    </p>
                  </div>
                )}
                {draft.features?.deadLinkCheckEnabled && (
                  <button
                    type="button"
                    onClick={checkingHealth ? handleCancelHealth : handleCheckAllHealth}
                    className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm rounded-lg transition-colors ${
                      checkingHealth
                        ? 'bg-amber-500 text-white hover:bg-amber-600'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600'
                    }`}
                  >
                    {checkingHealth ? <Loader2 className="animate-spin w-4 h-4" /> : <Activity size={16} />}
                    {checkingHealth ? `取消检测 ${healthProgress}` : '检测全部链接'}
                  </button>
                )}
                <p className="text-xs text-slate-400">不可达或被拦截不等于链接失效，请结合状态码判断。</p>
                <p className="text-xs text-slate-400">支持 EdgeOne Makers 定时任务：每日自动检测（/api/cron/dead-link-check，需开启死链检测）。</p>
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><MessageCircle size={16} /> 滚动 Ticker</h4>
            <div className="space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.ticker.enabled}
                  onChange={(e) => patch('ticker', { ...draft.ticker, enabled: e.target.checked })}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">启用滚动 Ticker</span>
              </label>
              {draft.ticker.enabled && (
                <div className="space-y-4">
                  {draft.ticker.source === 'custom' ? (
                    <>
                      <div>
                        <label className={labelClass}>数据来源</label>
                        <select
                          value={draft.ticker.source}
                          onChange={(e) => patch('ticker', { ...draft.ticker, source: e.target.value as TickerSource })}
                          className={inputClass}
                        >
                          <option value="mastodon">Mastodon</option>
                          <option value="memos">Memos</option>
                          <option value="custom">自定义</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className={labelClass}>自定义内容</label>
                        {(draft.ticker.customItems || []).map((item, index) => (
                          <div key={index} className="flex gap-2">
                            <input
                              type="text"
                              value={item}
                              onChange={(e) => {
                                const next = [...(draft.ticker.customItems || [])];
                                next[index] = e.target.value;
                                patch('ticker', { ...draft.ticker, customItems: next });
                              }}
                              className="flex-1 p-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                            />
                            <button
                              onClick={async () => {
                                const ok = await confirm({
                                  title: '删除 Ticker 条目',
                                  description: '确定删除该自定义条目吗？',
                                  confirmText: '删除',
                                  danger: true,
                                });
                                if (!ok) return;
                                patch('ticker', {
                                  ...draft.ticker,
                                  customItems: (draft.ticker.customItems || []).filter((_, i) => i !== index),
                                });
                              }}
                              className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                        <button
                          onClick={() =>
                            patch('ticker', { ...draft.ticker, customItems: [...(draft.ticker.customItems || []), ''] })
                          }
                          className="flex items-center gap-1 px-3 py-2 text-sm text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                        >
                          <Plus size={14} /> 添加项目
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-[max-content_minmax(0,1fr)_4.5rem] gap-3 items-end">
                        <div>
                          <label className={labelClass}>数据来源</label>
                          <select
                            value={draft.ticker.source}
                            onChange={(e) => patch('ticker', { ...draft.ticker, source: e.target.value as TickerSource })}
                            className={selectAutoClass}
                          >
                            <option value="mastodon">Mastodon</option>
                            <option value="memos">Memos</option>
                            <option value="custom">自定义</option>
                          </select>
                        </div>
                        {draft.ticker.source === 'mastodon' ? (
                          <div>
                            <label className={labelClass}>用户地址</label>
                            <input
                              type="text"
                              value={mastodonInput}
                              onChange={(e) => setMastodonInput(e.target.value)}
                              placeholder="@user@instance"
                              className={inputClass}
                            />
                          </div>
                        ) : (
                          <div>
                            <label className={labelClass}>Memos 地址</label>
                            <input
                              type="text"
                              value={draft.ticker.memosHost || ''}
                              onChange={(e) => patch('ticker', { ...draft.ticker, memosHost: e.target.value })}
                              placeholder="https://memos.example.com"
                              className={inputClass}
                            />
                          </div>
                        )}
                        <div>
                          <label className={labelClass}>显示条数</label>
                          <input
                            type="number"
                            value={
                              draft.ticker.source === 'mastodon'
                                ? draft.ticker.mastodonLimit || 10
                                : draft.ticker.memosLimit || 10
                            }
                            onChange={(e) => {
                              const value = Number(e.target.value) || 10;
                              patch('ticker', {
                                ...draft.ticker,
                                ...(draft.ticker.source === 'mastodon'
                                  ? { mastodonLimit: value }
                                  : { memosLimit: value }),
                              });
                            }}
                            min={1}
                            max={40}
                            className={inputClass}
                          />
                        </div>
                      </div>
                      {draft.ticker.source === 'memos' && (
                        <div>
                          <label className={labelClass}>API Token（浏览器直连配置，公开可见）</label>
                          <input
                            type="password"
                            value={draft.ticker.memosToken || ''}
                            onChange={(e) => patch('ticker', { ...draft.ticker, memosToken: e.target.value })}
                            className={inputClass}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><Cloud size={16} /> 天气设置</h4>
            <div className="space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.weather.enabled}
                  onChange={(e) => patch('weather', { ...draft.weather, enabled: e.target.checked })}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">启用天气显示</span>
              </label>
              {draft.weather.enabled && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[max-content_minmax(0,1fr)_4.5rem] gap-3 items-end">
                    <div className="min-w-0">
                      <label className={labelClass}>定位方式</label>
                      <select
                        value={draft.weather.audience || 'visitor'}
                        onChange={(e) => handleWeatherAudienceChange(e.target.value as 'visitor' | 'owner')}
                        className={selectAutoClass}
                      >
                        <option value="visitor">访客为主</option>
                        <option value="owner">站长为主</option>
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className={labelClass}>天气 API</label>
                      <select
                        value={draft.weather.provider}
                        onChange={(e) => handleWeatherProviderChange(e.target.value as WeatherProvider)}
                        className={inputClass}
                      >
                        {WEATHER_PROVIDERS.filter(
                          (item) => item.audience === (draft.weather.audience || 'visitor'),
                        ).map((item) => (
                          <option key={item.id} value={item.id}>{item.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className={labelClass}>温度单位</label>
                      <select
                        value={draft.weather.unit || 'celsius'}
                        onChange={(e) => patch('weather', { ...draft.weather, unit: e.target.value as 'celsius' | 'fahrenheit' })}
                        className={inputClass}
                      >
                        <option value="celsius">°C</option>
                        <option value="fahrenheit">°F</option>
                      </select>
                    </div>
                  </div>
                  {weatherMeta.needsKey && (
                    <div>
                      <label className={labelClass}>API Key（浏览器直连配置，公开可见）</label>
                      <input
                        type="password"
                        value={getWeatherKey()}
                        onChange={(e) => setWeatherKey(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  )}
                  {weatherMeta.needsLocation && (
                    <div>
                      <label className={labelClass}>{weatherMeta.locationLabel || '位置'}</label>
                      <input
                        type="text"
                        value={getWeatherLocation()}
                        onChange={(e) => setWeatherLocation(e.target.value)}
                        placeholder={weatherMeta.locationPlaceholder || ''}
                        className={inputClass}
                      />
                    </div>
                  )}
                  <p className="text-xs text-slate-400">
                    访客为主使用访客 IP 定位；站长为主使用这里配置的城市。悬停天气可查看 API 返回的实际城市。
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><BookOpen size={16} /> AI 配置</h4>
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className={labelClass}>AI 提供商</label>
                  {providerMeta?.docUrl && (
                    <a
                      href={providerMeta.docUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-blue-500 hover:underline"
                    >
                      官方文档
                    </a>
                  )}
                </div>
                <LogoSelect
                  value={draft.ai.provider}
                  options={aiProviderOptions}
                  onChange={handleProviderChange}
                  ariaLabel="AI 提供商"
                />
              </div>
              <div>
                <label className={labelClass}>Base URL</label>
                <input
                  type="text"
                  value={draft.ai.baseUrl || ''}
                  onChange={(e) => patchAI({ baseUrl: e.target.value })}
                  placeholder={providerMeta?.defaultBaseUrl || 'https://example.com/v1'}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>API Key</label>
                <input
                  type="password"
                  value={draft.ai.apiKey || ''}
                  onChange={(e) => patchAI({ apiKey: e.target.value, clearApiKey: false })}
                  placeholder={draft.ai.hasApiKey ? '已配置，留空保持不变' : '请输入 API Key'}
                  className={inputClass}
                  autoComplete="off"
                />
                <div className="flex items-center justify-between gap-2 mt-1">
                  <p className="text-xs text-slate-400">
                    {draft.ai.apiKey && draft.ai.apiKey.trim()
                      ? '将保存到服务端设置面板，不会回传浏览器。'
                      : draft.ai.clearApiKey
                        ? '保存后将清除已配置的 API Key。'
                        : draft.ai.hasApiKey
                          ? draft.ai.apiKeySource === 'env'
                            ? '已配置（服务端环境变量 AI_API_KEY）'
                            : '已配置（设置面板）'
                          : '未配置 API Key'}
                  </p>
                  {draft.ai.hasApiKey && !draft.ai.clearApiKey && (
                    <button
                      type="button"
                      onClick={() => patchAI({ apiKey: '', clearApiKey: true, hasApiKey: false, apiKeySource: 'none' })}
                      className="text-xs text-red-500 hover:underline shrink-0"
                    >
                      清除已保存的 Key
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className={labelClass}>模型</label>
                <input
                  list="ai-model-options"
                  type="text"
                  value={draft.ai.model || ''}
                  onChange={(e) => patchAI({ model: e.target.value })}
                  placeholder="填写 API Key 后点击获取模型"
                  className={inputClass}
                />
                <datalist id="ai-model-options">
                  {aiModels.map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
                {aiModels.length > 0 && (
                  <div className="mt-2">
                    <LogoSelect
                      value={draft.ai.model || ''}
                      options={aiModelOptions}
                      onChange={(id) => patchAI({ model: id })}
                      ariaLabel="选择模型"
                      placeholder="从已获取模型中选择"
                    />
                  </div>
                )}
                <p className="text-xs text-slate-400 mt-1">
                  模型不会预置默认值，需填写 API Key 后从服务商获取或手动输入。
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleFetchModels}
                  disabled={loadingModels}
                  className="h-10 text-xs font-medium bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <RefreshCw size={14} className={loadingModels ? 'animate-spin' : ''} />
                  {loadingModels ? '获取中...' : '获取模型列表'}
                </button>
                <button
                  type="button"
                  onClick={handleTestAI}
                  disabled={testingAI}
                  className="h-10 text-xs font-medium bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Activity size={14} />
                  {testingAI ? '测试中...' : '测试连接'}
                </button>
              </div>
              {aiTestResult && (
                <p className={`text-xs ${aiTestResult.ok ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {aiTestResult.message}
                </p>
              )}
              <div>
                <label className={labelClass}>生成描述提示词</label>
                <textarea
                  value={draft.ai.prompts?.describe || ''}
                  onChange={(e) =>
                    patchAI({
                      prompts: { ...(draft.ai.prompts || {}), describe: e.target.value },
                    })
                  }
                  placeholder={DEFAULT_AI_PROMPTS.describe}
                  className="w-full h-24 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none text-xs"
                />
                <p className="text-xs text-slate-400 mt-1">
                  可用变量：{'{title}'}、{'{url}'}；留空使用默认提示词。
                </p>
              </div>
              <div>
                <label className={labelClass}>推荐分类提示词</label>
                <textarea
                  value={draft.ai.prompts?.suggestCategory || ''}
                  onChange={(e) =>
                    patchAI({
                      prompts: { ...(draft.ai.prompts || {}), suggestCategory: e.target.value },
                    })
                  }
                  placeholder={DEFAULT_AI_PROMPTS.suggestCategory}
                  className="w-full h-24 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none text-xs"
                />
                <p className="text-xs text-slate-400 mt-1">
                  可用变量：{'{title}'}、{'{url}'}、{'{categories}'}；留空使用默认提示词。
                </p>
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h4 className={sectionTitleClass}><Shield size={16} /> 页脚与备案</h4>
            <div className="space-y-4">
              <div>
                <label className={labelClass}>ICP 备案号</label>
                <input
                  type="text"
                  value={draft.website.icp || ''}
                  onChange={(e) => patch('website', { ...draft.website, icp: e.target.value })}
                  placeholder="例如：京ICP备12345678号"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>公安联网备案号</label>
                <input
                  type="text"
                  value={draft.website.mps || ''}
                  onChange={(e) => patch('website', { ...draft.website, mps: e.target.value })}
                  placeholder="例如：京公网安备 11010102000001号"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          <section ref={accountSectionRef} className={sectionClass}>
            <h4 className={sectionTitleClass}><UserCog size={16} /> 账号与内容</h4>
            <div className="space-y-4">
              <div className={subSectionClass}>
                <h5 className={subSectionTitleClass}><Clock size={16} /> 登录有效期</h5>
                <div className="flex gap-3">
                  <input
                    type="number"
                    value={draft.website.passwordExpiry?.value || 1}
                    onChange={(e) =>
                      patch('website', {
                        ...draft.website,
                        passwordExpiry: { ...draft.website.passwordExpiry, value: Number(e.target.value) || 1 },
                      })
                    }
                    min={1}
                    className="w-24 h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <select
                    value={draft.website.passwordExpiry?.unit || 'week'}
                    onChange={(e) =>
                      patch('website', {
                        ...draft.website,
                        passwordExpiry: { ...draft.website.passwordExpiry, unit: e.target.value as any },
                      })
                    }
                    className="flex-1 h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="day">天</option>
                    <option value="week">周</option>
                    <option value="month">月</option>
                    <option value="year">年</option>
                  </select>
                </div>
                <p className="text-xs text-slate-400 mt-1">登录会话超过该时长后自动失效，需要重新登录。</p>
              </div>

              {user && (
                <div ref={accountSecuritySectionRef} className={subSectionClass}>
                  <h5 className={subSectionTitleClass}><Shield size={16} /> 账号与安全</h5>
                  <AccountSecurityModal
                    isOpen={true}
                    embedded
                    onClose={() => {}}
                    user={user}
                  />
                </div>
              )}

              {user && (
                <div ref={accountManagerSectionRef} className={subSectionClass}>
                  <h5 className={subSectionTitleClass}><UserCog size={16} /> 账号管理</h5>
                  <AccountManagerModal
                    isOpen={true}
                    embedded
                    onClose={() => {}}
                  />
                </div>
              )}

              <div ref={backupSectionRef} className={subSectionClass}>
                <h5 className={subSectionTitleClass}><CloudCog size={16} /> 备份与恢复</h5>
                <BackupModal
                  isOpen={true}
                  embedded
                  onClose={() => {}}
                  links={links}
                  categories={categories}
                  onRestore={async (newLinks, newCats) => {
                    await replaceAll(newLinks, newCats);
                    toast.success('数据已恢复');
                  }}
                  onImport={async (newLinks, newCats) => {
                    const categoryById = new Map(categories.map((item) => [item.id, item]));
                    for (const cat of newCats) categoryById.set(cat.id, cat);
                    const linkById = new Map(links.map((item) => [item.id, item]));
                    for (const link of newLinks) linkById.set(link.id, link);
                    await replaceAll([...linkById.values()], [...categoryById.values()]);
                    toast.success('导入完成');
                  }}
                  webDavConfig={config.webdav}
                  onSaveWebDavConfig={async (next) => {
                    await config.saveAll({ webdav: { enabled: next.enabled, url: next.url, username: next.username } });
                    toast.success('WebDAV 配置已保存');
                  }}
                  blobBackupConfig={config.blobBackup}
                  onSaveBlobBackupConfig={async (next) => {
                    await config.saveAll({
                      blobBackup: {
                        enabled: next.enabled,
                        storeName: next.storeName,
                        includeIcons: next.includeIcons !== false,
                      },
                    });
                    toast.success('EdgeOne 存储备份配置已保存');
                  }}
                  searchConfig={config.search}
                  onRestoreSearchConfig={async (next) => {
                    config.setSearch(next);
                    await config.saveAll({ search: next });
                  }}
                  aiConfig={config.ai}
                  onRestoreAIConfig={async (next) => {
                    await config.saveAll({ ai: { provider: next.provider, baseUrl: next.baseUrl, model: next.model } });
                  }}
                  onRestoreConfig={async (nextConfig) => {
                    await config.saveAll(nextConfig);
                  }}
                />
              </div>
            </div>
          </section>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex justify-end gap-3 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2 font-medium"
          >
            {saving ? <Loader2 className="animate-spin w-4 h-4" /> : <Save size={16} />}
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
