import type { BlobBackupConfig } from '../types';
import { runBlobBackup } from '../src/api/blobBackup';
import type { BackupPayload } from './webDavService';

export interface BlobBackupVersion {
  id: string;
  key?: string;
  createdAt?: string | null;
  size?: number;
  includeIcons?: boolean;
  linkCount?: number;
  categoryCount?: number;
  iconCount?: number;
  legacy?: boolean;
}

const requestConfig = (config: BlobBackupConfig) => ({
  storeName: config.storeName.trim(),
  enabled: config.enabled,
});

export const checkBlobBackupConnection = async (config: BlobBackupConfig): Promise<boolean> => {
  if (!config.storeName.trim()) return false;
  try {
    const result = await runBlobBackup({
      operation: 'check',
      config: requestConfig(config),
    });
    return result?.success === true;
  } catch (error) {
    console.error('Blob backup check failed:', error);
    return false;
  }
};

export const listBlobBackups = async (
  config: BlobBackupConfig,
): Promise<BlobBackupVersion[] | null> => {
  if (!config.storeName.trim()) return [];
  try {
    const result = await runBlobBackup({
      operation: 'list',
      config: requestConfig(config),
    });
    return Array.isArray(result?.versions) ? result.versions : [];
  } catch (error) {
    console.error('Blob backup list failed:', error);
    return null;
  }
};

export const uploadBlobBackup = async (
  config: BlobBackupConfig,
  data: BackupPayload,
): Promise<boolean> => {
  try {
    const result = await runBlobBackup({
      operation: 'upload',
      config: requestConfig(config),
      includeIcons: config.includeIcons !== false,
      payload: data,
    });
    return result?.success === true;
  } catch (error) {
    console.error('Blob backup upload failed:', error);
    return false;
  }
};

export const downloadBlobBackup = async (
  config: BlobBackupConfig,
  versionId?: string,
): Promise<BackupPayload | null> => {
  try {
    const result = await runBlobBackup({
      operation: 'download',
      config: requestConfig(config),
      ...(versionId ? { versionId } : {}),
    });
    if (result && Array.isArray(result.links) && Array.isArray(result.categories)) {
      return result as BackupPayload;
    }
    return null;
  } catch (error) {
    console.error('Blob backup download failed:', error);
    return null;
  }
};

export const deleteBlobBackup = async (
  config: BlobBackupConfig,
  versionId: string,
): Promise<boolean> => {
  try {
    const result = await runBlobBackup({
      operation: 'delete',
      config: requestConfig(config),
      versionId,
    });
    return result?.success === true;
  } catch (error) {
    console.error('Blob backup delete failed:', error);
    return false;
  }
};
