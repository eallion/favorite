import React, { useState, useEffect, Suspense, lazy, useCallback } from 'react';
import { useAuthContext } from '../../contexts/AuthContext';
import { useLinksContext } from '../../contexts/LinksContext';
import { useCategoriesContext } from '../../contexts/CategoriesContext';
import { useConfigContext } from '../../contexts/ConfigContext';
import { useSearch } from '../../hooks/useSearch';
import { useCatalogQuery } from '../../hooks/useCatalogQuery';
import { useConfirm } from '../../../components/ConfirmDialog';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { MainContent } from './MainContent';
import { ContentSkeleton } from './ContentSkeleton';
import { LinkItem, Category } from '../../../types';
import type { SettingsView } from '../../../components/SettingsModal';
import AuthModal from '../../../components/AuthModal';
import { toast } from '../../../components/Toast';
import { cacheLinkIcon } from '../../api/icons';
import { checkLinkHealth } from '../../api/health';
import { verifyCurrentPassword } from '../../api/auth';

const LinkModal = lazy(() => import('../../../components/LinkModal'));
const CategoryManagerModal = lazy(() => import('../../../components/CategoryManagerModal'));
const CategoryAuthModal = lazy(() => import('../../../components/CategoryAuthModal'));
const SettingsModal = lazy(() => import('../../../components/SettingsModal'));
const ContextMenu = lazy(() => import('../../../components/ContextMenu'));
const QRCodeModal = lazy(() => import('../../../components/QRCodeModal'));

export function AppLayout() {
  const confirm = useConfirm();
  const {
    user,
    setupRequired,
    isAuthenticated,
    isCheckingAuth,
    mustChangePassword,
    login,
    completeTotpLogin,
    webauthnLogin,
    setup,
    changePassword,
    logout,
  } = useAuthContext();
  const {
    links,
    getLinksByCategory,
    pinnedLinks,
    createLink,
    updateLink,
    deleteLink,
    deleteLinks,
    reorderLinks,
    refreshCatalog,
    applyLinkUpdates,
  } = useLinksContext();
  const {
    categories,
    categoryTree,
    deleteCategory,
    syncCategories,
    verifyPassword,
    unlockedCategoryIds,
    unlockCategory,
  } = useCategoriesContext();
  const {
    ai: aiConfig,
    icon: iconConfig,
    viewMode,
    features,
  } = useConfigContext();
  const catalogQuery = useCatalogQuery();

  const {
    searchQuery, setSearchQuery, searchResults, isMobileSearchOpen, setIsMobileSearchOpen,
    isSearchExpanded, setIsSearchExpanded,
    isInternal, setIsInternal, handleSearch, visitorEngineId, setVisitorEngineId,
  } = useSearch();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeCategoryId] = useState<string | null>(null);

  const [isDragSortMode, setIsDragSortMode] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isCatManagerOpen, setIsCatManagerOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsInitialView, setSettingsInitialView] = useState<SettingsView>('main');
  const [catAuthModalData, setCatAuthModalData] = useState<Category | null>(null);

  const [editingLink, setEditingLink] = useState<LinkItem | undefined>(undefined);
  const [prefillLink, setPrefillLink] = useState<Partial<LinkItem> | undefined>(undefined);

  const [isBatchEditMode, setIsBatchEditMode] = useState(false);
  const [selectedLinks, setSelectedLinks] = useState<Set<string>>(new Set());

  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number };
    link: LinkItem | null;
  }>({ isOpen: false, position: { x: 0, y: 0 }, link: null });

  const [qrCodeModal, setQrCodeModal] = useState<{
    isOpen: boolean; link: LinkItem | null;
  }>({ isOpen: false, link: null });

  const isInitialLoading = catalogQuery.isLoading && !catalogQuery.data;

  useEffect(() => {
    if (isAuthenticated) setIsAuthOpen(false);
  }, [isAuthenticated]);

  useEffect(() => {
    if (mustChangePassword) setIsAuthOpen(true);
  }, [mustChangePassword]);

  useEffect(() => {
    if (setupRequired && !isAuthenticated && !isCheckingAuth) setIsAuthOpen(true);
  }, [setupRequired, isAuthenticated, isCheckingAuth]);

  useEffect(() => {
    if (!isAuthenticated && !isCheckingAuth && !setupRequired) {
      setIsDragSortMode(false);
      setIsBatchEditMode(false);
      setSelectedLinks(new Set());
    }
  }, [isAuthenticated, isCheckingAuth, setupRequired]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeElement = document.activeElement;
      const isInput =
        activeElement?.tagName === 'INPUT' ||
        activeElement?.tagName === 'TEXTAREA' ||
        (activeElement as HTMLElement)?.isContentEditable;

      if (isInput) return;

      if (e.key === 'Escape') {
        if (isSearchExpanded) {
          setIsSearchExpanded(false);
          setSearchQuery('');
          document.getElementById('search-input')?.blur();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1 && e.key !== 'Process') return;

      if (
        isModalOpen || isAuthOpen || isCatManagerOpen || isSettingsModalOpen ||
        isBatchEditMode || isDragSortMode
      ) {
        return;
      }

      if (!isSearchExpanded && !isMobileSearchOpen) setIsSearchExpanded(true);

      if (e.key !== 'Process') {
        setSearchQuery((prev) => prev + e.key);
        e.preventDefault();
      }

      setTimeout(() => {
        document.getElementById('search-input')?.focus();
      }, 0);
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    isSearchExpanded, isMobileSearchOpen,
    isModalOpen, isAuthOpen, isCatManagerOpen, isSettingsModalOpen,
    isBatchEditMode, isDragSortMode,
    setIsSearchExpanded, setSearchQuery,
  ]);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const addUrl = urlParams.get('add_url');
    if (addUrl) {
      const addTitle = urlParams.get('add_title') || '';
      window.history.replaceState({}, '', window.location.pathname);
      setPrefillLink({ title: addTitle, url: addUrl, categoryId: 'common' });
      setEditingLink(undefined);
      setIsModalOpen(true);
    }
  }, []);

  const openSettings = useCallback((view: SettingsView) => {
    setSettingsInitialView(view);
    setIsSettingsModalOpen(true);
  }, []);

  const ensureAuthenticated = useCallback((): boolean => {
    if (isAuthenticated) return true;
    toast.warning('请先登录');
    setIsAuthOpen(true);
    return false;
  }, [isAuthenticated]);

  const handleAddLink = useCallback(() => {
    if (!ensureAuthenticated()) return;
    setEditingLink(undefined);
    setPrefillLink(undefined);
    setIsModalOpen(true);
  }, [ensureAuthenticated]);

  const handleEditLink = useCallback((link: LinkItem) => {
    if (!ensureAuthenticated()) return;
    setEditingLink(link);
    setPrefillLink(undefined);
    setIsModalOpen(true);
  }, [ensureAuthenticated]);

  const handleDeleteLink = useCallback(async (id: string): Promise<boolean> => {
    const link = links.find((item) => item.id === id);
    const ok = await confirm({
      title: '删除链接',
      description: link ? `确定要删除“${link.title}”吗？此操作不可撤销。` : '确定要删除此链接吗？',
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return false;
    try {
      await deleteLink(id);
      toast.success('链接已删除');
      return true;
    } catch (error: any) {
      toast.error(error?.message || '删除失败');
      return false;
    }
  }, [confirm, links, deleteLink]);

  const handleSaveLink = useCallback(
    async (data: Omit<LinkItem, 'createdAt'> & { id?: string }) => {
      const payload = {
        title: data.title,
        url: data.url,
        description: data.description || '',
        icon: data.icon || '',
        categoryId: data.categoryId,
        pinned: Boolean(data.pinned),
        pinnedOrder: data.pinnedOrder ?? editingLink?.pinnedOrder ?? null,
        order: data.order ?? editingLink?.order ?? 0,
        weight: data.weight ?? editingLink?.weight ?? 0,
        iconType: data.iconType || 'google',
        iconConfig: data.iconConfig,
        customIconUrl: data.customIconUrl || '',
        edgeoneBlobUrl: data.edgeoneBlobUrl || '',
        cloudflareR2Url: data.cloudflareR2Url || '',
        hidden: data.hidden ?? editingLink?.hidden ?? false,
      };
      if (editingLink) {
        await updateLink(editingLink.id, payload);
        toast.success('链接已更新');
      } else {
        await createLink(payload);
        toast.success('链接已添加');
      }
      setIsModalOpen(false);
      setEditingLink(undefined);
      setPrefillLink(undefined);
    },
    [editingLink, updateLink, createLink],
  );

  const handleContextMenu = useCallback((e: React.MouseEvent, link: LinkItem) => {
    if (isBatchEditMode || !isAuthenticated || features?.customContextMenuEnabled === false) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ isOpen: true, position: { x: e.clientX, y: e.clientY }, link });
  }, [isBatchEditMode, isAuthenticated, features?.customContextMenuEnabled]);

  const closeContextMenu = useCallback(() => {
    setContextMenu({ isOpen: false, position: { x: 0, y: 0 }, link: null });
  }, []);

  useEffect(() => {
    if (features?.customContextMenuEnabled === false) {
      closeContextMenu();
    }
  }, [features?.customContextMenuEnabled, closeContextMenu]);

  const deleteLinkFromContextMenu = useCallback(async () => {
    const link = contextMenu.link;
    closeContextMenu();
    if (!link) return;
    await handleDeleteLink(link.id);
  }, [contextMenu.link, closeContextMenu, handleDeleteLink]);

  const editLinkFromContextMenu = useCallback(() => {
    if (!contextMenu.link) return;
    handleEditLink(contextMenu.link);
    closeContextMenu();
  }, [contextMenu.link, handleEditLink, closeContextMenu]);

  const togglePinFromContextMenu = useCallback(async () => {
    const link = contextMenu.link;
    closeContextMenu();
    if (!link) return;
    try {
      await updateLink(link.id, {
        pinned: !link.pinned,
        pinnedOrder: link.pinned ? null : links.filter((item) => item.pinned).length,
      });
      toast.success(link.pinned ? '已取消置顶' : '已置顶');
    } catch (error: any) {
      toast.error(error?.message || '操作失败');
    }
  }, [contextMenu.link, closeContextMenu, updateLink, links]);

  const toggleHiddenFromContextMenu = useCallback(async () => {
    const link = contextMenu.link;
    closeContextMenu();
    if (!link) return;
    try {
      await updateLink(link.id, { hidden: !link.hidden });
      toast.success(link.hidden ? '已取消隐藏' : '已隐藏链接');
    } catch (error: any) {
      toast.error(error?.message || '操作失败');
    }
  }, [contextMenu.link, closeContextMenu, updateLink]);

  const cacheIconFromContextMenu = useCallback(async () => {
    const link = contextMenu.link;
    closeContextMenu();
    if (!link) return;
    try {
      const result = await cacheLinkIcon(link.id);
      if (result.link) applyLinkUpdates([result.link]);
      await refreshCatalog();
      if (result.skipped) toast.info('该链接图标无需重复缓存');
      else toast.success('图标已缓存');
    } catch (error: any) {
      toast.error(error?.message || '缓存图标失败');
    }
  }, [contextMenu.link, closeContextMenu, refreshCatalog, applyLinkUpdates]);

  const checkHealthFromContextMenu = useCallback(async () => {
    const link = contextMenu.link;
    closeContextMenu();
    if (!link) return;
    try {
      const result = await checkLinkHealth(link.id);
      await refreshCatalog();
      const labels: Record<string, string> = {
        healthy: '链接正常',
        dead: '链接已失效',
        blocked: '目标站点拒绝访问',
        unreachable: '无法连通',
        unknown: '状态未知',
      };
      toast.success(`检测完成：${labels[result.result.status] || result.result.status}`);
    } catch (error: any) {
      toast.error(error?.message || '检测失败');
    }
  }, [contextMenu.link, closeContextMenu, refreshCatalog]);

  const toggleBatchEditMode = useCallback(() => {
    if (!ensureAuthenticated()) return;
    setIsBatchEditMode((prev) => !prev);
    setSelectedLinks(new Set());
  }, [ensureAuthenticated]);

  const toggleLinkSelection = useCallback((linkId: string) => {
    setSelectedLinks((prev) => {
      const next = new Set(prev);
      if (next.has(linkId)) next.delete(linkId);
      else next.add(linkId);
      return next;
    });
  }, []);

  const handleBatchDelete = useCallback(async () => {
    if (selectedLinks.size === 0) return;
    const ok = await confirm({
      title: '批量删除链接',
      description: `确定要删除选中的 ${selectedLinks.size} 个链接吗？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteLinks(Array.from(selectedLinks));
      toast.success('已删除选中的链接');
      setSelectedLinks(new Set());
      setIsBatchEditMode(false);
    } catch (error: any) {
      toast.error(error?.message || '批量删除失败');
    }
  }, [selectedLinks, confirm, deleteLinks]);

  const toggleDragSortMode = useCallback(() => {
    if (!ensureAuthenticated()) return;
    setIsDragSortMode((prev) => !prev);
  }, [ensureAuthenticated]);

  const exitDragSortMode = useCallback(() => setIsDragSortMode(false), []);

  const exitBatchEditMode = useCallback(() => {
    setIsBatchEditMode(false);
    setSelectedLinks(new Set());
  }, []);

  const handleLogout = useCallback(async () => {
    const ok = await confirm({
      title: '退出登录',
      description: '退出后需要重新登录才能修改内容。',
      confirmText: '退出',
    });
    if (!ok) return;
    await logout();
    toast.success('已退出登录');
  }, [confirm, logout]);

  if (isInitialLoading) {
    return (
      <div className={`flex h-screen overflow-hidden text-slate-900 dark:text-slate-50 transition-colors duration-200 ${
        viewMode === 'app' ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-900'
      }`}>
        <aside className="hidden lg:flex w-48 xl:w-64 bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 flex-col">
          <div className="h-16 flex items-center px-6 border-b border-slate-200 dark:border-slate-700">
            <div className="h-6 bg-slate-200 dark:bg-slate-700 rounded w-24 animate-pulse" />
          </div>
          <div className="flex-1 p-4 space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse" />
                <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded animate-pulse" style={{ width: `${50 + i * 10}%` }} />
              </div>
            ))}
          </div>
        </aside>
        <div className={`flex-1 flex flex-col min-w-0 transition-colors duration-200 ${
          viewMode === 'app' ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-900'
        }`}>
          <header className="sticky top-0 z-30 bg-white/80 dark:bg-slate-800/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-700 h-16 flex items-center px-4 lg:px-8">
            <div className="h-6 bg-slate-200 dark:bg-slate-700 rounded w-24 animate-pulse" />
            <div className="flex-1 max-w-lg mx-4">
              <div className="h-9 bg-slate-200 dark:bg-slate-700 rounded-full animate-pulse" />
            </div>
            <div className="flex gap-2">
              <div className="w-9 h-9 bg-slate-200 dark:bg-slate-700 rounded-full animate-pulse" />
              <div className="w-9 h-9 bg-slate-200 dark:bg-slate-700 rounded-full animate-pulse" />
            </div>
          </header>
          <ContentSkeleton viewMode={viewMode} />
        </div>
      </div>
    );
  }

  return (
    <div className={`flex h-screen overflow-hidden text-slate-900 dark:text-slate-50 transition-colors duration-200 ${
      viewMode === 'app' ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-900'
    }`}>
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeCategoryId={activeCategoryId}
        onUnlockCategory={(cat) => {
          setCatAuthModalData(cat);
          setSidebarOpen(false);
        }}
      />

      <div className={`flex-1 flex flex-col min-w-0 transition-colors duration-200 ${
        viewMode === 'app' ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-900'
      }`}>
        <Header
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          isInternal={isInternal}
          onInternalChange={setIsInternal}
          onSearch={handleSearch}
          onAddLink={handleAddLink}
          onOpenSettings={() => openSettings('main')}
          onOpenCatManager={() => {
            if (!ensureAuthenticated()) return;
            setIsCatManagerOpen(true);
          }}
          onOpenAccountSecurity={() => openSettings('account-security')}
          onOpenAccountManager={() => openSettings('account-manager')}
          onOpenBackup={() => openSettings('backup')}
          onOpenAuth={() => setIsAuthOpen(true)}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          isBatchEditMode={isBatchEditMode}
          onToggleBatchEditMode={toggleBatchEditMode}
          isMobileSearchOpen={isMobileSearchOpen}
          onToggleMobileSearch={() => setIsMobileSearchOpen((prev) => !prev)}
          isSearchExpanded={isSearchExpanded}
          setIsSearchExpanded={setIsSearchExpanded}
          isDragSortMode={isDragSortMode}
          onToggleDragSortMode={toggleDragSortMode}
          onLogout={handleLogout}
          visitorEngineId={visitorEngineId}
          onVisitorEngineChange={setVisitorEngineId}
        />

        {isBatchEditMode && selectedLinks.size > 0 && (
          <div className="flex items-center justify-between gap-3 px-4 lg:px-8 py-2 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-900">
            <span className="text-xs text-blue-700 dark:text-blue-300">
              已选择 {selectedLinks.size} 个链接
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedLinks(new Set())}
                className="px-3 py-1.5 text-xs rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 transition-colors"
              >
                取消选择
              </button>
              <button
                onClick={handleBatchDelete}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                删除选中
              </button>
            </div>
          </div>
        )}

        <MainContent
          searchQuery={searchQuery}
          searchResults={searchResults}
          isBatchEditMode={isBatchEditMode}
          selectedLinks={selectedLinks}
          onToggleSelection={toggleLinkSelection}
          onContextMenu={handleContextMenu}
          isDragSortMode={isDragSortMode}
          isInternal={isInternal}
          isAuthenticated={isAuthenticated}
          onExitDragSortMode={exitDragSortMode}
          onExitBatchEditMode={exitBatchEditMode}
        />
      </div>

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        setupRequired={setupRequired}
        mustChangePassword={mustChangePassword}
        onLogin={login}
        onCompleteTotp={completeTotpLogin}
        onWebauthnLogin={webauthnLogin}
        onSetup={setup}
        onChangePassword={changePassword}
        onLogout={logout}
      />

      <Suspense fallback={null}>
        {isModalOpen && (
          <LinkModal
            isOpen={isModalOpen}
            onClose={() => {
              setIsModalOpen(false);
              setEditingLink(undefined);
              setPrefillLink(undefined);
            }}
            onSave={handleSaveLink}
            onDelete={handleDeleteLink}
            categories={categories}
            initialData={editingLink}
            prefillData={prefillLink}
            aiConfig={aiConfig}
            iconConfig={iconConfig}
            supportsUpload={isAuthenticated}
          />
        )}

        {isCatManagerOpen && (
          <CategoryManagerModal
            isOpen={isCatManagerOpen}
            onClose={() => setIsCatManagerOpen(false)}
            categories={categories}
            onVerifyPassword={async (password) => {
              const result = await verifyCurrentPassword(password);
              return Boolean(result.valid);
            }}
            onUpdateCategories={async (newCats) => {
              try {
                await syncCategories(newCats);
                toast.success('分类已保存');
              } catch (error: any) {
                toast.error(error?.message || '保存分类失败');
                throw error;
              }
            }}
            onDeleteCategory={async (id) => {
              try {
                await deleteCategory(id);
                toast.success('分类已删除');
              } catch (error: any) {
                toast.error(error?.message || '删除分类失败');
                throw error;
              }
            }}
          />
        )}

        {isSettingsModalOpen && (
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => {
              setIsSettingsModalOpen(false);
              setSettingsInitialView('main');
            }}
            initialView={settingsInitialView}
            supportsUpload={isAuthenticated}
          />
        )}

        {catAuthModalData && (
          <CategoryAuthModal
            isOpen={true}
            category={catAuthModalData}
            onClose={() => setCatAuthModalData(null)}
            onUnlock={(id) => {
              unlockCategory(id);
              setCatAuthModalData(null);
            }}
            onVerify={(password) => verifyPassword(catAuthModalData.id, password)}
          />
        )}

        {contextMenu.isOpen && (
          <ContextMenu
            isOpen={contextMenu.isOpen}
            position={contextMenu.position}
            link={contextMenu.link}
            onClose={closeContextMenu}
            onEdit={editLinkFromContextMenu}
            onDelete={deleteLinkFromContextMenu}
            onTogglePin={togglePinFromContextMenu}
            onToggleHidden={toggleHiddenFromContextMenu}
            onCacheIcon={cacheIconFromContextMenu}
            onCheckHealth={checkHealthFromContextMenu}
            healthCheckEnabled={Boolean(features?.deadLinkCheckEnabled)}
            onShowQRCode={(link) => {
              setQrCodeModal({ isOpen: true, link });
              closeContextMenu();
            }}
            onCopyLink={() => {
              if (contextMenu.link) {
                navigator.clipboard.writeText(contextMenu.link.url);
                toast.success('链接已复制');
              }
              closeContextMenu();
            }}
          />
        )}

        {qrCodeModal.isOpen && qrCodeModal.link && (
          <QRCodeModal
            isOpen={qrCodeModal.isOpen}
            url={qrCodeModal.link.url}
            title={qrCodeModal.link.title}
            siteIcon={qrCodeModal.link.icon}
            accountIcon={user?.avatarUrl}
            onClose={() => setQrCodeModal({ isOpen: false, link: null })}
          />
        )}
      </Suspense>
    </div>
  );
}
