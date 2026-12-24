import React, { useEffect, useRef } from 'react';
import { Copy, QrCode, Edit2, Trash2, Pin, Link2, Activity, Eye, EyeOff } from 'lucide-react';
import { LinkItem } from '../types';

interface ContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number };
  link: LinkItem | null;
  onClose: () => void;
  onCopyLink: () => void;
  onShowQRCode: (link: LinkItem) => void;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePin: () => void;
  onToggleHidden?: () => void;
  onCacheIcon?: () => void;
  onCheckHealth?: () => void;
  healthCheckEnabled?: boolean;
}

const ContextMenu: React.FC<ContextMenuProps> = ({
  isOpen,
  position,
  link,
  onClose,
  onCopyLink,
  onShowQRCode,
  onEdit,
  onDelete,
  onTogglePin,
  onToggleHidden,
  onCacheIcon,
  onCheckHealth,
  healthCheckEnabled = false,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const adjustedPosition = {
    x: Math.min(position.x, window.innerWidth - 200),
    y: Math.min(position.y, window.innerHeight - 340),
  };

  const items: Array<{
    icon: React.ComponentType<{ size?: number; className?: string }>;
    label: string;
    onClick: () => void;
    className?: string;
  }> = [
    { icon: Copy, label: '复制链接', onClick: onCopyLink },
    { icon: QrCode, label: '显示二维码', onClick: () => link && onShowQRCode(link) },
    { icon: Edit2, label: '编辑链接', onClick: onEdit },
    { icon: Pin, label: '置顶 / 取消置顶', onClick: onTogglePin },
  ];

  if (onToggleHidden && link) {
    items.push({
      icon: link.hidden ? Eye : EyeOff,
      label: link.hidden ? '取消隐藏' : '隐藏',
      onClick: onToggleHidden,
    });
  }
  if (onCacheIcon) {
    items.push({ icon: Link2, label: '缓存图标到 Blob', onClick: onCacheIcon });
  }
  if (healthCheckEnabled && onCheckHealth) {
    items.push({ icon: Activity, label: '检测链接状态', onClick: onCheckHealth });
  }
  items.push({
    icon: Trash2,
    label: '删除链接',
    onClick: onDelete,
    className: 'text-red-600 dark:text-red-400',
  });

  return (
    <div
      ref={menuRef}
      className="fixed z-50 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1 min-w-[170px]"
      style={{ left: adjustedPosition.x, top: adjustedPosition.y }}
    >
      {items.map((item, index) => (
        <button
          key={index}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            item.onClick();
            onClose();
          }}
          className={`w-full flex items-center gap-3 px-4 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors ${
            item.className || 'text-slate-700 dark:text-slate-300'
          }`}
        >
          <item.icon size={16} className={item.className} />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
};

export default ContextMenu;
