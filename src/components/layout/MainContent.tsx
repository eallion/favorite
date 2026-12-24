import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { GripVertical, CheckSquare, X } from 'lucide-react';
import { useLinksContext } from '../../contexts/LinksContext';
import { useCategoriesContext } from '../../contexts/CategoriesContext';
import { useConfigContext } from '../../contexts/ConfigContext';
import { useDragSort } from '../../hooks/useDragSort';
import { CategorySection } from '../category/CategorySection';
import { PinnedSection } from '../link/PinnedSection';
import { LinkCard } from '../link/LinkCard';
import { Footer } from './Footer';
import { BackToTop } from './BackToTop';
import { LinkItem } from '../../../types';
import type { CategoryWithChildren } from '../../utils/categoryTree';

interface MainContentProps {
  searchQuery: string;
  searchResults: LinkItem[];
  isBatchEditMode: boolean;
  selectedLinks: Set<string>;
  onToggleSelection: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
  isDragSortMode: boolean;
  isInternal: boolean;
  isAuthenticated: boolean;
  onExitDragSortMode: () => void;
  onExitBatchEditMode: () => void;
}

function EditModeIndicator({
  isDragSortMode,
  isBatchEditMode,
  onExitDragSortMode,
  onExitBatchEditMode,
}: {
  isDragSortMode: boolean;
  isBatchEditMode: boolean;
  onExitDragSortMode: () => void;
  onExitBatchEditMode: () => void;
}) {
  if (!isDragSortMode && !isBatchEditMode) return null;
  return (
    <div className="sticky top-4 z-20 h-0 flex justify-end px-4 lg:px-8 pointer-events-none">
      <div className="pointer-events-auto flex flex-col items-end gap-2">
        {isDragSortMode && (
          <button
            type="button"
            onClick={onExitDragSortMode}
            className="flex items-center gap-2 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50/95 dark:bg-amber-900/90 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-200 shadow-lg backdrop-blur-sm transition-colors hover:bg-amber-100 dark:hover:bg-amber-900"
            title="点击退出拖动排序模式"
          >
            <GripVertical size={14} />
            <span>拖动排序模式</span>
            <X size={12} className="opacity-70" />
          </button>
        )}
        {isBatchEditMode && (
          <button
            type="button"
            onClick={onExitBatchEditMode}
            className="flex items-center gap-2 rounded-full border border-blue-200 dark:border-blue-800 bg-blue-50/95 dark:bg-blue-900/90 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-200 shadow-lg backdrop-blur-sm transition-colors hover:bg-blue-100 dark:hover:bg-blue-900"
            title="点击退出批量编辑模式"
          >
            <CheckSquare size={14} />
            <span>批量编辑模式</span>
            <X size={12} className="opacity-70" />
          </button>
        )}
      </div>
    </div>
  );
}

export function MainContent({
  searchQuery, searchResults, isBatchEditMode, selectedLinks,
  onToggleSelection, onContextMenu,
  isDragSortMode, isInternal, isAuthenticated,
  onExitDragSortMode, onExitBatchEditMode,
}: MainContentProps) {
  const { links = [], pinnedLinks = [], getLinksByCategory } = useLinksContext();
  const { categoryTree = [], categories = [], unlockedCategoryIds } = useCategoriesContext();
  const { showPinnedWebsites = true, showCommonCategory = true, viewMode = 'compact' } = useConfigContext();
  const { sensors, handleDragEnd, handlePinnedDragEnd } = useDragSort();
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const safeGetLinksByCategory = useCallback((categoryId: string) => {
    const categoryLinks = getLinksByCategory ? getLinksByCategory(categoryId) : [];
    return isAuthenticated ? categoryLinks : categoryLinks.filter((link) => !link.hidden);
  }, [getLinksByCategory, isAuthenticated]);

  const lockedCategoryIds = useMemo(() => {
    const locked = new Set<string>();
    for (const cat of categories) {
      if (cat.hasPassword && !unlockedCategoryIds.has(cat.id)) locked.add(cat.id);
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const cat of categories) {
        if (cat.parentId && locked.has(cat.parentId) && !locked.has(cat.id)) {
          locked.add(cat.id);
          changed = true;
        }
      }
    }
    return locked;
  }, [categories, unlockedCategoryIds]);

  const collectDescendantLinks = useCallback(
    (category: CategoryWithChildren): LinkItem[] => {
      const out: LinkItem[] = [];
      for (const child of category.children || []) {
        if (lockedCategoryIds.has(child.id)) continue;
        out.push(...safeGetLinksByCategory(child.id));
        out.push(...collectDescendantLinks(child));
      }
      return out;
    },
    [lockedCategoryIds, safeGetLinksByCategory],
  );

  const visibleCategoryTree = useMemo(
    () =>
      categoryTree.filter(
        (cat) => !lockedCategoryIds.has(cat.id) && (showCommonCategory || cat.id !== 'common'),
      ),
    [categoryTree, lockedCategoryIds, showCommonCategory],
  );
  const visiblePinnedLinks = useMemo(
    () =>
      pinnedLinks.filter(
        (link) => !lockedCategoryIds.has(link.categoryId) && (isAuthenticated || !link.hidden),
      ),
    [pinnedLinks, lockedCategoryIds, isAuthenticated],
  );
  const visibleSearchResults = useMemo(
    () =>
      searchResults.filter(
        (link) => !lockedCategoryIds.has(link.categoryId) && (isAuthenticated || !link.hidden),
      ),
    [searchResults, lockedCategoryIds, isAuthenticated],
  );

  // Intersection Observer for active category highlighting
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.id.replace('cat-', '');
            setActiveCategory(id);
          }
        }
      },
      { rootMargin: '-20% 0px -60% 0px' }
    );

    const sections = document.querySelectorAll('[id^="cat-"]');
    sections.forEach(section => observer.observe(section));

    return () => observer.disconnect();
  }, [links, categories, lockedCategoryIds]);

  const hasEditMode = isDragSortMode || isBatchEditMode;

  const gridClass = viewMode === 'detailed'
    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
    : viewMode === 'app'
    ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 2xl:grid-cols-12'
    : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 3xl:grid-cols-10';

  // Search mode: Only show results if internal search is checked
  if (searchQuery.trim() && isInternal) {
    return (
      <main ref={mainRef} className="flex-1 overflow-y-auto flex flex-col justify-between">
        <EditModeIndicator
          isDragSortMode={isDragSortMode}
          isBatchEditMode={isBatchEditMode}
          onExitDragSortMode={onExitDragSortMode}
          onExitBatchEditMode={onExitBatchEditMode}
        />
        <div className={`p-4 lg:p-8 space-y-8 flex-1 ${hasEditMode ? 'pt-16 lg:pt-20' : ''}`}>
          <section>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-4">
              搜索结果
              <span className="ml-2 px-2 py-0.5 text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300 rounded-full">
                {visibleSearchResults.length}
              </span>
            </h2>
            <div className={`grid gap-3 ${gridClass}`}>
              {visibleSearchResults.map(link => (
                <LinkCard
                  key={link.id}
                  link={link}
                  viewMode={viewMode}
                  isBatchEditMode={isBatchEditMode}
                  isSelected={selectedLinks.has(link.id)}
                  onToggleSelection={onToggleSelection}
                  onContextMenu={onContextMenu}
                  isDraggable={false}
                />
              ))}
            </div>
            {visibleSearchResults.length === 0 && (
              <p className="text-slate-500 text-center py-12">未找到匹配的链接</p>
            )}
          </section>
        </div>
        <Footer />
        <BackToTop scrollContainerRef={mainRef} />
      </main>
    );
  }

  return (
    <main ref={mainRef} className="flex-1 overflow-y-auto flex flex-col justify-between">
      <EditModeIndicator
        isDragSortMode={isDragSortMode}
        isBatchEditMode={isBatchEditMode}
        onExitDragSortMode={onExitDragSortMode}
        onExitBatchEditMode={onExitBatchEditMode}
      />
      <div className={`p-4 lg:p-8 space-y-8 flex-1 ${hasEditMode ? 'pt-16 lg:pt-20' : ''}`}>
        {/* Pinned section */}
        {showPinnedWebsites && visiblePinnedLinks.length > 0 && (
          <section id="cat-pinned">
            <PinnedSection
              links={visiblePinnedLinks}
              viewMode={viewMode}
              isBatchEditMode={isBatchEditMode}
              selectedLinks={selectedLinks}
              onToggleSelection={onToggleSelection}
              onContextMenu={onContextMenu}
              onDragEnd={handlePinnedDragEnd}
              sensors={sensors}
              isDraggable={isDragSortMode}
            />
          </section>
        )}

        {/* All categories */}
        {visibleCategoryTree.map(cat => {
          const catLinks = safeGetLinksByCategory(cat.id);
          const subcategoryLinks = collectDescendantLinks(cat);

          return (
            <CategorySection
              key={cat.id}
              category={cat}
              links={catLinks}
              subcategoryLinks={subcategoryLinks}
              viewMode={viewMode}
              isBatchEditMode={isBatchEditMode}
              selectedLinks={selectedLinks}
              onToggleSelection={onToggleSelection}
              onContextMenu={onContextMenu}
              onDragEnd={handleDragEnd}
              sensors={sensors}
              isDraggable={isDragSortMode}
              lockedCategoryIds={lockedCategoryIds}
            />
          );
        })}
      </div>
      <Footer />
      <BackToTop scrollContainerRef={mainRef} />
    </main>
  );
}
