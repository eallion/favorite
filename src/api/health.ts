import { apiPost } from './client';
import type { LinkItem } from '../../types';

export function checkLinkHealth(id: string) {
  return apiPost<{
    result: {
      status: string;
      statusCode: number | null;
      error: string | null;
      healthFailCount?: number;
      hidden?: boolean;
    };
    link: LinkItem;
  }>(`/api/links/${encodeURIComponent(id)}/health-check`);
}

export function checkLinksHealth(linkIds: string[], signal?: AbortSignal) {
  return apiPost<{
    results: Array<{
      id: string;
      status: string;
      statusCode: number | null;
      error: string | null;
      healthFailCount?: number;
      hidden?: boolean;
    }>;
  }>('/api/links/health-check', { linkIds }, { signal });
}
