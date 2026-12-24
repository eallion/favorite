import React, { useEffect, useRef, useState } from 'react';
import { X, Download } from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';

interface QRCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  url: string;
  title: string;
  siteIcon?: string;
  accountIcon?: string;
}

const QRCodeModal: React.FC<QRCodeModalProps> = ({
  isOpen,
  onClose,
  url,
  title,
  siteIcon,
  accountIcon,
}) => {
  const [centerIcon, setCenterIcon] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const siteIconSrc = (siteIcon || '').trim();
  const accountIconSrc = (accountIcon || '').trim();

  useEffect(() => {
    if (!isOpen) {
      setCenterIcon(null);
      return;
    }
    const candidates = [siteIconSrc, accountIconSrc].filter(Boolean);
    let cancelled = false;
    setCenterIcon(null);

    const tryLoad = (index: number) => {
      if (cancelled || index >= candidates.length) return;
      const src = candidates[index];
      const img = new Image();
      img.onload = () => {
        if (!cancelled) setCenterIcon(src);
      };
      img.onerror = () => {
        if (!cancelled) tryLoad(index + 1);
      };
      img.src = src;
    };
    tryLoad(0);

    return () => {
      cancelled = true;
    };
  }, [isOpen, siteIconSrc, accountIconSrc]);

  if (!isOpen) return null;

  const imageSettings = centerIcon
    ? { src: centerIcon, width: 40, height: 40, excavate: true }
    : undefined;

  const sanitizeFilename = (value: string) =>
    value.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'qrcode';

  const downloadQRCode = () => {
    const baseName = sanitizeFilename(title);
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `${baseName}_qrcode.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      } catch {
        // Cross-origin center icons can taint the canvas; fall back to SVG download.
      }
    }

    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${baseName}_qrcode.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-sm w-full mx-4 p-6 relative">
        {/* 关闭按钮 */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
        >
          <X size={20} />
        </button>

        {/* 标题 */}
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-4 text-center">
          二维码
        </h3>

        {/* 网站信息 */}
        <div className="text-center mb-4">
          <h4 className="font-medium text-slate-800 dark:text-slate-200 truncate" title={title}>
            {title}
          </h4>
          <p className="text-sm text-slate-600 dark:text-slate-400 truncate" title={url}>
            {url}
          </p>
        </div>

        {/* QR码 */}
        <div className="flex justify-center mb-4">
          <QRCodeCanvas
            ref={canvasRef}
            value={url}
            size={192}
            level="H"
            marginSize={2}
            imageSettings={imageSettings}
            className="w-48 h-48 border-4 border-white dark:border-slate-700 rounded-lg"
            aria-label={`${title}的二维码`}
          />
          <div className="hidden" aria-hidden="true">
            <QRCodeSVG
              ref={svgRef}
              value={url}
              size={192}
              level="H"
              marginSize={2}
              imageSettings={imageSettings}
            />
          </div>
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-2">
          <button
            onClick={downloadQRCode}
            className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
          >
            <Download size={16} />
            下载二维码
          </button>
          <button
            onClick={onClose}
            className="flex-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 px-4 py-2 rounded-lg transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};

export default QRCodeModal;
