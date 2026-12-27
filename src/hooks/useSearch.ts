import { useState, useCallback, useMemo } from 'react';
import { SearchMode, ExternalSearchSource, LinkItem } from '../../types';
import { DEFAULT_SEARCH_SOURCES } from '../constants/defaultSearchSources';
import { useLinksContext } from '../contexts/LinksContext';
import { useConfigContext } from '../contexts/ConfigContext';
import { useCategoriesContext } from '../contexts/CategoriesContext';
import { SEARCH_ENGINES } from '../constants';
import { buildSearchUrl, getCustomSearchEngines } from '../utils/searchEngines';
import { compareLinkOrder, comparePinnedLinks } from '../utils/linkSort';

export function useSearch() {
  const { links = [] } = useLinksContext();
  const { categories = [] } = useCategoriesContext();
  const { search: searchConfig, setSearch } = useConfigContext();
  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  
  // 站内搜索勾选状态，根据默认引擎初始化
  const [isInternal, setIsInternal] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('visitor_search_engine');
      if (saved) return saved === 'internal';
    }
    return (searchConfig?.defaultEngine || 'internal') === 'internal';
  });

  // 访客自定义的搜索引擎 ID (持久化在本地)
  const [visitorEngineId, setVisitorEngineId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('visitor_search_engine') || '';
    }
    return '';
  });

  const updateVisitorEngine = useCallback((id: string) => {
    setVisitorEngineId(id);
    localStorage.setItem('visitor_search_engine', id);
    setIsInternal(id === 'internal');
  }, []);

  const customEngines = useMemo(() => getCustomSearchEngines(searchConfig), [searchConfig]);
  const validEngineIds = useMemo(
    () => new Set([
      ...SEARCH_ENGINES.map((engine) => engine.id),
      ...customEngines.map((engine) => engine.id),
    ]),
    [customEngines],
  );
  const defaultEngineId =
    searchConfig?.defaultEngine && validEngineIds.has(searchConfig.defaultEngine)
      ? searchConfig.defaultEngine
      : 'internal';
  const fallbackEngineId =
    searchConfig?.fallbackEngine &&
    searchConfig.fallbackEngine !== 'internal' &&
    validEngineIds.has(searchConfig.fallbackEngine)
      ? searchConfig.fallbackEngine
      : 'google';
  const currentEngineId =
    visitorEngineId && visitorEngineId !== 'internal' && validEngineIds.has(visitorEngineId)
      ? visitorEngineId
      : defaultEngineId !== 'internal'
        ? defaultEngineId
        : fallbackEngineId;

  const searchMode = searchConfig?.mode || 'internal';
  const externalSources = searchConfig?.externalSources?.length > 0 
    ? searchConfig.externalSources 
    : DEFAULT_SEARCH_SOURCES;
  const selectedSource = searchConfig?.selectedSource || null;

  const setSearchMode = useCallback((mode: SearchMode) => {
    setSearch({ ...searchConfig, mode, externalSources, selectedSource });
  }, [searchConfig, externalSources, selectedSource, setSearch]);

  const setSelectedSource = useCallback((source: ExternalSearchSource | null) => {
    setSearch({ ...searchConfig, mode: searchMode, externalSources, selectedSource: source });
  }, [searchConfig, searchMode, externalSources, setSearch]);

  const updateExternalSources = useCallback((sources: ExternalSearchSource[]) => {
    setSearch({ ...searchConfig, mode: searchMode, externalSources: sources, selectedSource });
  }, [searchConfig, searchMode, selectedSource, setSearch]);

  // Filtered links for internal search
  const searchResults = useMemo(() => {
    if (!searchQuery.trim() || !isInternal) return [];
    const q = searchQuery.toLowerCase();
    
    // 创建分类权重映射
    const categoryWeightMap = new Map(categories.map(c => [c.id, c.weight || 0]));

    return links
      .filter(l =>
        l.title.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        (l.description?.toLowerCase().includes(q) ?? false)
      )
      .sort((a, b) => {
        // 1. 置顶链接排在最前面
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        
        // 2. 如果都是置顶，按置顶顺序排序
        if (a.pinned && b.pinned) {
          return comparePinnedLinks(a, b);
        }

        // 3. 非置顶链接，按所属分类的权重排序（小的排前面）
        const wa = categoryWeightMap.get(a.categoryId) || 0;
        const wb = categoryWeightMap.get(b.categoryId) || 0;
        if (wa !== wb) return wa - wb;

        // 4. 同分类权重下，按链接权重与添加时间排序
        return compareLinkOrder(a, b);
      });
  }, [links, categories, searchQuery, isInternal]);

  // Execute search
  const handleSearch = useCallback((query: string) => {
    if (!query.trim()) return;
    
    if (!isInternal) {
      let searchUrl = '';
      let engineId = currentEngineId;
      if (engineId === 'internal') {
        engineId = fallbackEngineId;
      }
      const custom = customEngines.find((engine) => engine.id === engineId);
      if (custom) {
        searchUrl = buildSearchUrl(custom.url, query);
      } else {
        const engine = SEARCH_ENGINES.find((item) => item.id === engineId);
        if (engine?.url) searchUrl = buildSearchUrl(engine.url, query);
      }
      if (searchUrl) window.open(searchUrl, '_blank');
    }
    setSearchQuery(query);
  }, [isInternal, currentEngineId, fallbackEngineId, customEngines]);

  return {
    searchQuery, setSearchQuery,
    searchMode, setSearchMode,
    externalSources, updateExternalSources,
    selectedSource, setSelectedSource,
    searchResults,
    handleSearch,
    isMobileSearchOpen, setIsMobileSearchOpen,
    isSearchExpanded, setIsSearchExpanded,
    isInternal, setIsInternal,
    visitorEngineId: currentEngineId,
    setVisitorEngineId: updateVisitorEngine,
  };
}
