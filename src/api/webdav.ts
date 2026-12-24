import { apiPost } from './client';
import type { WebDavConfig } from '../../types';

export function runWebdav(payload: {
  operation: 'check' | 'upload' | 'download';
  config: Pick<WebDavConfig, 'url' | 'username' | 'enabled'>;
  payload?: unknown;
}) {
  return apiPost<any>('/api/webdav', payload);
}
