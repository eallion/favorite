import { apiPost } from './client';
import type { BlobBackupConfig } from '../../types';

export interface BlobBackupRequest {
  operation: 'check' | 'upload' | 'download' | 'list' | 'delete';
  config: Pick<BlobBackupConfig, 'storeName' | 'enabled'>;
  versionId?: string;
  includeIcons?: boolean;
  payload?: unknown;
}

export function runBlobBackup(payload: BlobBackupRequest) {
  return apiPost<any>('/api/blob-backup', payload);
}
