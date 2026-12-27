import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, EyeOff } from 'lucide-react';
import { LinkItem, ViewMode } from '../../../types';
import { extractColorFromElement, generateColorFromText, ExtractedColor } from '../../../src/utils/colorExtractor';

interface LinkCardProps {
  link: LinkItem;
  viewMode: ViewMode;
  isBatchEditMode: boolean;
  isSelected: boolean;
  onToggleSelection: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
  isDraggable?: boolean;
}

const HEALTH_BADGES: Record<string, { label: string; className: string }> = {
  healthy: { label: '正常', className: 'bg-green-500' },
  dead: { label: '已失效', className: 'bg-red-500' },
  blocked: { label: '被拦截', className: 'bg-amber-500' },
  unreachable: { label: '不可达', className: 'bg-slate-400' },
};

const AUTO_FALLBACK_ICON_TYPES = new Set([
  'google',
  'faviconextractor',
  'upload-edgeone',
  'upload',
  'upload-cloudflare',
]);

function getLinkIconSrc(link: LinkItem): string {
  if (link.icon) return link.icon;
  if (link.iconType === 'upload-edgeone' && link.edgeoneBlobUrl) return link.edgeoneBlobUrl;
  if (link.iconType === 'customurl' && link.customIconUrl) return link.customIconUrl;
  if (link.iconType && !AUTO_FALLBACK_ICON_TYPES.has(link.iconType)) return '';
  if (!link.url) return '';
  try {
    const parsed = new URL(/^https?:\/\//i.test(link.url) ? link.url : `https://${link.url}`);
    return `/api/favicon?domain=${encodeURIComponent(parsed.hostname)}`;
  } catch {
    return '';
  }
}

export function LinkCard({
  link, viewMode, isBatchEditMode, isSelected,
  onToggleSelection, onContextMenu,
  isDraggable = true,
}: LinkCardProps) {
  const [imgError, setImgError] = useState(false);
  const [color, setColor] = useState<ExtractedColor | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  const {
    attributes, listeners, setNodeRef, transform, transition, isDragging,
  } = useSortable({
    id: link.id,
    disabled: !isDraggable || isBatchEditMode,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    ...(color ? {
      '--icon-color': color.hex,
      '--icon-color-rgb': color.rgb,
    } as React.CSSProperties : {}),
  };

  const isDetailedView = viewMode === 'detailed';
  const isAppView = viewMode === 'app';
  const fallbackIcon = getLinkIconSrc(link);
  const iconSrc = fallbackIcon && !imgError ? fallbackIcon : null;

  // 观察可见性，离屏卡片延迟执行颜色提取
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    observerRef.current = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observerRef.current?.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observerRef.current.observe(el);
    return () => observerRef.current?.disconnect();
  }, []);

  useEffect(() => {
    setImgError(false);
    setColor(null);
  }, [link.icon, link.url, link.iconType, link.edgeoneBlobUrl, link.customIconUrl]);

  // 没有图标时用标题生成颜色；有图标时复用已加载的 <img> 取色，避免二次请求
  useEffect(() => {
    if (!isVisible) return;
    if (!iconSrc) {
      setColor(generateColorFromText(link.title));
      return;
    }
    const img = cardRef.current?.querySelector('img');
    if (img && img.complete && img.naturalWidth > 0) {
      const result = extractColorFromElement(img);
      setColor(result || generateColorFromText(link.title));
    }
  }, [iconSrc, link.title, isVisible]);

  const handleIconLoad = useCallback(
    (event: React.SyntheticEvent<HTMLImageElement>) => {
      if (!isVisible) return;
      const result = extractColorFromElement(event.currentTarget);
      setColor(result || generateColorFromText(link.title));
    },
    [isVisible, link.title],
  );

  // 鼠标位置追踪
  const rafRef = useRef<number | null>(null);
  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      const card = cardRef.current;
      if (card) {
        const rect = card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;
        card.style.setProperty('--pointer-x', `${x}`);
        card.style.setProperty('--pointer-y', `${y}`);
      }
      rafRef.current = null;
    });
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const card = cardRef.current;
    if (card) {
      card.style.removeProperty('--pointer-x');
      card.style.removeProperty('--pointer-y');
    }
  }, []);

  const mergedRef = useCallback((node: HTMLDivElement | null) => {
    setNodeRef(node);
    (cardRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
  }, [setNodeRef]);

  const handleClick = () => {
    if (isBatchEditMode) {
      onToggleSelection(link.id);
    } else if (!isDraggable) {
      window.open(link.url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      ref={mergedRef}
      style={style}
      data-color-ready={!isAppView && (!!color || undefined)}
      data-view-mode={viewMode}
      data-dragging={isDragging ? 'true' : undefined}
      className={`link-card group relative transition-all duration-200 ${
        isSelected
          ? 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800'
          : isAppView
          ? 'bg-transparent border-0 border-transparent shadow-none'
          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
      } ${isBatchEditMode ? 'cursor-pointer' : isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${
        isDetailedView
          ? 'flex flex-col rounded-2xl border shadow-sm p-4 min-h-[100px] items-start justify-start text-left w-full min-w-0'
          : isAppView
          ? 'flex flex-col rounded-2xl border-0 border-transparent shadow-none p-2 items-center justify-center text-center w-full min-w-0 min-h-[96px] sm:min-h-[108px] hover:bg-slate-100/70 dark:hover:bg-slate-700/50'
          : 'flex items-center justify-between rounded-xl border shadow-sm p-3'
      } ${isDragging ? 'z-20 shadow-2xl scale-105' : ''}`}
      onClick={handleClick}
      onContextMenu={(e) => onContextMenu(e, link)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      {...(isDraggable && !isBatchEditMode ? attributes : {})}
      {...(isDraggable && !isBatchEditMode ? listeners : {})}
    >
      {/* 背景模糊图标 - 仅在简约和详情模式下显示 */}
      {!isAppView && (
        <div className="icon-bg">
          {iconSrc ? (
            <img src={iconSrc} alt="" loading="lazy" onLoad={handleIconLoad} onError={() => setImgError(true)} />
          ) : (
            <span style={{ fontSize: '48px', fontWeight: 'bold' }}>{link.title.charAt(0).toUpperCase()}</span>
          )}
        </div>
      )}

      {/* Batch edit checkbox */}
      {isBatchEditMode && (
        <div className="absolute top-2 left-2 z-10">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelection(link.id)}
            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* 隐藏状态标记 */}
      {link.hidden && (
        <span
          data-hidden-badge
          className="absolute bottom-1.5 left-1.5 z-10 inline-flex items-center gap-1 rounded-full bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
          title="此链接已隐藏，访客不可见"
        >
          <EyeOff size={10} />
          已隐藏
        </span>
      )}

      {/* 死链状态标记 */}
      {link.healthStatus && link.healthStatus !== 'unknown' && HEALTH_BADGES[link.healthStatus] && (
        <span
          className={`absolute top-2 right-2 z-10 w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-slate-800 ${HEALTH_BADGES[link.healthStatus].className}`}
          title={`链接状态：${HEALTH_BADGES[link.healthStatus].label}${
            link.healthStatusCode ? `（HTTP ${link.healthStatusCode}）` : ''
          }`}
        />
      )}

      {/* Link content */}
      <div className={`icon-main flex flex-1 min-w-0 h-full w-full ${
        isDetailedView
          ? 'flex-col md:flex-row md:gap-4 md:items-center'
          : isAppView
          ? 'flex-col items-center justify-center'
          : 'items-center'
      }`}>
        {isDetailedView ? (
          <div className="flex flex-col md:flex-row md:items-start gap-3 w-full min-w-0">
            <div className="flex items-center gap-3 w-full md:hidden">
              <div className="text-blue-600 dark:text-blue-400 flex items-center justify-center text-sm font-bold uppercase shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-700 dark:to-slate-800 border border-slate-200/80 dark:border-slate-700/30 shadow-sm">
                {iconSrc ? <img src={iconSrc} alt="" className="w-6 h-6 object-contain" loading="lazy" onLoad={handleIconLoad} onError={() => setImgError(true)} /> : link.title.charAt(0).toUpperCase()}
              </div>
              <h3 className="flex-1 min-w-0 text-slate-800 dark:text-slate-200 text-base font-medium overflow-hidden text-ellipsis whitespace-nowrap group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" title={link.title}>
                {link.title}
              </h3>
            </div>
            {link.description && (
              <p className="w-full md:hidden text-sm text-slate-600 dark:text-slate-400 leading-relaxed overflow-hidden text-ellipsis whitespace-nowrap" title={link.description}>
                {link.description}
              </p>
            )}
            <div className="hidden md:flex text-blue-600 dark:text-blue-400 items-center justify-center text-sm font-bold uppercase shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-700 dark:to-slate-800 border border-slate-200/80 dark:border-slate-700/30 shadow-sm">
              {iconSrc ? <img src={iconSrc} alt="" className="w-10 h-10 object-contain" loading="lazy" onLoad={handleIconLoad} onError={() => setImgError(true)} /> : link.title.charAt(0).toUpperCase()}
            </div>
            <div className="hidden md:flex flex-1 min-w-0 flex-col justify-start w-full">
              <h3 className="text-slate-800 dark:text-slate-200 text-base font-medium w-full min-w-0 overflow-hidden text-ellipsis whitespace-nowrap group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" title={link.title}>
                {link.title}
              </h3>
              {link.description && (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed w-full min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={link.description}>
                  {link.description}
                </p>
              )}
            </div>
          </div>
        ) : isAppView ? (
          <>
            <div className="flex flex-col items-center justify-center w-full min-w-0">
              <div className="text-blue-600 dark:text-blue-400 flex items-center justify-center text-base sm:text-lg font-bold uppercase shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-700 dark:to-slate-800 border border-slate-200/80 dark:border-slate-700/30 shadow-sm transition-all duration-200 group-hover:scale-110 group-hover:-translate-y-0.5 group-hover:shadow-md">
                {iconSrc ? (
                  <img src={iconSrc} alt="" className="w-8 h-8 sm:w-9 sm:h-9 object-contain" loading="lazy" onLoad={handleIconLoad} onError={() => setImgError(true)} />
                ) : (
                  link.title.charAt(0).toUpperCase()
                )}
              </div>
              <h3 className="w-full text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 truncate mt-2 text-center group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" title={link.title}>
                {link.title}
              </h3>
            </div>
            {link.description && (
              <div className="tooltip-custom absolute left-1/2 -translate-x-1/2 -top-8 w-max max-w-[200px] bg-black text-white text-xs p-2 rounded opacity-0 invisible group-hover:visible group-hover:opacity-100 transition-all z-20 pointer-events-none truncate">
                {link.description}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 w-full">
              <div className="text-blue-600 dark:text-blue-400 flex items-center justify-center text-sm font-bold uppercase shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-700">
                {iconSrc ? <img src={iconSrc} alt="" className="w-5 h-5 object-contain" loading="lazy" onLoad={handleIconLoad} onError={() => setImgError(true)} /> : link.title.charAt(0).toUpperCase()}
              </div>
              <h3 className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate whitespace-nowrap overflow-hidden text-ellipsis group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" title={link.title}>
                {link.title}
              </h3>
            </div>
            {link.description && (
              <div className="tooltip-custom absolute left-0 -top-8 w-max max-w-[200px] bg-black text-white text-xs p-2 rounded opacity-0 invisible group-hover:visible group-hover:opacity-100 transition-all z-20 pointer-events-none truncate">
                {link.description}
              </div>
            )}
          </>
        )}
      </div>

    </div>
  );
}
