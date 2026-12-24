import React, { useState, useEffect, useRef } from 'react';
import { X, Cloud, Download, Upload, CheckCircle2, AlertCircle, RefreshCw, Save, FolderUp, Trash2, History } from 'lucide-react';
import { Category, LinkItem, WebDavConfig, BlobBackupConfig, SearchConfig, AIConfig } from '../types';
import { checkWebDavConnection, uploadBackup, downloadBackup, type BackupPayload } from '../services/webDavService';
import { checkBlobBackupConnection, uploadBlobBackup, downloadBlobBackup, listBlobBackups, deleteBlobBackup, type BlobBackupVersion } from '../services/blobBackupService';
import { generateBookmarkHtml, downloadHtmlFile } from '../services/exportService';
import { uploadIconFile } from '../src/api/icons';
import ImportModal from './ImportModal';
import { useConfirm } from './ConfirmDialog';
import { fetchConfig } from '../src/api/config';
import { toast } from './Toast';

function formatBytes(bytes?: number) {
  if (!Number.isFinite(bytes) || !bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function formatBackupTime(value?: string | null) {
  if (!value) return '未知时间';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  links: LinkItem[];
  categories: Category[];
  onRestore: (links: LinkItem[], categories: Category[]) => void | Promise<void>;
  webDavConfig: WebDavConfig;
  onSaveWebDavConfig: (config: WebDavConfig) => void | Promise<void>;
  blobBackupConfig: BlobBackupConfig;
  onSaveBlobBackupConfig: (config: BlobBackupConfig) => void | Promise<void>;
  searchConfig: SearchConfig;
  onRestoreSearchConfig: (searchConfig: SearchConfig) => void | Promise<void>;
  aiConfig: AIConfig;
  onRestoreAIConfig: (aiConfig: AIConfig) => void | Promise<void>;
  onRestoreConfig?: (config: Record<string, unknown>) => void | Promise<void>;
  onImport?: (links: LinkItem[], categories: Category[]) => void | Promise<void>;
  embedded?: boolean;
}

const BackupModal: React.FC<BackupModalProps> = ({ 
  isOpen, onClose, links, categories, onRestore, webDavConfig, onSaveWebDavConfig, blobBackupConfig, onSaveBlobBackupConfig, searchConfig, onRestoreSearchConfig, aiConfig, onRestoreAIConfig, onRestoreConfig, onImport, embedded = false,
}) => {
  const confirm = useConfirm();
  const [config, setConfig] = useState<WebDavConfig>(webDavConfig);
  const [blobConfig, setBlobConfig] = useState<BlobBackupConfig>(blobBackupConfig);
  const [isBlobTesting, setIsBlobTesting] = useState(false);
  const [blobTestResult, setBlobTestResult] = useState<'success' | 'fail' | null>(null);
  const [blobSyncStatus, setBlobSyncStatus] = useState<'idle' | 'uploading' | 'downloading' | 'success' | 'error'>('idle');
  const [blobStatusMsg, setBlobStatusMsg] = useState('');
  const [blobVersions, setBlobVersions] = useState<BlobBackupVersion[]>([]);
  const [loadingBlobVersions, setLoadingBlobVersions] = useState(false);
  const [blobVersionsError, setBlobVersionsError] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'fail' | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'uploading' | 'downloading' | 'success' | 'error'>('idle');
  const [statusMsg, setStatusMsg] = useState('');
  const [importStatus, setImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [importMsg, setImportMsg] = useState('');
  const [pendingImport, setPendingImport] = useState<{ file: File; type: 'html' | 'links' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const htmlFileInputRef = useRef<HTMLInputElement>(null);
  const linksFileInputRef = useRef<HTMLInputElement>(null);

  const refreshBlobVersions = async (targetConfig: BlobBackupConfig = blobConfig) => {
    if (!targetConfig.storeName.trim()) {
      setBlobVersions([]);
      setBlobVersionsError('');
      return;
    }
    setLoadingBlobVersions(true);
    setBlobVersionsError('');
    const versions = await listBlobBackups(targetConfig);
    if (versions === null) {
      setBlobVersions([]);
      setBlobVersionsError('读取备份列表失败，请检查存储名称或权限。');
    } else {
      setBlobVersions(versions);
    }
    setLoadingBlobVersions(false);
  };

  useEffect(() => {
    if(isOpen) {
        setConfig(webDavConfig);
        setBlobConfig(blobBackupConfig);
        setTestResult(null);
        setBlobTestResult(null);
        setSyncStatus('idle');
        setBlobSyncStatus('idle');
        setBlobStatusMsg('');
        setBlobVersions([]);
        setBlobVersionsError('');
        setImportStatus('idle');
        setImportMsg('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) setConfig(webDavConfig);
  }, [isOpen, webDavConfig]);

  useEffect(() => {
    if (isOpen) setBlobConfig(blobBackupConfig);
  }, [isOpen, blobBackupConfig]);

  useEffect(() => {
    if (!isOpen) return;
    if (!blobBackupConfig.enabled || !blobBackupConfig.storeName.trim()) {
      setBlobVersions([]);
      setBlobVersionsError('');
      return;
    }
    void refreshBlobVersions(blobBackupConfig);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, blobBackupConfig.enabled, blobBackupConfig.storeName]);

  const fetchIconsAsBase64 = async (linksList: LinkItem[], onProgress?: (current: number, total: number) => void) => {
    const uploadedIcons: Array<{ key: string, platform: 'edgeone' | 'cloudflare', data: string }> = [];
    
    const iconUrls = new Set<string>();
    linksList.forEach(l => {
      if (l.edgeoneBlobUrl && l.edgeoneBlobUrl.startsWith('/api/favicon?key=')) {
        iconUrls.add(l.edgeoneBlobUrl);
      }
      if (l.cloudflareR2Url && l.cloudflareR2Url.startsWith('/api/favicon?key=')) {
        iconUrls.add(l.cloudflareR2Url);
      }
      if (l.icon && l.icon.startsWith('/api/favicon?key=')) {
        iconUrls.add(l.icon);
      }
    });

    const total = iconUrls.size;
    let current = 0;

    for (const iconUrl of iconUrls) {
      current++;
      if (onProgress) onProgress(current, total);
      
      try {
        const urlObj = new URL(iconUrl, window.location.origin);
        const key = urlObj.searchParams.get('key');
        if (!key) continue;

        const res = await fetch(iconUrl);
        if (!res.ok) continue;

        const blob = await res.blob();
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });

        let platform: 'edgeone' | 'cloudflare' = 'edgeone';
        const matchingLink = linksList.find(l => l.cloudflareR2Url === iconUrl || (l.icon === iconUrl && l.iconType === 'upload-cloudflare'));
        if (matchingLink) {
          platform = 'cloudflare';
        }

        uploadedIcons.push({
          key,
          platform,
          data: base64
        });
      } catch (e) {
        console.error(`Failed to export icon: ${iconUrl}`, e);
      }
    }

    return uploadedIcons;
  };

  const restoreUploadedIcons = async (
    uploadedIcons: Array<{ key: string, platform: 'edgeone' | 'cloudflare', data: string }>,
    linksList: LinkItem[],
    onProgress?: (current: number, total: number) => void
  ) => {
    const updatedLinks = [...linksList];
    const total = uploadedIcons.length;
    let current = 0;

    for (const icon of uploadedIcons) {
      current++;
      if (onProgress) onProgress(current, total);

      try {
        const res = await fetch(icon.data);
        const blob = await res.blob();
        const filename = icon.key.split('/').pop() || 'icon.png';
        const file = new File([blob], filename, { type: blob.type });

        const categoryName = icon.key.split('/')[0] || 'common';
        const result = await uploadIconFile(file, categoryName);
        if (result?.url) {
          const oldUrl = `/api/favicon?key=${encodeURIComponent(icon.key)}`;
          const rawOldUrl = `/api/favicon?key=${icon.key}`;
          const newUrl = result.url;
          updatedLinks.forEach(l => {
            if (l.icon === oldUrl || l.icon === rawOldUrl) l.icon = newUrl;
            if (l.edgeoneBlobUrl === oldUrl || l.edgeoneBlobUrl === rawOldUrl) l.edgeoneBlobUrl = newUrl;
            if (l.cloudflareR2Url === oldUrl || l.cloudflareR2Url === rawOldUrl) l.cloudflareR2Url = newUrl;
          });
        }
      } catch (e) {
        console.error(`Failed to restore icon: ${icon.key}`, e);
      }
    }

    return updatedLinks;
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    const success = await checkWebDavConnection(config);
    setTestResult(success ? 'success' : 'fail');
    setIsTesting(false);
  };

  const handleSaveConfig = async () => {
    try {
      await onSaveWebDavConfig(config);
      if (config.enabled) {
        await handleTestConnection();
      }
    } catch (error: any) {
      setTestResult('fail');
    }
  };

  const buildBackupPayload = async (
    onProgress?: (current: number, total: number) => void,
    includeIcons = true,
  ): Promise<BackupPayload> => {
    const uploadedIcons = includeIcons ? await fetchIconsAsBase64(links, onProgress) : [];
    let appConfig = null;
    try {
      const data = await fetchConfig();
      appConfig = data?.settings ?? null;
    } catch (e) { /* ignore */ }
    return { links, categories, searchConfig, aiConfig, config: appConfig, uploadedIcons, includeIcons };
  };

  const restoreBackupPayload = async (
    data: BackupPayload,
    onProgress?: (current: number, total: number) => void,
  ) => {
    let finalLinks = data.links;
    if (data.uploadedIcons && Array.isArray(data.uploadedIcons) && data.uploadedIcons.length > 0) {
      finalLinks = await restoreUploadedIcons(data.uploadedIcons, data.links, onProgress);
    }
    await onRestore(finalLinks, data.categories);
    if (data.config && onRestoreConfig) {
      await onRestoreConfig(data.config);
    } else {
      if (data.searchConfig) await onRestoreSearchConfig(data.searchConfig);
      if (data.aiConfig) await onRestoreAIConfig(data.aiConfig);
    }
  };

  const handleBackupToCloud = async () => {
    setSyncStatus('uploading');
    setStatusMsg('正在打包本地图标并上传...');
    const payload = await buildBackupPayload((curr, tot) => {
      setStatusMsg(`正在打包本地图标 (${curr}/${tot})...`);
    });
    setStatusMsg('正在上传到云端...');
    const success = await uploadBackup(config, payload);
    if (success) {
        setSyncStatus('success');
        setStatusMsg('备份成功！');
    } else {
        setSyncStatus('error');
        setStatusMsg('上传失败，请检查配置或网络。');
    }
  };

  const handleRestoreFromCloud = async () => {
    const okRestore = await confirm({
      title: '从 WebDAV 恢复',
      description: '确定要从 WebDAV 恢复吗？这将覆盖当前的线上数据。',
      confirmText: '恢复',
      danger: true,
    });
    if (!okRestore) return;
    
    setSyncStatus('downloading');
    setStatusMsg('正在下载...');
    const data = await downloadBackup(config);
    
    if (data) {
        try {
          await restoreBackupPayload(data, (curr, tot) => {
            setStatusMsg(`正在还原图标 (${curr}/${tot})...`);
          });
          setSyncStatus('success');
          setStatusMsg('恢复成功！');
        } catch (error: any) {
          setSyncStatus('error');
          setStatusMsg(error?.message || '恢复失败，请检查数据或网络。');
        }
    } else {
        setSyncStatus('error');
        setStatusMsg('下载失败或文件格式错误。');
    }
  };

  const handleTestBlobConnection = async () => {
    setIsBlobTesting(true);
    setBlobTestResult(null);
    const success = await checkBlobBackupConnection(blobConfig);
    setBlobTestResult(success ? 'success' : 'fail');
    setIsBlobTesting(false);
  };

  const handleSaveBlobConfig = async () => {
    const storeName = blobConfig.storeName.trim();
    if (!storeName) {
      toast.error('请填写 EdgeOne 存储名称');
      return;
    }
    if (storeName === 'favicons') {
      toast.error('备份存储不能使用当前图标存储 favicons');
      return;
    }
    try {
      const nextConfig = { ...blobConfig, storeName, includeIcons: blobConfig.includeIcons !== false };
      await onSaveBlobBackupConfig(nextConfig);
      if (nextConfig.enabled) {
        await handleTestBlobConnection();
        await refreshBlobVersions(nextConfig);
      } else {
        setBlobVersions([]);
      }
    } catch (error: any) {
      setBlobTestResult('fail');
    }
  };

  const handleBackupToBlob = async () => {
    const includeIcons = blobConfig.includeIcons !== false;
    setBlobSyncStatus('uploading');
    setBlobStatusMsg(includeIcons ? '正在打包本地图标并上传...' : '正在打包数据并上传...');
    const payload = await buildBackupPayload((curr, tot) => {
      setBlobStatusMsg(`正在打包本地图标 (${curr}/${tot})...`);
    }, includeIcons);
    setBlobStatusMsg('正在上传到 EdgeOne 存储...');
    const success = await uploadBlobBackup(blobConfig, payload);
    if (success) {
      setBlobSyncStatus('success');
      setBlobStatusMsg('备份成功！');
      await refreshBlobVersions(blobConfig);
    } else {
      setBlobSyncStatus('error');
      setBlobStatusMsg('上传失败，请检查存储名称或权限。');
    }
  };

  const handleRestoreFromBlob = async (versionId?: string) => {
    const okRestore = await confirm({
      title: '从 EdgeOne 存储恢复',
      description: versionId
        ? `确定要恢复备份版本 ${versionId} 吗？这将覆盖当前的线上数据。`
        : '确定要从 EdgeOne Makers 存储恢复最新备份吗？这将覆盖当前的线上数据。',
      confirmText: '恢复',
      danger: true,
    });
    if (!okRestore) return;

    setBlobSyncStatus('downloading');
    setBlobStatusMsg('正在下载...');
    const data = await downloadBlobBackup(blobConfig, versionId);
    if (data) {
      try {
        await restoreBackupPayload(data, (curr, tot) => {
          setBlobStatusMsg(`正在还原图标 (${curr}/${tot})...`);
        });
        setBlobSyncStatus('success');
        setBlobStatusMsg('恢复成功！');
      } catch (error: any) {
        setBlobSyncStatus('error');
        setBlobStatusMsg(error?.message || '恢复失败，请检查数据或网络。');
      }
    } else {
      setBlobSyncStatus('error');
      setBlobStatusMsg('下载失败或文件格式错误。');
    }
  };

  const handleDeleteBlobVersion = async (version: BlobBackupVersion) => {
    const okDelete = await confirm({
      title: '删除 EdgeOne 备份版本',
      description: `确定要删除备份版本 ${version.id} 吗？删除后无法恢复。`,
      confirmText: '删除',
      danger: true,
    });
    if (!okDelete) return;
    const success = await deleteBlobBackup(blobConfig, version.id);
    if (success) {
      toast.success('备份版本已删除');
      await refreshBlobVersions(blobConfig);
    } else {
      toast.error('删除备份版本失败');
    }
  };

  const handleExportHtml = () => {
    const html = generateBookmarkHtml(links, categories);
    const dateStr = new Date().toISOString().split('T')[0];
    downloadHtmlFile(html, `bookmarks_${dateStr}.html`);
  };

  const handleExportLinksJson = () => {
    const blob = new Blob([JSON.stringify({ links }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'favorite_links.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setImportStatus('success');
    setImportMsg('链接 JSON 导出成功。');
  };

  const handleHtmlFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) setPendingImport({ file, type: 'html' });
    event.target.value = '';
  };

  const handleLinksFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) setPendingImport({ file, type: 'links' });
    event.target.value = '';
  };

  const handleExportJson = async () => {
    setImportStatus('idle');
    setImportMsg('正在读取并打包本地图标...');
    
    const uploadedIcons = await fetchIconsAsBase64(links, (curr, tot) => {
      setImportMsg(`正在读取本地图标 (${curr}/${tot})...`);
    });

    // 也获取 config key 以备份所有设置
    let appConfig = null;
    try {
      const data = await fetchConfig();
      appConfig = data?.settings ?? null;
    } catch (e) { /* ignore */ }

    const data = { links, categories, searchConfig, aiConfig, config: appConfig, uploadedIcons };
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'favorite_backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    setImportStatus('success');
    setImportMsg('本地备份导出成功，已包含所有自定义图标文件！');
  };

  const handleImportJson = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);

        // 验证备份文件基本结构
        if (!Array.isArray(data.links) || !Array.isArray(data.categories)) {
          setImportStatus('error');
          setImportMsg('无效的备份文件：缺少 links 或 categories 数据。');
          return;
        }

        const okImport = await confirm({
          title: '导入备份',
          description: `将导入 ${data.links.length} 个链接和 ${data.categories.length} 个分类，并覆盖当前线上数据。`,
          confirmText: '导入',
          danger: true,
        });
        if (!okImport) {
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        setImportStatus('idle');
        setImportMsg('正在准备导入...');
        await restoreBackupPayload(data, (curr, tot) => {
          setImportMsg(`正在还原图标 (${curr}/${tot})...`);
        });
        setImportStatus('success');
        setImportMsg(`导入成功！已恢复 ${data.links.length} 个链接、${data.categories.length} 个分类以及关联的自定义图标。`);
      } catch (err) {
        setImportStatus('error');
        setImportMsg('解析备份文件失败，请确认文件格式正确。');
      }

      // 重置 file input
      if (fileInputRef.current) fileInputRef.current.value = '';
    };

    reader.readAsText(file);
  };

  if (!isOpen) return null;

  return (
    <div className={embedded ? '' : "fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"}>
      <div className={embedded ? '' : "bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 dark:border-slate-700 max-h-[90vh] flex flex-col"}>
        {!embedded && (
          <div className="flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold dark:text-white flex items-center gap-2">
              <Cloud className="text-blue-500" /> 备份与恢复
            </h3>
            <button onClick={onClose} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors">
              <X className="w-5 h-5 dark:text-slate-400" />
            </button>
          </div>
        )}

        <div className={embedded ? 'p-0 space-y-6' : 'flex-1 overflow-y-auto p-6 space-y-8'}>
            
            {/* Section 1: WebDAV Configuration */}
            <section className="space-y-4">
                <div className="flex items-center justify-between">
                    <h4 className="font-medium text-slate-800 dark:text-slate-200">WebDAV 设置 (坚果云/<a href="https://infini-cloud.net/en/modules/mypage/usage/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:text-blue-600 underline">InfiniCloud</a>等)</h4>
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input 
                            type="checkbox" 
                            checked={config.enabled}
                            onChange={(e) => setConfig({...config, enabled: e.target.checked})}
                            className="rounded text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-sm text-slate-600 dark:text-slate-400">启用 WebDAV</span>
                    </label>
                </div>

                <div className={`space-y-3 transition-opacity ${!config.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">服务器地址 (URL)</label>
                        <input 
                            type="text" 
                            value={config.url}
                            onChange={(e) => setConfig({...config, url: e.target.value})}
                            placeholder="https://dav.jianguoyun.com/dav/"
                            className="w-full p-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">用户名</label>
                            <input 
                                type="text" 
                                value={config.username}
                                onChange={(e) => setConfig({...config, username: e.target.value})}
                                className="w-full p-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">应用密码</label>
                            <div className="w-full p-2 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                                由服务端环境变量 WEBDAV_PASSWORD 提供，前端不再保存或传输明文密码
                            </div>
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3 pt-2">
                        <button 
                            onClick={handleTestConnection}
                            disabled={isTesting}
                            className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-md transition-colors"
                        >
                            {isTesting ? '连接中...' : '测试连接'}
                        </button>
                        <button 
                            onClick={handleSaveConfig}
                            className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-md transition-colors flex items-center gap-1"
                        >
                            <Save size={12} /> 保存配置
                        </button>
                        {testResult === 'success' && <span className="text-xs text-green-500 flex items-center gap-1"><CheckCircle2 size={12}/> 连接成功</span>}
                        {testResult === 'fail' && <span className="text-xs text-red-500 flex items-center gap-1"><AlertCircle size={12}/> 连接失败</span>}
                    </div>
                </div>
            </section>

            <hr className="border-slate-200 dark:border-slate-700" />

            {/* Section 2: Sync Actions */}
            <section className="space-y-4">
                <h4 className="font-medium text-slate-800 dark:text-slate-200">云端同步操作</h4>
                <div className="grid grid-cols-2 gap-4">
                    <button 
                        onClick={handleBackupToCloud}
                        disabled={!config.enabled}
                        className="flex flex-col items-center justify-center p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                        <Upload className="w-8 h-8 text-blue-500 mb-2 group-hover:-translate-y-1 transition-transform" />
                        <span className="text-sm font-medium dark:text-white">上传备份到 WebDAV</span>
                        <span className="text-xs text-slate-500 mt-1">覆盖云端数据</span>
                    </button>

                    <button 
                        onClick={handleRestoreFromCloud}
                        disabled={!config.enabled}
                        className="flex flex-col items-center justify-center p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                        <Download className="w-8 h-8 text-purple-500 mb-2 group-hover:-translate-y-1 transition-transform" />
                        <span className="text-sm font-medium dark:text-white">从 WebDAV 恢复</span>
                        <span className="text-xs text-slate-500 mt-1">覆盖本地数据</span>
                    </button>
                </div>
                
                {syncStatus !== 'idle' && (
                    <div className={`text-sm text-center p-2 rounded ${
                        syncStatus === 'success' ? 'bg-green-50 text-green-600 dark:bg-green-900/20' : 
                        syncStatus === 'error' ? 'bg-red-50 text-red-600 dark:bg-red-900/20' : 
                        'bg-blue-50 text-blue-600 dark:bg-blue-900/20'
                    }`}>
                        {statusMsg}
                    </div>
                )}
            </section>

            <hr className="border-slate-200 dark:border-slate-700" />

            {/* Section 3: EdgeOne Makers Blob Backup */}
            <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                    <h4 className="font-medium text-slate-800 dark:text-slate-200">EdgeOne Makers 存储备份</h4>
                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                        <input
                            type="checkbox"
                            checked={blobConfig.enabled}
                            onChange={(e) => setBlobConfig({ ...blobConfig, enabled: e.target.checked })}
                            className="rounded text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-sm text-slate-600 dark:text-slate-400">启用 EdgeOne 存储备份</span>
                    </label>
                </div>

                <div className={`space-y-3 transition-opacity ${!blobConfig.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">存储名称</label>
                        <input
                            type="text"
                            value={blobConfig.storeName}
                            onChange={(e) => setBlobConfig({ ...blobConfig, storeName: e.target.value })}
                            placeholder="favorite-backups"
                            className="w-full p-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <p className="text-xs text-slate-500 mt-1">
                            填写项目中独立的 Blob 存储名称，不能使用当前图标存储 favicons；也可通过环境变量 BLOB_BACKUP_STORE 提供默认值。
                        </p>
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50/60 dark:bg-slate-700/30 p-3">
                        <input
                            type="checkbox"
                            checked={blobConfig.includeIcons !== false}
                            onChange={(e) => setBlobConfig({ ...blobConfig, includeIcons: e.target.checked })}
                            className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                        />
                        <div>
                            <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">备份图标文件</span>
                            <span className="block text-xs text-slate-500 mt-0.5">图标占用空间较大；关闭后仅备份链接、分类与设置，恢复时不会还原图标文件。</span>
                        </div>
                    </label>

                    <div className="flex items-center gap-3 pt-1">
                        <button
                            onClick={handleTestBlobConnection}
                            disabled={isBlobTesting}
                            className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-md transition-colors"
                        >
                            {isBlobTesting ? '连接中...' : '测试连接'}
                        </button>
                        <button
                            onClick={handleSaveBlobConfig}
                            className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-md transition-colors flex items-center gap-1"
                        >
                            <Save size={12} /> 保存配置
                        </button>
                        {blobTestResult === 'success' && <span className="text-xs text-green-500 flex items-center gap-1"><CheckCircle2 size={12}/> 连接成功</span>}
                        {blobTestResult === 'fail' && <span className="text-xs text-red-500 flex items-center gap-1"><AlertCircle size={12}/> 连接失败</span>}
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-2">
                        <button
                            onClick={handleBackupToBlob}
                            disabled={!blobConfig.enabled}
                            className="flex flex-col items-center justify-center p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                        >
                            <Upload className="w-8 h-8 text-blue-500 mb-2 group-hover:-translate-y-1 transition-transform" />
                            <span className="text-sm font-medium dark:text-white">上传备份到 EdgeOne 存储</span>
                            <span className="text-xs text-slate-500 mt-1">创建新的备份版本</span>
                        </button>
                        <button
                            onClick={() => void handleRestoreFromBlob()}
                            disabled={!blobConfig.enabled}
                            className="flex flex-col items-center justify-center p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                        >
                            <Download className="w-8 h-8 text-purple-500 mb-2 group-hover:-translate-y-1 transition-transform" />
                            <span className="text-sm font-medium dark:text-white">从 EdgeOne 存储恢复</span>
                            <span className="text-xs text-slate-500 mt-1">恢复最新版本</span>
                        </button>
                    </div>

                    {blobSyncStatus !== 'idle' && (
                        <div className={`text-sm text-center p-2 rounded ${
                            blobSyncStatus === 'success' ? 'bg-green-50 text-green-600 dark:bg-green-900/20' :
                            blobSyncStatus === 'error' ? 'bg-red-50 text-red-600 dark:bg-red-900/20' :
                            'bg-blue-50 text-blue-600 dark:bg-blue-900/20'
                        }`}>
                            {blobStatusMsg}
                        </div>
                    )}

                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                                <History size={13} /> 备份版本
                            </span>
                            <button
                                type="button"
                                onClick={() => void refreshBlobVersions(blobConfig)}
                                disabled={loadingBlobVersions}
                                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-blue-500 rounded transition-colors disabled:opacity-50"
                            >
                                <RefreshCw size={12} className={loadingBlobVersions ? 'animate-spin' : ''} /> 刷新
                            </button>
                        </div>
                        {loadingBlobVersions ? (
                            <p className="text-xs text-slate-400">正在读取备份列表...</p>
                        ) : blobVersionsError ? (
                            <p className="text-xs text-red-500">{blobVersionsError}</p>
                        ) : blobVersions.length === 0 ? (
                            <p className="text-xs text-slate-400">暂无备份版本</p>
                        ) : (
                            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                {blobVersions.map((version) => (
                                    <div
                                        key={version.id}
                                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800/60 p-2.5"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                                                {formatBackupTime(version.createdAt)}
                                                {version.legacy && <span className="ml-1 text-[10px] text-amber-500">旧版</span>}
                                            </p>
                                            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                                                {formatBytes(version.size)} · {version.linkCount ?? 0} 条链接 ·{' '}
                                                {version.includeIcons ? `含 ${version.iconCount ?? 0} 个图标` : '不含图标'}
                                            </p>
                                            <p className="text-[10px] font-mono text-slate-400/80 truncate">{version.id}</p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => void handleRestoreFromBlob(version.id)}
                                                className="px-2 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors"
                                            >
                                                恢复
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => void handleDeleteBlobVersion(version)}
                                                className="p-1 text-slate-400 hover:text-red-500 rounded transition-colors"
                                                title="删除备份版本"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            <hr className="border-slate-200 dark:border-slate-700" />

             {/* Section 4: Local Export & Import */}
             <section className="space-y-4">
                <h4 className="font-medium text-slate-800 dark:text-slate-200">本地导出与恢复</h4>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-700/30 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h5 className="text-sm font-medium dark:text-slate-200">导出导入 HTML 书签文件</h5>
                        <p className="text-xs text-slate-500 mt-1">兼容 Chrome, Edge, Firefox 导入格式，保留目录结构</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={handleExportHtml}
                            className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-blue-500 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <Download size={15} /> 导出 HTML
                        </button>
                        <button
                            onClick={() => htmlFileInputRef.current?.click()}
                            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <Upload size={15} /> 导入 HTML
                        </button>
                    </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-700/30 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h5 className="text-sm font-medium dark:text-slate-200">导出导入链接 JSON</h5>
                        <p className="text-xs text-slate-500 mt-1">仅包含链接数据，可导入到指定分类</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={handleExportLinksJson}
                            className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-blue-500 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <Download size={15} /> 导出链接 JSON
                        </button>
                        <button
                            onClick={() => linksFileInputRef.current?.click()}
                            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <Upload size={15} /> 导入链接 JSON
                        </button>
                    </div>
                </div>

                <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h5 className="text-sm font-medium dark:text-slate-200">导出导入全站 JSON</h5>
                        <p className="text-xs text-slate-500 mt-1">包含链接、分类、搜索和 AI 配置，以及自定义图标</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={handleExportJson}
                            className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-blue-500 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <Download size={15} /> 导出全站 JSON
                        </button>
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                        >
                            <FolderUp size={15} /> 导入全站 JSON
                        </button>
                    </div>
                </div>

                <input
                    ref={htmlFileInputRef}
                    type="file"
                    accept=".html,.htm"
                    onChange={handleHtmlFileSelected}
                    className="hidden"
                    id="import-html-input"
                />
                <input
                    ref={linksFileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleLinksFileSelected}
                    className="hidden"
                    id="import-links-input"
                />
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleImportJson}
                    className="hidden"
                    id="import-json-input"
                />

                {importStatus !== 'idle' && (
                    <div className={`text-sm text-center p-2 rounded ${
                        importStatus === 'success' ? 'bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400' : 
                        'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400'
                    }`}>
                        {importMsg}
                    </div>
                )}
             </section>

        </div>
      </div>
      <ImportModal
        isOpen={Boolean(pendingImport)}
        initialFile={pendingImport?.file || null}
        initialType={pendingImport?.type}
        onClose={() => setPendingImport(null)}
        existingLinks={links}
        categories={categories}
        onImport={onImport || onRestore}
        onImportSearchConfig={onRestoreSearchConfig}
        onImportAIConfig={onRestoreAIConfig}
        onImportConfig={onRestoreConfig}
      />
    </div>
  );
};

export default BackupModal;