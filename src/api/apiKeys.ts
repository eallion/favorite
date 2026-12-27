import { apiDelete, apiGet, apiPost } from './client';
import type { ApiKeyPermissions, ApiKeySummary } from '../../types';

export function listApiKeys() {
  return apiGet<{ keys: ApiKeySummary[] }>('/api/api-keys');
}

export function createApiKey(payload: { name: string; permissions: ApiKeyPermissions }) {
  return apiPost<{ key: ApiKeySummary; secret: string }>('/api/api-keys', payload);
}

export function deleteApiKey(id: string) {
  return apiDelete<{ success: boolean }>(`/api/api-keys/${encodeURIComponent(id)}`);
}
