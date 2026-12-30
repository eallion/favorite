import React, { useState, useRef, useEffect, useMemo } from 'react';
import { X, Upload, FileText, ArrowRight, Check, AlertCircle, FolderInput, ListTree, Database } from 'lucide-react';
import { Category, LinkItem, SearchConfig, AIConfig } from '../types';
import { parseBookmarks } from '../services/bookmarkParser';
import {
  buildFinalLinks,
  diffImportedLinks,
  normalizeImportedUrl,
  remapLinksToCategories,
  resolveImportedCategories,
} from '../services/importUtils';
import { buildCategoryTree, flattenCategoryTree } from '../src/utils/categoryTree';
import { toast } from './Toast';
import { uploadIconFile } from '../src/api/icons';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLinks: LinkItem[];
  categories: Category[];
  onImport: (newLinks: LinkItem[], newCategories: Category[]) => void | Promise<void>;
  onImportSearchConfig?: (searchConfig: SearchConfig) => void | Promise<void>;
  onImportAIConfig?: (aiConfig: AIConfig) => void | Promise<void>;
  onImportConfig?: (config: Record<string, unknown>) => void | Promise<void>;
  embedded?: boolean;
  initialFile?: File | null;
  initialType?: 'html' | 'json' | 'links';
}

const ImportModal: React.FC<ImportModalProps> = ({ 
  isOpen, 
  onClose, 
  existingLinks, 
  categories, 
  onImport,
  onImportSearchConfig,
  onImportAIConfig,
  onImportConfig,
  embedded = false,
  initialFile = null,
  initialType,
}) => {
  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingMsg, setAnalyzingMsg] = useState('正在分析文件...');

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
  
  // Analysis Results
  const [newLinksCount, setNewLinksCount] = useState(0);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [newCategoriesCount, setNewCategoriesCount] = useState(0);

  // Staging Data
  const [parsedLinks, setParsedLinks] = useState<LinkItem[]>([]);
  const [parsedCategories, setParsedCategories] = useState<Category[]>([]);
  const [parsedSearchConfig, setParsedSearchConfig] = useState<SearchConfig | null>(null);
  const [parsedAIConfig, setParsedAIConfig] = useState<AIConfig | null>(null);
  const [parsedConfig, setParsedConfig] = useState<Record<string, unknown> | null>(null);

  // Duplicate Links Handling
  const [duplicateLinks, setDuplicateLinks] = useState<Array<{ newLink: LinkItem; existingLink: LinkItem }>>([]);
  const [duplicateHandlingMode, setDuplicateHandlingMode] = useState<'skip' | 'overwrite' | 'add' | 'merge'>('skip');
  
  // Options
  const [importMode, setImportMode] = useState<'original' | 'merge'>('original');
  const [targetCategoryId, setTargetCategoryId] = useState<string>(() => {
    const topLevelWithoutChildren = categories.find(
      (c) => !c.parentId && !categories.some((child) => child.parentId === c.id),
    );
    if (topLevelWithoutChildren) return topLevelWithoutChildren.id;
    const firstSubCategory = categories.find((c) => c.parentId);
    return firstSubCategory?.id || 'common';
  });
  const [importType, setImportType] = useState<'html' | 'json' | 'links'>('html');
  const [showSubCategories, setShowSubCategories] = useState<boolean>(true);
  const categoryOptions = useMemo(
    () => flattenCategoryTree(buildCategoryTree(categories)),
    [categories],
  );

  useEffect(() => {
    if (!categories.some((c) => c.id === targetCategoryId)) {
      setTargetCategoryId(categories.find((c) => !c.parentId)?.id || 'common');
    }
  }, [categories, targetCategoryId]);

  // 当importType变化时，自动调整importMode
  useEffect(() => {
    if (importType === 'links') {
      // 对于链接导入，默认使用merge模式，允许选择目录
      setImportMode('merge');
    }
  }, [importType]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);
  const linksFileInputRef = useRef<HTMLInputElement>(null);

  // Parse links-only JSON file
  const parseLinksJson = async (file: File): Promise<{ links: LinkItem[] }> => {
    const text = await file.text();
    const data = JSON.parse(text);

    // Validate the structure - only need links array
    if (!data.links || !Array.isArray(data.links)) {
      throw new Error('无效的链接文件格式，文件必须包含 links 数组');
    }

    // Process and validate links
    const processedLinks: LinkItem[] = data.links.map((link: any, index: number) => {
      if (!link || typeof link !== 'object') {
        throw new Error(`第 ${index + 1} 个链接格式无效`);
      }
      const normalizedUrl = normalizeImportedUrl(link.url);
      if (!normalizedUrl) {
        throw new Error(`第 ${index + 1} 个链接缺少有效的 URL`);
      }
      const domain = new URL(normalizedUrl).hostname;

      let iconUrl = typeof link.icon === 'string' ? link.icon.trim() : '';
      let detectedIconType:
        | 'faviconextractor'
        | 'google'
        | 'customurl'
        | 'customapi'
        | 'upload' = 'google';
      let iconConfig: Record<string, unknown> | undefined;

      if (!iconUrl) {
        iconUrl = `/api/favicon?domain=${encodeURIComponent(domain)}&source=google`;
        detectedIconType = 'google';
      } else if (iconUrl.startsWith('/api/favicon?key=')) {
        detectedIconType = 'upload';
      } else if (
        iconUrl.startsWith('/api/favicon') ||
        iconUrl.includes('google.com/s2/favicons') ||
        iconUrl.includes('gstatic.com')
      ) {
        detectedIconType = 'google';
        iconUrl = `/api/favicon?domain=${encodeURIComponent(domain)}&source=google`;
      } else if (iconUrl.includes('faviconextractor.com')) {
        detectedIconType = 'faviconextractor';
        iconUrl = `/api/favicon?domain=${encodeURIComponent(domain)}&source=faviconextractor`;
      } else if (iconUrl.includes('?') && /[?&](url|domain)=/i.test(iconUrl)) {
        detectedIconType = 'customapi';
        try {
          const urlObj = new URL(iconUrl);
          const searchParams = urlObj.searchParams;
          const paramType: 'URL' | 'DOMAIN' =
            searchParams.has('url') || searchParams.has('URL') ? 'URL' : 'DOMAIN';
          iconConfig = {
            iconType: 'customapi',
            customApiUrl: iconUrl.split('?')[0],
            customApiParam: paramType,
          };
        } catch {
          detectedIconType = 'customurl';
          iconConfig = { iconType: 'customurl', customUrl: iconUrl };
        }
      } else {
        detectedIconType = 'customurl';
        iconConfig = { iconType: 'customurl', customUrl: iconUrl };
      }

      const linkItem: LinkItem = {
        id:
          typeof link.id === 'string' && link.id.trim()
            ? link.id.trim()
            : `${Date.now().toString()}${index}`,
        title: (String(link.title || normalizedUrl).trim() || normalizedUrl).slice(0, 300),
        url: normalizedUrl,
        icon: iconUrl,
        description: typeof link.description === 'string' ? link.description : '',
        categoryId:
          typeof link.categoryId === 'string' && link.categoryId.trim()
            ? link.categoryId.trim()
            : 'common',
        pinned: Boolean(link.pinned),
        createdAt: Number.isFinite(Number(link.createdAt)) ? Number(link.createdAt) : Date.now(),
        order: Number.isFinite(Number(link.order)) ? Number(link.order) : 0,
        weight: Number.isFinite(Number(link.weight)) ? Number(link.weight) : 0,
        iconType: detectedIconType,
        hidden: Boolean(link.hidden),
        ...(iconConfig ? { iconConfig } : {}),
      };

      return linkItem;
    });

    return { links: processedLinks };
  };

  // Download links template
  const downloadLinksTemplate = () => {
    const template = {
      links: [
        {
          title: "示例网站",
          url: "https://example.com",
          description: "这是使用默认图标的示例网站（无图标字段，将自动生成）",
          categoryId: "common",
          pinned: false
        },
        {
          title: "GitHub",
          url: "https://github.com",
          description: "代码托管平台 - 使用 Google Favicon API",
          icon: "https://www.google.com/s2/favicons?domain=github.com&sz=64",
          categoryId: "common",
          pinned: true
        },
        {
          title: "Favicon Extractor 示例",
          url: "https://react.dev",
          description: "使用 Favicon Extractor 的示例",
          icon: "https://www.faviconextractor.com/favicon/react.dev?larger=true",
          categoryId: "dev",
          pinned: false
        },
        {
          title: "技术博客",
          url: "https://techblog.example.com",
          description: "使用自定义图片 URL 的示例",
          icon: "https://example.com/icons/blog.png",
          pinned: false
        },
        {
          title: "API 服务 - DOMAIN 参数",
          url: "https://api.example.com",
          description: "使用自定义 API 的示例，检测为 DOMAIN 参数",
          icon: "https://api.example.com/icon?domain=api.example.com",
          categoryId: "common",
          pinned: false
        },
        {
          title: "设计资源 - URL 参数",
          url: "https://design.example.com",
          description: "使用 URL 参数的自定义 API 示例",
          icon: "https://icons.example.com/get?url=https://design.example.com",
          categoryId: "design",
          pinned: false
        },
        {
          title: "另一个 API 示例",
          url: "https://tools.example.com",
          description: "自定义 API 示例 - 参数名大小写不敏感",
          icon: "https://custom-icons.com/api?URL=https://tools.example.com",
          categoryId: "dev",
          pinned: false
        }
      ]
    };

    const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'favorite_links_template.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast.info('链接模板已下载');
  };

  const processedInitialRef = useRef<string | null>(null);

  const processFile = async (selectedFile: File, type: 'html' | 'json' | 'links') => {
    setFile(selectedFile);
    setAnalyzing(true);
    setImportType(type);

    try {
        let result: { links: LinkItem[], categories: Category[], searchConfig?: SearchConfig, aiConfig?: AIConfig, config?: Record<string, unknown> };

        if (type === 'html') {
            setAnalyzingMsg('正在解析 HTML 书签...');
            result = await parseBookmarks(selectedFile);
        } else if (type === 'links') {
            setAnalyzingMsg('正在解析 JSON 链接...');
            const linksResult = await parseLinksJson(selectedFile);
            result = {
                links: linksResult.links,
                categories: [], // Links-only import doesn't include categories
                searchConfig: undefined,
                aiConfig: undefined
            };
        } else {
            setAnalyzingMsg('正在解析 JSON 备份文件...');
            const text = await selectedFile.text();
            const data = JSON.parse(text);

            if (!data.links || !Array.isArray(data.links) || !data.categories || !Array.isArray(data.categories)) {
              throw new Error('Invalid backup file format');
            }

            let finalLinks = data.links;
            if (data.uploadedIcons && Array.isArray(data.uploadedIcons) && data.uploadedIcons.length > 0) {
              setAnalyzingMsg('正在导入并还原备份图标...');
              finalLinks = await restoreUploadedIcons(data.uploadedIcons, data.links, (curr, tot) => {
                setAnalyzingMsg(`正在还原图标 (${curr}/${tot})...`);
              });
            }

            result = {
              links: finalLinks,
              categories: data.categories,
              searchConfig: data.searchConfig,
              aiConfig: data.aiConfig,
              config: data.config
            };
        }
        
        // 2. Diff Logic - Enhanced with duplicate handling
        const { uniqueNewLinks, duplicateLinks: foundDuplicateLinks } = diffImportedLinks(
          result.links,
          existingLinks,
        );

        // 3. Category Diff - keep all imported categories for ID remapping
        const { categoriesToAdd } = resolveImportedCategories(result.categories, categories);

        setParsedLinks(uniqueNewLinks);
        setParsedCategories(result.categories);
        setParsedSearchConfig(result.searchConfig || null);
        setParsedAIConfig(result.aiConfig || null);
        setParsedConfig(result.config || null);
        setNewLinksCount(uniqueNewLinks.length);
        setDuplicateCount(foundDuplicateLinks.length);
        setNewCategoriesCount(categoriesToAdd.length);
        setDuplicateLinks(foundDuplicateLinks);
        
        setStep('preview');
    } catch (error) {
        let errorMessage;
        if (type === 'html') {
            errorMessage = "解析文件失败，请确保是标准的 Chrome HTML 书签文件。";
        } else if (type === 'links') {
            errorMessage = "解析文件失败，请确保是有效的链接 JSON 文件。";
        } else {
            errorMessage = "解析文件失败，请确保是有效的 favorite_backup.json 文件。";
        }
        const detail = error instanceof Error ? error.message : '';
        toast.error(detail ? `${errorMessage}（${detail}）` : errorMessage);
        console.error(error);
    } finally {
        setAnalyzing(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !initialFile || !initialType) return;
    const key = `${initialType}:${initialFile.name}:${initialFile.size}:${initialFile.lastModified}`;
    if (processedInitialRef.current === key) return;
    processedInitialRef.current = key;
    void processFile(initialFile, initialType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialFile, initialType]);

  if (!isOpen) return null;

  const resetState = () => {
    processedInitialRef.current = null;
    setStep('upload');
    setFile(null);
    setParsedLinks([]);
    setParsedCategories([]);
    setParsedSearchConfig(null);
    setParsedAIConfig(null);
    setParsedConfig(null);
    setNewLinksCount(0);
    setDuplicateCount(0);
    setNewCategoriesCount(0);
    setImportType('html');
    setShowSubCategories(true);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'html' | 'json' | 'links') => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    await processFile(selectedFile, type);
  };

  const executeImport = async () => {
      const usedIds = new Set<string>([
        ...existingLinks.map((link) => link.id),
        ...parsedLinks.map((link) => link.id),
      ]);
      let finalLinks = buildFinalLinks(
        parsedLinks,
        duplicateLinks,
        duplicateHandlingMode,
        usedIds,
      );
      let finalCategories: Category[] = [];

      if (importMode === 'merge') {
          // Flatten all new links to the target category
          finalLinks = finalLinks.map(link => ({
              ...link,
              categoryId: targetCategoryId
          }));
          // In merge mode, we do NOT add new categories from the file
          finalCategories = [];
      } else {
          // Keep structure mode: remap imported categories to existing categories by path,
          // and create only the missing ones.
          const { categoriesToAdd, idMap } = resolveImportedCategories(parsedCategories, categories);
          finalLinks = remapLinksToCategories(finalLinks, idMap, categories);
          finalCategories = categoriesToAdd;
      }

      await onImport(finalLinks, finalCategories);

      if (parsedConfig && onImportConfig) {
          await onImportConfig(parsedConfig);
      } else {
          if (parsedSearchConfig && onImportSearchConfig) {
              await onImportSearchConfig(parsedSearchConfig);
          }
          if (parsedAIConfig && onImportAIConfig) {
              await onImportAIConfig(parsedAIConfig);
          }
      }

      handleClose();
  };

  return (
    <div className={embedded ? '' : "fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"}>
      <div className={embedded ? '' : "bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden border border-slate-200 dark:border-slate-700"}>
        
        {/* Header */}
        {!embedded && (
          <div className="flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
            <h3 className="text-lg font-semibold dark:text-white flex items-center gap-2">
              <Upload size={20} className="text-blue-500"/> 导入书签
            </h3>
            <button onClick={handleClose} className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors">
              <X className="w-5 h-5 dark:text-slate-400" />
            </button>
          </div>
        )}

        {/* Content */}
        <div className={embedded ? 'p-0' : 'p-6'}>
            
            {step === 'upload' && (
                <div className="space-y-4">
                    {/* HTML Import Option */}
                    <div className="flex flex-col items-center justify-center space-y-4 py-8 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                         onClick={() => fileInputRef.current?.click()}>
                        <input 
                            type="file" 
                            ref={fileInputRef} 
                            className="hidden" 
                            accept=".html" 
                            onChange={(e) => handleFileChange(e, 'html')} 
                        />
                        
                        {analyzing && importType === 'html' ? (
                            <div className="flex flex-col items-center">
                                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-500 mb-2"></div>
                                <span className="text-slate-500">{analyzingMsg}</span>
                            </div>
                        ) : (
                            <>
                                <div className="p-4 bg-blue-100 dark:bg-blue-900/30 rounded-full text-blue-600 dark:text-blue-400">
                                    <FileText size={32} />
                                </div>
                                <div className="text-center">
                                    <p className="text-sm font-medium dark:text-white">点击选择 HTML 文件</p>
                                    <p className="text-xs text-slate-500 mt-1">支持 Chrome, Edge, Firefox 导出的书签</p>
                                </div>
                            </>
                        )}
                    </div>
                    
                    {/* JSON Import Option */}
                    <div className="flex flex-col items-center justify-center space-y-4 py-8 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                         onClick={() => jsonFileInputRef.current?.click()}>
                        <input 
                            type="file" 
                            ref={jsonFileInputRef} 
                            className="hidden" 
                            accept=".json" 
                            onChange={(e) => handleFileChange(e, 'json')} 
                        />
                        
                        {analyzing && importType === 'json' ? (
                            <div className="flex flex-col items-center">
                                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-green-500 mb-2"></div>
                                <span className="text-slate-500">{analyzingMsg}</span>
                            </div>
                        ) : (
                            <>
                                <div className="p-4 bg-green-100 dark:bg-green-900/30 rounded-full text-green-600 dark:text-green-400">
                                    <Database size={32} />
                                </div>
                                <div className="text-center">
                                    <p className="text-sm font-medium dark:text-white">导入 favorite_backup.json 文件</p>
                                    <p className="text-xs text-slate-500 mt-1">与 WebDAV 备份格式一致，便于数据迁移</p>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Links-only Import Option */}
                    <div className="flex flex-col items-center justify-center space-y-4 py-8 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                         onClick={() => linksFileInputRef.current?.click()}>
                        <input
                            type="file"
                            ref={linksFileInputRef}
                            className="hidden"
                            accept=".json"
                            onChange={(e) => handleFileChange(e, 'links')}
                        />

                        {analyzing && importType === 'links' ? (
                            <div className="flex flex-col items-center">
                                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-purple-500 mb-2"></div>
                                <span className="text-slate-500">{analyzingMsg}</span>
                            </div>
                        ) : (
                            <>
                                <div className="p-4 bg-purple-100 dark:bg-purple-900/30 rounded-full text-purple-600 dark:text-purple-400">
                                    <ListTree size={32} />
                                </div>
                                <div className="text-center">
                                    <p className="text-sm font-medium dark:text-white">导入链接 JSON 文件</p>
                                    <p className="text-xs text-slate-500 mt-1">仅导入链接，可选择目标分类</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        downloadLinksTemplate();
                                    }}
                                    className="text-xs text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 underline"
                                >
                                    下载链接模板
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {step === 'preview' && (
                <div className="space-y-6">
                    {/* Stats */}
                    <div className="grid grid-cols-3 gap-2">
                        <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-lg text-center border border-green-100 dark:border-green-900/30">
                            <div className="text-xl font-bold text-green-600 dark:text-green-400">{newLinksCount}</div>
                            <div className="text-xs text-green-700 dark:text-green-500">新增链接</div>
                        </div>
                        <div className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg text-center border border-slate-200 dark:border-slate-600">
                            <div className="text-xl font-bold text-slate-600 dark:text-slate-400">{duplicateCount}</div>
                            <div className="text-xs text-slate-500">重复跳过</div>
                        </div>
                         <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg text-center border border-purple-100 dark:border-purple-900/30">
                            <div className="text-xl font-bold text-purple-600 dark:text-purple-400">{importMode === 'original' ? newCategoriesCount : 0}</div>
                            <div className="text-xs text-purple-700 dark:text-purple-500">新增分类</div>
                        </div>
                    </div>

                    {/* Duplicate Links Handling Options */}
                    {duplicateCount > 0 && (
                        <div className="space-y-3">
                            <label className="text-sm font-medium dark:text-slate-300 flex items-center gap-2">
                                <Database size={16} />
                                重复链接处理方式
                            </label>

                            <div className="space-y-2">
                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${duplicateHandlingMode === 'skip' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="duplicateMode" className="mt-1" checked={duplicateHandlingMode === 'skip'} onChange={() => setDuplicateHandlingMode('skip')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            跳过重复链接
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">不导入重复的链接，保持现有链接不变。</p>
                                    </div>
                                </label>

                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${duplicateHandlingMode === 'overwrite' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="duplicateMode" className="mt-1" checked={duplicateHandlingMode === 'overwrite'} onChange={() => setDuplicateHandlingMode('overwrite')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            覆盖现有链接
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">用新链接的信息更新现有链接。</p>
                                    </div>
                                </label>

                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${duplicateHandlingMode === 'add' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="duplicateMode" className="mt-1" checked={duplicateHandlingMode === 'add'} onChange={() => setDuplicateHandlingMode('add')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            添加为重复链接
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">将重复链接作为新链接添加，标题会标记为"副本"。</p>
                                    </div>
                                </label>

                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${duplicateHandlingMode === 'merge' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="duplicateMode" className="mt-1" checked={duplicateHandlingMode === 'merge'} onChange={() => setDuplicateHandlingMode('merge')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            智能合并信息
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">优先使用新链接的信息，但保留现有链接的非空字段。</p>
                                    </div>
                                </label>
                            </div>
                        </div>
                    )}

                    {newLinksCount === 0 && duplicateCount === 0 ? (
                        <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 rounded-lg text-sm">
                            <AlertCircle size={16} />
                            <span>未发现新链接，所有链接已存在。</span>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <label className="text-sm font-medium dark:text-slate-300">
                                {importType === 'links' ? '导入方式' : '导入方式'}
                            </label>

                            {importType !== 'links' && (
                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${importMode === 'original' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="mode" className="mt-1" checked={importMode === 'original'} onChange={() => setImportMode('original')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            <ListTree size={16} /> 保持原目录结构
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">如果分类不存在，将自动创建。</p>
                                    </div>
                                </label>
                            )}

                            {/* Links类型的选项 */}
                            {importType === 'links' && (
                                <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${importMode === 'original' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                    <input type="radio" name="mode" className="mt-1" checked={importMode === 'original'} onChange={() => setImportMode('original')} />
                                    <div>
                                        <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                            <ListTree size={16} /> 保持原有分类
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">保留链接文件中的分类信息，未指定分类的链接将导入到默认分类。</p>
                                    </div>
                                </label>
                            )}

                            <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${importMode === 'merge' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                <input type="radio" name="mode" className="mt-1" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} />
                                <div className="w-full">
                                    <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                        <FolderInput size={16} /> {importType === 'links' ? '全部导入到指定目录' : '全部导入到指定目录'}
                                    </div>
                                    <div className="mt-2 space-y-2">
                                        {/* 显示子分类选项的开关 */}
                                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                                            <input
                                                type="checkbox"
                                                checked={showSubCategories}
                                                onChange={(e) => {
                                                    const checked = e.target.checked;
                                                    setShowSubCategories(checked);
                                                    if (!checked) {
                                                        const currentCategory = categories.find(c => c.id === targetCategoryId);
                                                        if (currentCategory?.parentId) {
                                                            setTargetCategoryId(categories.find(c => !c.parentId)?.id || 'common');
                                                        }
                                                    }
                                                }}
                                                disabled={importMode !== 'merge'}
                                                className="rounded"
                                            />
                                            显示子分类
                                        </label>

                                        {/* 目录选择（支持多级分类） */}
                                        <select
                                            value={targetCategoryId}
                                            onChange={(e) => setTargetCategoryId(e.target.value)}
                                            disabled={importMode !== 'merge'}
                                            onClick={(e) => e.stopPropagation()}
                                            className="w-full text-sm p-2 rounded border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none"
                                        >
                                            {categoryOptions
                                                .filter((option) => showSubCategories || option.depth === 0)
                                                .map((option) => (
                                                    <option key={option.category.id} value={option.category.id}>
                                                        {option.depth > 0
                                                            ? `${'　'.repeat(option.depth)}└ ${option.category.name}`
                                                            : option.category.name}
                                                    </option>
                                                ))}
                                        </select>
                                    </div>
                                </div>
                            </label>
                        </div>
                    )}
                </div>
            )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3 bg-slate-50 dark:bg-slate-800/50">
            {step === 'upload' ? (
                <button onClick={handleClose} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">取消</button>
            ) : (
                <>
                    <button onClick={resetState} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">重新选择</button>
                    <button
                        onClick={executeImport}
                        disabled={newLinksCount === 0 && duplicateCount === 0}
                        className="px-4 py-2 text-sm bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-2 font-medium"
                    >
                        <Check size={16} /> 确认导入 {newLinksCount > 0 ? `(${newLinksCount})` : `(处理 ${duplicateCount} 个重复链接)`}
                    </button>
                </>
            )}
        </div>

      </div>
    </div>
  );
};

export default ImportModal;