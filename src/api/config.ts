import { apiGet, apiPut } from './client';
import type { CatalogData } from '../../types';

export function fetchConfig() {
  return apiGet<{ settings: CatalogData['settings'] }>('/api/config');
}

export function saveConfig(settings: Record<string, unknown>) {
  return apiPut<{ success: boolean; settings: CatalogData['settings'] }>('/api/config', settings);
}
