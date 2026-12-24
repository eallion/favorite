import { apiDelete, apiPatch, apiPost } from './client';
import type { LinkItem } from '../../types';

export interface LinkPayload {
  title: string;
  url: string;
  description?: string;
  icon?: string;
  categoryId: string;
  pinned?: boolean;
  pinnedOrder?: number | null;
  order?: number;
  weight?: number;
  iconType?: string;
  iconConfig?: Record<string, unknown>;
  customIconUrl?: string;
  edgeoneBlobUrl?: string;
  cloudflareR2Url?: string;
  hidden?: boolean;
}

export function createLink(payload: LinkPayload) {
  return apiPost<{ link: LinkItem }>('/api/links', payload);
}

export function updateLink(id: string, payload: Partial<LinkPayload>) {
  return apiPatch<{ link: LinkItem }>(`/api/links/${encodeURIComponent(id)}`, payload);
}

export function deleteLink(id: string) {
  return apiDelete<{ success: boolean }>(`/api/links/${encodeURIComponent(id)}`);
}

export function batchDeleteLinks(ids: string[]) {
  return apiPost<{ success: boolean; deleted: number }>('/api/links/batch-delete', { ids });
}

export function reorderLinks(items: Array<Partial<LinkItem> & { id: string }>) {
  return apiPost<{ success: boolean }>('/api/links/reorder', {
    items: items.map((item) => {
      const payload: Record<string, unknown> = { id: item.id };
      if (item.order !== undefined) payload.order = item.order;
      if (item.weight !== undefined) payload.weight = item.weight;
      if (item.pinned !== undefined) payload.pinned = item.pinned;
      if (item.pinnedOrder !== undefined) payload.pinnedOrder = item.pinnedOrder;
      return payload;
    }),
  });
}
