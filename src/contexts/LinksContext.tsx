import React, { createContext, useContext, useCallback, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Category, CatalogData, LinkItem } from '../../types';
import { CATALOG_QUERY_KEY, useCatalogQuery } from '../hooks/useCatalogQuery';
import * as linksApi from '../api/links';
import { replaceNavigation } from '../api/catalog';
import { ApiError } from '../api/client';
import { compareLinkOrder, comparePinnedLinks } from '../utils/linkSort';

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

function applyLinkPatches(
  links: LinkItem[],
  items: Array<Partial<LinkItem> & { id: string }>,
): LinkItem[] {
  const map = new Map(items.map((item) => [item.id, item]));
  return links.map((link) => {
    const next = map.get(link.id);
    return next ? { ...link, ...next } : link;
  });
}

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

  const reorderQueueRef = useRef<Promise<void>>(Promise.resolve());
  const reorderStateRef = useRef({
    pending: 0,
    baseline: null as Map<string, LinkItem> | null,
    failedIds: new Set<string>(),
  });

  const reorderLinks = useCallback(
    (items: Array<Partial<LinkItem> & { id: string }>) => {
      const state = reorderStateRef.current;
      if (state.pending === 0) {
        const catalog = queryClient.getQueryData<CatalogData>(CATALOG_QUERY_KEY);
        state.baseline = catalog?.links
          ? new Map(catalog.links.map((link) => [link.id, { ...link }]))
          : null;
        state.failedIds = new Set();
      }
      state.pending += 1;

      patchCatalog((catalog) => ({
        ...catalog,
        links: applyLinkPatches(catalog.links, items),
      }));

      const request = reorderQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          try {
            await linksApi.reorderLinks(items);
            if (state.baseline) {
              for (const item of items) {
                const previous = state.baseline.get(item.id);
                if (previous) state.baseline.set(item.id, { ...previous, ...item });
              }
            }
          } catch (error) {
            for (const item of items) state.failedIds.add(item.id);
            throw error;
          }
        });
      reorderQueueRef.current = request.then(() => undefined, () => undefined);

      return withSyncStatus(async () => {
        try {
          await request;
        } finally {
          state.pending -= 1;
          if (state.pending === 0) {
            if (state.baseline && state.failedIds.size > 0) {
              const baseline = state.baseline;
              const failedIds = state.failedIds;
              patchCatalog((catalog) => ({
                ...catalog,
                links: catalog.links.map((link) => {
                  if (!failedIds.has(link.id)) return link;
                  return baseline.get(link.id) ?? link;
                }),
              }));
            }
            state.baseline = null;
            state.failedIds = new Set();
          }
        }
      });
    },
    [patchCatalog, queryClient, withSyncStatus],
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
    () => links.filter((link) => link.pinned).sort(comparePinnedLinks),
    [links],
  );

  const getLinksByCategory = useCallback(
    (categoryId: string) =>
      links.filter((link) => link.categoryId === categoryId).sort(compareLinkOrder),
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
