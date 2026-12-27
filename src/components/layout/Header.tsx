import React from 'react';
import { Search, X, Plus, Moon, Sun, Menu, Settings, CheckSquare, LogOut, GripVertical, Layers, ChevronDown, LogIn, Shield, UserCog, CloudCog, Check, LayoutGrid, MousePointer2, Pin, type LucideIcon } from 'lucide-react';
import { useConfigContext } from '../../contexts/ConfigContext';
import { useAuthContext } from '../../contexts/AuthContext';
import MastodonTicker from '../../../components/MastodonTicker';
import WeatherDisplay from '../../../components/WeatherDisplay';
import { useState, useRef, useEffect } from 'react';
import { SEARCH_ENGINES } from '../../constants';
import { getCustomSearchEngines } from '../../utils/searchEngines';
import { getNavigationNameThemeClass, getNavigationNameThemeStyle } from '../../utils/navigationThemes';
import { SearchEngineLogo } from '../SearchEngineLogo';
import { toast } from '../../../components/Toast';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isInternal: boolean;
  onInternalChange: (val: boolean) => void;
  onSearch: (q: string) => void;
  onAddLink: () => void;
  onOpenSettings: () => void;
  onOpenCatManager: () => void;
  onOpenAccountSecurity: () => void;
  onOpenAccountManager: () => void;
  onOpenBackup: () => void;
  onOpenAuth: () => void;
  onToggleSidebar: () => void;
  isBatchEditMode: boolean;
  onToggleBatchEditMode: () => void;
  isMobileSearchOpen: boolean;
  onToggleMobileSearch: () => void;
  isSearchExpanded: boolean;
  setIsSearchExpanded: (val: boolean) => void;
  isDragSortMode: boolean;
  onToggleDragSortMode: () => void;
  onLogout: () => void;
  visitorEngineId?: string;
  onVisitorEngineChange?: (id: string) => void;
}

function SearchEngineOptions({
  onSelect,
  onClose,
  currentEngine,
  isInternal,
}: {
  onSelect: (id: string) => void;
  onClose: () => void;
  currentEngine: string;
  isInternal: boolean;
}) {
  const { search } = useConfigContext();
  const customEngines = getCustomSearchEngines(search);

  const allEngines = [
    ...SEARCH_ENGINES.filter((e) => e.id !== 'internal').map((e) => ({
      id: e.id,
      name: e.name,
      icon: undefined as string | undefined,
    })),
    ...customEngines.map((engine) => ({ id: engine.id, name: engine.name, icon: engine.icon })),
  ];

  return (
    <div
      className="absolute top-full left-0 mt-1 py-2 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 w-32 z-50 animate-in fade-in slide-in-from-top-2 duration-200"
      onMouseLeave={onClose}
    >
      {allEngines.map((eng) => (
        <button
          key={eng.id}
          onClick={() => {
            onSelect(eng.id);
            onClose();
          }}
          className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors ${
            currentEngine === eng.id ? 'text-blue-600 dark:text-blue-400 font-medium' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <SearchEngineLogo
            engine={eng.id}
            customIcon={eng.icon}
            isInternal={isInternal}
            className="w-3.5 h-3.5"
          />
          <span>{eng.name}</span>
        </button>
      ))}
    </div>
  );
}

function MenuToggleItem({
  icon: Icon,
  label,
  title,
  checked,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  title: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors ${
        checked
          ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
      }`}
      role="menuitemcheckbox"
      aria-checked={checked}
      title={title}
    >
      <Icon size={15} className={checked ? 'text-blue-500' : 'text-slate-400'} />
      <span className="flex-1 text-left">{label}</span>
      {checked && <Check size={13} />}
    </button>
  );
}

export function Header({
  searchQuery,
  onSearchChange,
  isInternal,
  onInternalChange,
  onSearch,
  onAddLink,
  onOpenSettings,
  onOpenCatManager,
  onOpenAccountSecurity,
  onOpenAccountManager,
  onOpenBackup,
  onOpenAuth,
  onToggleSidebar,
  isBatchEditMode,
  onToggleBatchEditMode,
  isMobileSearchOpen,
  onToggleMobileSearch,
  isSearchExpanded,
  setIsSearchExpanded,
  isDragSortMode,
  onToggleDragSortMode,
  onLogout,
  visitorEngineId,
  onVisitorEngineChange,
}: HeaderProps) {
  const {
    site,
    darkMode,
    setDarkMode,
    viewMode,
    setViewMode,
    ticker,
    weather,
    search,
    showPinnedWebsites,
    showCommonCategory,
    showGithubLink,
    githubUrl,
    features,
    setShowPinned,
    setShowCommonCategory,
    setFeatures,
    saveAll,
  } = useConfigContext();
  const { isAuthenticated, user } = useAuthContext();
  const [showDropdown, setShowDropdown] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const dropdownTimer = useRef<NodeJS.Timeout | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const engine = visitorEngineId || search?.defaultEngine || 'internal';
  const customEngines = getCustomSearchEngines(search);
  const currentCustomIcon = customEngines.find((item) => item.id === engine)?.icon;

  const handleMouseEnter = () => {
    if (dropdownTimer.current) clearTimeout(dropdownTimer.current);
    setShowDropdown(true);
  };

  const handleMouseLeave = () => {
    dropdownTimer.current = setTimeout(() => setShowDropdown(false), 300);
  };

  const toggleUiSetting = async (
    key: 'showPinnedWebsites' | 'showCommonCategory',
    setter: (value: boolean) => void,
    current: boolean,
  ) => {
    const next = !current;
    setter(next);
    try {
      await saveAll({
        ui: {
          defaultViewMode: viewMode,
          showPinnedWebsites,
          showCommonCategory,
          showGithubLink,
          githubUrl,
          [key]: next,
        },
      });
    } catch (error: any) {
      setter(current);
      toast.error(error?.message || '设置保存失败');
    }
  };

  const toggleCustomContextMenu = async () => {
    const current = features?.customContextMenuEnabled !== false;
    const nextFeatures = { ...features, customContextMenuEnabled: !current };
    setFeatures(nextFeatures);
    try {
      await saveAll({ features: nextFeatures });
    } catch (error: any) {
      setFeatures(features);
      toast.error(error?.message || '设置保存失败');
    }
  };

  useEffect(() => {
    if (!isAuthenticated) setIsUserMenuOpen(false);
  }, [isAuthenticated]);

  useEffect(() => {
    if (isSearchExpanded) setIsUserMenuOpen(false);
  }, [isSearchExpanded]);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen]);

  const isTickerCollapsed = isSearchExpanded;

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-800/95 md:bg-white/80 md:dark:bg-slate-800/50 md:backdrop-blur-md border-b border-slate-200 dark:border-slate-700 h-16">
      <div className="relative flex items-center justify-between px-4 xl:px-8 h-full">
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onToggleSidebar}
            className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer transition-colors"
          >
            <Menu size={24} />
          </button>
          <h1
            className={`${isMobileSearchOpen ? 'hidden' : 'hidden sm:block'} text-lg font-bold ${getNavigationNameThemeClass(site?.navigationNameTheme)} shrink-0`}
            style={getNavigationNameThemeStyle(site?.navigationNameTheme, site?.navigationNameColor)}
          >
            {site?.navigationName || '蜗牛个人导航'}
          </h1>
        </div>

        {isMobileSearchOpen && (
          <div className="flex-1 flex items-center gap-2 md:hidden ml-2">
            <div className="relative flex-1">
              <div
                className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center h-full"
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
              >
                <button
                  onClick={() => onInternalChange(!isInternal)}
                  className="shrink-0 w-5 h-5 flex items-center justify-center cursor-pointer hover:scale-110 transition-transform"
                  title={isInternal ? '切换到互联网搜索' : '切换到站内搜索'}
                >
                  <SearchEngineLogo
                    engine={engine}
                    customIcon={currentCustomIcon}
                    isInternal={isInternal}
                  />
                </button>
                {showDropdown && onVisitorEngineChange && (
                  <SearchEngineOptions
                    onSelect={onVisitorEngineChange}
                    onClose={() => setShowDropdown(false)}
                    currentEngine={engine}
                    isInternal={isInternal}
                  />
                )}
              </div>
              <input
                id="search-input"
                type="text"
                value={searchQuery}
                autoFocus
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onSearch(searchQuery)}
                placeholder={isInternal ? '搜索站内链接，点击图标（彩色时）搜索互联网' : '搜索互联网，点击图标（灰色时）站内搜索'}
                className="w-full pl-9 pr-4 py-2 h-[36px] rounded-full bg-slate-200 dark:bg-slate-700 border-none text-xs focus:ring-2 focus:ring-blue-500 dark:text-white placeholder-slate-400 outline-none transition-all leading-none"
                style={{ fontSize: '16px' }}
                inputMode="search"
                enterKeyHint="search"
              />
            </div>
            <label className="flex items-center gap-1 cursor-pointer select-none shrink-0">
              <div className="relative">
                <input
                  type="checkbox"
                  checked={isInternal}
                  onChange={(e) => onInternalChange(e.target.checked)}
                  className="peer sr-only"
                />
                <div className="w-7 h-3.5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-500 transition-colors"></div>
                <div className="absolute left-0.5 top-0.5 w-2.5 h-2.5 bg-white rounded-full transition-transform peer-checked:translate-x-3.5"></div>
              </div>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">站内</span>
            </label>
            <button onClick={onToggleMobileSearch} className="p-1 text-slate-500 text-xs whitespace-nowrap cursor-pointer">
              取消
            </button>
          </div>
        )}

        <div className={`${isMobileSearchOpen ? 'hidden md:flex' : 'flex-1'} min-w-0`} />

        <div className="flex items-center gap-1 xl:gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-2 shrink min-w-0 transition-all duration-300 w-[240px] lg:w-[360px] xl:w-[512px]">
            <div className={`transition-all duration-300 min-w-0 overflow-hidden ${isTickerCollapsed ? 'w-9' : 'flex-1'}`}>
              <MastodonTicker config={ticker} isCollapsed={isTickerCollapsed} />
            </div>

            <div className={`transition-all duration-300 min-w-0 ${isSearchExpanded ? 'flex-1' : 'w-9'}`}>
              <HeaderSearch
                searchQuery={searchQuery}
                onSearchChange={onSearchChange}
                isInternal={isInternal}
                onInternalChange={onInternalChange}
                onSearch={onSearch}
                visitorEngineId={visitorEngineId}
                onVisitorEngineChange={onVisitorEngineChange}
                isExpanded={isSearchExpanded}
                setIsExpanded={setIsSearchExpanded}
              />
            </div>
          </div>

          {!isMobileSearchOpen && (
            <button
              onClick={onToggleMobileSearch}
              className="md:hidden p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Search size={18} />
            </button>
          )}

          <div className="shrink-0">
            <WeatherDisplay config={weather} />
          </div>

          <div
            className={`${isMobileSearchOpen ? 'hidden' : 'hidden lg:flex'} items-center bg-slate-200 dark:bg-slate-700 rounded-full h-[36px] shrink-0 border border-slate-300/50 p-0.5`}
            style={darkMode ? { border: 'none' } : {}}
          >
            <button
              onClick={() => setViewMode('compact')}
              className={`px-3 py-2 text-xs font-medium rounded-full transition-all flex items-center justify-center h-full min-w-[40px] leading-none cursor-pointer ${
                viewMode === 'compact'
                  ? 'bg-white dark:bg-slate-600 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/50'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100'
              }`}
              style={darkMode && viewMode === 'compact' ? { border: 'none' } : {}}
              title="简约版视图"
            >
              简约
            </button>
            <button
              onClick={() => setViewMode('detailed')}
              className={`px-3 py-2 text-xs font-medium rounded-full transition-all flex items-center justify-center h-full min-w-[40px] leading-none cursor-pointer ${
                viewMode === 'detailed'
                  ? 'bg-white dark:bg-slate-600 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/50'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100'
              }`}
              style={darkMode && viewMode === 'detailed' ? { border: 'none' } : {}}
              title="详情版视图"
            >
              详情
            </button>
            <button
              onClick={() => setViewMode('app')}
              className={`px-3 py-2 text-xs font-medium rounded-full transition-all flex items-center justify-center h-full min-w-[40px] leading-none cursor-pointer ${
                viewMode === 'app'
                  ? 'bg-white dark:bg-slate-600 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/50'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100'
              }`}
              style={darkMode && viewMode === 'app' ? { border: 'none' } : {}}
              title="应用版视图"
            >
              应用
            </button>
          </div>

          <button
            onClick={() => setDarkMode(!darkMode)}
            className={`${isMobileSearchOpen ? 'hidden' : 'flex'} items-center justify-center p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 h-[36px] min-w-[36px] shrink-0 cursor-pointer`}
          >
            {darkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {showGithubLink !== false && githubUrl && (
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`${isMobileSearchOpen ? 'hidden' : 'flex'} items-center justify-center p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 h-[36px] min-w-[36px] shrink-0 cursor-pointer transition-colors`}
              title="GitHub"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
                <path
                  fill="currentColor"
                  d="M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
                />
              </svg>
            </a>
          )}

          {isAuthenticated ? (
            <div
              ref={userMenuRef}
              className={`${isMobileSearchOpen ? 'hidden' : 'flex'} items-center shrink-0 relative`}
            >
              <button
                onClick={() => setIsUserMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                title="账号菜单"
                aria-haspopup="menu"
                aria-expanded={isUserMenuOpen}
              >
                <span className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-blue-500 to-purple-500 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {user?.avatarUrl ? (
                    <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    (user?.displayName || user?.username || 'U').charAt(0).toUpperCase()
                  )}
                </span>
                <span className="hidden sm:block max-w-[96px] truncate text-xs font-medium">
                  {user?.displayName || user?.username || '账号'}
                </span>
                <ChevronDown
                  size={14}
                  className={`text-slate-400 transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {isUserMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-2 w-60 py-2 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
                  role="menu"
                >
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-700/60 mb-1">
                    <span className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-blue-500 to-purple-500 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {user?.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        (user?.displayName || user?.username || 'U').charAt(0).toUpperCase()
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                        {user?.displayName || user?.username}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        @{user?.username} · {user?.role === 'admin' ? '管理员' : '编辑'}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onOpenAccountManager(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <UserCog size={15} className="text-blue-500" />
                    <span>账号管理</span>
                  </button>

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onOpenAccountSecurity(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <Shield size={15} className="text-slate-400" />
                    <span>账号与安全</span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onAddLink(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <Plus size={15} className="text-blue-500" />
                    <span>添加链接</span>
                  </button>

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onOpenSettings(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <Settings size={15} className="text-slate-400" />
                    <span>系统设置</span>
                  </button>

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onOpenCatManager(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <Layers size={15} className="text-slate-400" />
                    <span>分类管理</span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onToggleDragSortMode(); }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors ${
                      isDragSortMode
                        ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                    role="menuitem"
                  >
                    <GripVertical size={15} />
                    <span className="flex-1 text-left">拖动排序</span>
                    {isDragSortMode && <span className="text-[10px]">已开启</span>}
                  </button>

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onToggleBatchEditMode(); }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors ${
                      isBatchEditMode
                        ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                    role="menuitem"
                  >
                    <CheckSquare size={15} />
                    <span className="flex-1 text-left">批量编辑</span>
                    {isBatchEditMode && <span className="text-[10px]">已开启</span>}
                  </button>

                  <MenuToggleItem
                    icon={Pin}
                    label="置顶区域"
                    title="显示置顶网站区域"
                    checked={showPinnedWebsites}
                    onClick={() => void toggleUiSetting('showPinnedWebsites', setShowPinned, showPinnedWebsites)}
                  />
                  <MenuToggleItem
                    icon={LayoutGrid}
                    label="常用分类"
                    title="显示常用推荐分类"
                    checked={showCommonCategory}
                    onClick={() => void toggleUiSetting('showCommonCategory', setShowCommonCategory, showCommonCategory)}
                  />
                  <MenuToggleItem
                    icon={MousePointer2}
                    label="右键菜单"
                    title="显示自定义右键菜单（登录用户）"
                    checked={features?.customContextMenuEnabled !== false}
                    onClick={() => void toggleCustomContextMenu()}
                  />

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onOpenBackup(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    role="menuitem"
                  >
                    <CloudCog size={15} className="text-slate-400" />
                    <span>备份与恢复</span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />

                  <button
                    onClick={() => { setIsUserMenuOpen(false); onLogout(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    role="menuitem"
                  >
                    <LogOut size={15} />
                    <span>退出登录</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className={`${isMobileSearchOpen ? 'hidden' : 'flex'} lg:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors cursor-pointer shrink-0`}
              title="登录"
            >
              <LogIn size={14} />
              <span>登录</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function HeaderSearch({
  searchQuery,
  onSearchChange,
  isInternal,
  onInternalChange,
  onSearch,
  visitorEngineId,
  onVisitorEngineChange,
  isExpanded,
  setIsExpanded,
}: {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isInternal: boolean;
  onInternalChange: (val: boolean) => void;
  onSearch: (q: string) => void;
  visitorEngineId?: string;
  onVisitorEngineChange?: (id: string) => void;
  isExpanded: boolean;
  setIsExpanded: (val: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { search } = useConfigContext();
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownTimer = useRef<NodeJS.Timeout | null>(null);
  const ignoreHover = useRef(false);

  const handleExpand = () => {
    setIsExpanded(true);
    ignoreHover.current = true;
    setTimeout(() => {
      ignoreHover.current = false;
    }, 300);
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const handleClose = () => {
    setIsExpanded(false);
    onSearchChange('');
    if (inputRef.current) {
      inputRef.current.blur();
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        !target.closest('.link-card')
      ) {
        handleClose();
      }
    };
    if (isExpanded) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isExpanded]);

  const engine = visitorEngineId || search?.defaultEngine || 'internal';
  const customEngines = getCustomSearchEngines(search);
  const currentCustomIcon = customEngines.find((item) => item.id === engine)?.icon;

  const handleMouseEnter = () => {
    if (ignoreHover.current) return;
    if (dropdownTimer.current) clearTimeout(dropdownTimer.current);
    setShowDropdown(true);
  };

  const handleMouseLeave = () => {
    dropdownTimer.current = setTimeout(() => setShowDropdown(false), 300);
  };

  return (
    <div ref={containerRef} className="flex items-center justify-end w-full h-full">
      <div
        className={`flex items-center rounded-full h-9 transition-all duration-300 ease-in-out w-full ${
          isExpanded
            ? 'bg-slate-200 dark:bg-slate-700 px-3 shadow-sm border border-slate-200 dark:border-slate-600'
            : 'bg-slate-200 dark:bg-slate-700 justify-center cursor-pointer hover:bg-slate-300 dark:hover:bg-slate-600'
        }`}
        onClick={() => {
          if (!isExpanded) {
            handleExpand();
          }
        }}
      >
        {isExpanded && (
          <div
            className="relative flex items-center h-full mr-2 shrink-0"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                onInternalChange(!isInternal);
              }}
              className="shrink-0 w-5 h-5 flex items-center justify-center cursor-pointer hover:scale-110 transition-transform"
              title={isInternal ? '切换到互联网搜索' : '切换到站内搜索'}
            >
              <SearchEngineLogo
                engine={engine}
                customIcon={currentCustomIcon}
                isInternal={isInternal}
              />
            </button>
            {showDropdown && onVisitorEngineChange && (
              <SearchEngineOptions
                onSelect={onVisitorEngineChange}
                onClose={() => setShowDropdown(false)}
                currentEngine={engine}
                isInternal={isInternal}
              />
            )}
          </div>
        )}

        <input
          ref={inputRef}
          id="search-input"
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSearch(searchQuery);
            if (e.key === 'Escape') handleClose();
          }}
          placeholder={isInternal ? '搜索站内链接，点击图标（彩色时）搜索互联网' : '搜索互联网，点击图标（灰色时）站内搜索'}
          className={`bg-transparent border-none text-xs focus:ring-0 dark:text-white placeholder-slate-400 outline-none h-full transition-all duration-300 ${
            isExpanded ? 'flex-1 min-w-0 opacity-100' : 'w-0 opacity-0 pointer-events-none'
          }`}
          tabIndex={isExpanded ? 0 : -1}
        />

        {isExpanded && searchQuery ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleClose();
            }}
            className="p-1 hover:bg-slate-300 dark:hover:bg-slate-600 rounded-full cursor-pointer transition-colors text-slate-500 shrink-0"
          >
            <X size={14} />
          </button>
        ) : (
          <Search
            size={isExpanded ? 16 : 18}
            className={`${isExpanded ? 'text-slate-400 shrink-0 ml-2' : 'text-slate-500 dark:text-slate-400'}`}
          />
        )}
      </div>
    </div>
  );
}
