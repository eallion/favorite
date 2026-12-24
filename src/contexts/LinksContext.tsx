import React, { createContext, useContext, useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Category, CatalogData, LinkItem } from '../../types';
import { CATALOG_QUERY_KEY, useCatalogQuery } from '../hooks/useCatalogQuery';
import * as linksApi from '../api/links';
import { replaceNavigation } from '../api/catalog';
import { ApiError } from '../api/client';

type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

interface LinksContextValue {
  links: LinkItem[];
  syncStatus: SyncStatus;
  pinnedLinks: LinkItem[];
  getLinksByCategory: (categoryId: string) => LinkItem[];
  createLink: (data: linksApi.LinkPayload) => Promise<LinkItem>;
  updateLink: (id: string, data: Partial<linksApi.LinkPayload>) => Promise<LinkItem>;
  deleteLink: (id: string) => Promise<void>;
  deleteLinks: (ids: string[]) => Promise<void>;
  reorderLinks: (items: Array<Partial<LinkItem> & { id: string }>) => Promise<void>;
  replaceAll: (links: unknown[], categories: Category[]) => Promise<void>;
  applyLinkUpdates: (links: LinkItem[]) => void;
  refreshCatalog: () => Promise<void>;
}

const LinksContext = createContext<LinksContextValue | null>(null);

export function LinksProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const catalogQuery = useCatalogQuery();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');

  const links = catalogQuery.data?.links ?? [];

  const patchCatalog = useCallback(
    (updater: (catalog: CatalogData) => CatalogData) => {
      queryClient.setQueryData<CatalogData>(CATALOG_QUERY_KEY, (old) =>
        old ? updater(old) : old,
      );
    },
    [queryClient],
  );

  const refreshCatalog = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: CATALOG_QUERY_KEY, exact: true });
  }, [queryClient]);

  const withSyncStatus = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    setSyncStatus('saving');
    try {
      const result = await task();
      setSyncStatus('saved');
      setTimeout(() => setSyncStatus('idle'), 1500);
      return result;
    } catch (error) {
      setSyncStatus('error');
      setTimeout(() => setSyncStatus('idle'), 2500);
      throw error;
    }
  }, []);

  const createLink = useCallback(
    (data: linksApi.LinkPayload) =>
      withSyncStatus(async () => {
        const result = await linksApi.createLink(data);
        patchCatalog((catalog) => ({ ...catalog, links: [result.link, ...catalog.links] }));
        return result.link;
      }),
    [patchCatalog, withSyncStatus],
  );

  const updateLink = useCallback(
    (id: string, data: Partial<linksApi.LinkPayload>) =>
      withSyncStatus(async () => {
        const result = await linksApi.updateLink(id, data);
        patchCatalog((catalog) => ({
          ...catalog,
          links: catalog.links.map((item) => (item.id === id ? result.link : item)),
        }));
        return result.link;
      }),
    [patchCatalog, withSyncStatus],
  );

  const deleteLink = useCallback(
    (id: string) =>
      withSyncStatus(async () => {
        await linksApi.deleteLink(id);
        patchCatalog((catalog) => ({
          ...catalog,
          links: catalog.links.filter((item) => item.id !== id),
        }));
      }),
    [patchCatalog, withSyncStatus],
  );

  const deleteLinks = useCallback(
    (ids: string[]) =>
      withSyncStatus(async () => {
        if (ids.length === 0) return;
        await linksApi.batchDeleteLinks(ids);
        const idSet = new Set(ids);
        patchCatalog((catalog) => ({
          ...catalog,
          links: catalog.links.filter((item) => !idSet.has(item.id)),
        }));
      }),
    [patchCatalog, withSyncStatus],
  );

  const reorderLinks = useCallback(
    (items: Array<Partial<LinkItem> & { id: string }>) =>
      withSyncStatus(async () => {
        await linksApi.reorderLinks(items);
        const map = new Map(items.map((item) => [item.id, item]));
        patchCatalog((catalog) => ({
          ...catalog,
          links: catalog.links.map((link) => {
            const next = map.get(link.id);
            return next ? { ...link, ...next } : link;
          }),
        }));
      }),
    [patchCatalog, withSyncStatus],
  );

  const replaceAll = useCallback(
    async (nextLinks: unknown[], nextCategories: Category[]) => {
      await replaceNavigation(nextLinks, nextCategories);
      await refreshCatalog();
    },
    [refreshCatalog],
  );

  const applyLinkUpdates = useCallback(
    (updatedLinks: LinkItem[]) => {
      if (updatedLinks.length === 0) return;
      const map = new Map(updatedLinks.map((link) => [link.id, link]));
      patchCatalog((catalog) => ({
        ...catalog,
        links: catalog.links.map((link) => map.get(link.id) || link),
      }));
    },
    [patchCatalog],
  );

  const pinnedLinks = useMemo(
    () =>
      links
        .filter((link) => link.pinned)
        .sort(
          (a, b) =>
            (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0) ||
            (a.weight ?? 0) - (b.weight ?? 0) ||
            (a.order ?? 0) - (b.order ?? 0),
        ),
    [links],
  );

  const getLinksByCategory = useCallback(
    (categoryId: string) =>
      links
        .filter((link) => link.categoryId === categoryId)
        .sort(
          (a, b) =>
            (a.weight ?? 0) - (b.weight ?? 0) ||
            (a.order ?? 0) - (b.order ?? 0),
        ),
    [links],
  );

  const value: LinksContextValue = {
    links,
    syncStatus,
    pinnedLinks,
    getLinksByCategory,
    createLink,
    updateLink,
    deleteLink,
    deleteLinks,
    reorderLinks,
    replaceAll,
    applyLinkUpdates,
    refreshCatalog,
  };

  return <LinksContext.Provider value={value}>{children}</LinksContext.Provider>;
}

export function useLinksContext() {
  const ctx = useContext(LinksContext);
  if (!ctx) throw new Error('useLinksContext must be used within LinksProvider');
  return ctx;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
