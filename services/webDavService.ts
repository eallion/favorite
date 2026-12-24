import { Category, LinkItem, WebDavConfig, SearchConfig, AIConfig } from '../types';
import { runWebdav } from '../src/api/webdav';

export interface BackupPayload {
  links: LinkItem[];
  categories: Category[];
  searchConfig?: SearchConfig;
  aiConfig?: AIConfig;
  config?: Record<string, unknown> | null;
  uploadedIcons?: Array<{ key: string; platform: 'edgeone' | 'cloudflare'; data: string }>;
  includeIcons?: boolean;
  version?: string;
  createdAt?: string;
}

export const checkWebDavConnection = async (config: WebDavConfig): Promise<boolean> => {
  if (!config.url || !config.username) return false;
  try {
    const result = await runWebdav({
      operation: 'check',
      config: { url: config.url, username: config.username, enabled: config.enabled },
    });
    return result?.success === true;
  } catch (error) {
    console.error('WebDAV check failed:', error);
    return false;
  }
};

export const uploadBackup = async (
  config: WebDavConfig,
  data: BackupPayload,
): Promise<boolean> => {
  try {
    const result = await runWebdav({
      operation: 'upload',
      config: { url: config.url, username: config.username, enabled: config.enabled },
      payload: data,
    });
    return result?.success === true;
  } catch (error) {
    console.error('WebDAV upload failed:', error);
    return false;
  }
};

export const downloadBackup = async (config: WebDavConfig): Promise<BackupPayload | null> => {
  try {
    const result = await runWebdav({
      operation: 'download',
      config: { url: config.url, username: config.username, enabled: config.enabled },
    });
    if (result && Array.isArray(result.links) && Array.isArray(result.categories)) {
      return result as BackupPayload;
    }
    return null;
  } catch (error) {
    console.error('WebDAV download failed:', error);
    return null;
  }
};
