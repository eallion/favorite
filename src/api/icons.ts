import { apiDelete, apiGet, apiPost, apiRequest } from './client';
import type { IconSourceType, LinkItem } from '../../types';

export function uploadIconFile(file: File, categoryName?: string) {
  const form = new FormData();
  form.append('file', file);
  if (categoryName) form.append('categoryName', categoryName);
  return apiRequest<{ success: boolean; url: string; key: string; mime: string }>('/api/upload', {
    method: 'POST',
    body: form,
  });
}

export function uploadIconFromUrl(url: string, categoryName?: string) {
  const form = new FormData();
  form.append('url', url);
  if (categoryName) form.append('categoryName', categoryName);
  return apiRequest<{ success: boolean; url: string; key: string; mime: string }>('/api/upload', {
    method: 'POST',
    body: form,
  });
}

export function fetchIconToBlob(payload: {
  url: string;
  iconType?: string;
  iconConfig?: Record<string, unknown>;
  customIconUrl?: string;
}) {
  return apiPost<{ success: boolean; url: string; key: string; mime: string; source?: string }>(
    '/api/icons/fetch',
    payload,
  );
}

export function requestUploadUrl(filename: string, contentType: string) {
  return apiPost<{ success: boolean; url: string; key: string; expiresAt: number }>('/api/upload/url', {
    filename,
    contentType,
  });
}

export function deleteUpload(key: string) {
  return apiDelete<{ success: boolean }>(`/api/upload?key=${encodeURIComponent(key)}`);
}

export function cacheLinkIcon(id: string) {
  return apiPost<{ success: boolean; link: LinkItem; skipped: string | null; cached?: boolean }>(
    `/api/links/${encodeURIComponent(id)}/cache-icon`,
  );
}

export function cacheIcons(
  linkIds: string[],
  options?: { signal?: AbortSignal; source?: IconSourceType },
) {
  return apiPost<{ results: Array<{ id: string; link?: LinkItem; skipped?: string | null; cached?: boolean; error?: string }> }>(
    '/api/icons/cache',
    { linkIds, ...(options?.source ? { source: options.source } : {}) },
    { signal: options?.signal },
  );
}

export interface IconSourceTestResult {
  source: IconSourceType;
  ok: boolean;
  latencyMs: number;
  message: string;
}

export function testIconSources(sources?: IconSourceType[]) {
  return apiPost<{ results: IconSourceTestResult[] }>(
    '/api/icons/test-sources',
    sources?.length ? { sources } : {},
  );
}

export interface IconStorageStats {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  blobCount: number;
  referencedCount: number;
  orphanCount: number;
  orphanBytes: number;
}

export function fetchIconStorage() {
  return apiGet<IconStorageStats>('/api/icons/storage');
}

export interface StorageCleanupResult {
  success: boolean;
  deletedBlobs: number;
  freedBytes: number;
  deletedCacheRows: number;
  postgres: {
    sessions: number;
    challenges: number;
    attempts: number;
  };
  kv: {
    configured: boolean;
    cleared: number;
  };
  failedBlobs?: Array<{ key: string; error: string }>;
  errors?: string[];
}

export function cleanupStorage(signal?: AbortSignal) {
  return apiPost<StorageCleanupResult>('/api/storage/cleanup', undefined, { signal });
}

export function cleanupIconStorage() {
  return cleanupStorage();
}
