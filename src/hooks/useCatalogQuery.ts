import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CatalogData } from '../../types';
import {
  clearCatalogEtag,
  fetchCatalog,
  getStoredCatalogEtag,
  readPersistedCatalogSnapshot,
} from '../api/catalog';

export const CATALOG_QUERY_KEY = ['catalog'] as const;

export function useCatalogQuery() {
  const client = useQueryClient();
  return useQuery<CatalogData>({
    queryKey: CATALOG_QUERY_KEY,
    queryFn: async () => {
      const previous = client.getQueryData<CatalogData>(CATALOG_QUERY_KEY) || readPersistedCatalogSnapshot() || undefined;
      let etag = previous ? getStoredCatalogEtag() : null;
      if (!previous && etag) {
        clearCatalogEtag();
        etag = null;
      }
      let result = await fetchCatalog(etag);
      if (result.notModified) {
        if (previous) return previous;
        clearCatalogEtag();
        result = await fetchCatalog(null);
      }
      if (!result.data) throw new Error('目录数据为空');
      return result.data;
    },
    initialData: () => readPersistedCatalogSnapshot() || undefined,
    initialDataUpdatedAt: 0,
    staleTime: 30_000,
    gcTime: 7 * 24 * 60 * 60 * 1000,
  });
}

export function useUpdateCatalogCache() {
  const client = useQueryClient();
  return (updater: (old: CatalogData | undefined) => CatalogData | undefined) => {
    client.setQueryData<CatalogData>(CATALOG_QUERY_KEY, (old) => updater(old));
  };
}
