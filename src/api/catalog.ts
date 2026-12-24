import { ApiError, apiRequest } from './client';
import type { CatalogData } from '../../types';

const ETAG_KEY = 'favorite_catalog_etag';
const DATA_KEY = 'favorite_catalog_etag_data';

export interface CatalogFetchResult {
  notModified: boolean;
  data: CatalogData | null;
  etag: string | null;
}

export function getStoredCatalogEtag(): string | null {
  try {
    return localStorage.getItem(ETAG_KEY);
  } catch {
    return null;
  }
}

function storeEtag(etag: string | null): void {
  try {
    if (etag) localStorage.setItem(ETAG_KEY, etag);
    else localStorage.removeItem(ETAG_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function fetchCatalog(preferredEtag?: string | null): Promise<CatalogFetchResult> {
  const etag = preferredEtag ?? getStoredCatalogEtag();
  let response: Response;
  try {
    response = await fetch('/api/catalog', {
      method: 'GET',
      credentials: 'include',
      headers: etag ? { 'If-None-Match': etag } : {},
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '网络连接失败，请稍后重试');
  }
  if (response.status === 304) {
    return { notModified: true, data: null, etag };
  }
  if (!response.ok) {
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    throw new ApiError(
      response.status,
      String(payload?.code || `HTTP_${response.status}`),
      String(payload?.error || '加载目录失败'),
    );
  }
  const data = (await response.json()) as CatalogData;
  const nextEtag = response.headers.get('etag');
  storeEtag(nextEtag);
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify({ etag: nextEtag, data }));
  } catch {
    // ignore quota errors
  }
  return { notModified: false, data, etag: nextEtag };
}

export function readPersistedCatalogSnapshot(): CatalogData | null {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.data || null;
  } catch {
    return null;
  }
}

export function clearCatalogEtag(): void {
  storeEtag(null);
}

export function clearLocalCatalogCache(): void {
  try {
    localStorage.removeItem(ETAG_KEY);
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem('favorite_query_cache');
  } catch {
    // ignore storage errors
  }
}

export async function replaceNavigation(links: unknown[], categories: unknown[]) {
  return apiRequest<{ success: boolean; links: number; categories: number }>('/api/navigation/replace', {
    method: 'POST',
    body: { links, categories },
  });
}
