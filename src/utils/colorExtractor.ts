// 颜色提取工具
export interface ExtractedColor {
  hex: string;
  rgb: string;
  hsl?: string;
}

// 缓存已提取的颜色
const colorCache = new Map<string, ExtractedColor>();

// RGB 转 HEX
function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(x => {
    const hex = x.toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

// RGB 转 HSL
function rgbToHsl(r: number, g: number, b: number): string {
  r /= 255;
  g /= 255;
  b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }

  return `${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;
}

const DEFAULT_COLOR: ExtractedColor = {
  hex: '#3b82f6',
  rgb: '59, 130, 246',
  hsl: '217, 91%, 60%',
};

// 采样已绘制的画布，取出现次数最多的非灰暗颜色
function analyzeCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): ExtractedColor {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  const colorMap = new Map<string, number>();

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // 跳过透明像素
    if (a < 128) continue;

    // 跳过白色和灰色
    const brightness = (r + g + b) / 3;
    const isGrayish = Math.abs(r - g) < 30 && Math.abs(g - b) < 30 && Math.abs(r - b) < 30;
    if (brightness > 240 || isGrayish) continue;

    // 颜色量化
    const qR = Math.round(r / 20) * 20;
    const qG = Math.round(g / 20) * 20;
    const qB = Math.round(b / 20) * 20;
    const colorKey = `${qR},${qG},${qB}`;
    colorMap.set(colorKey, (colorMap.get(colorKey) || 0) + 1);
  }

  let dominantColor = '';
  let maxCount = 0;
  for (const [color, count] of colorMap) {
    if (count > maxCount) {
      maxCount = count;
      dominantColor = color;
    }
  }

  if (!dominantColor) return DEFAULT_COLOR;

  const [r, g, b] = dominantColor.split(',').map(Number);
  return {
    hex: rgbToHex(r, g, b),
    rgb: `${r}, ${g}, ${b}`,
    hsl: rgbToHsl(r, g, b),
  };
}

function drawToCanvas(source: CanvasImageSource, width: number, height: number): ExtractedColor | null {
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const scaleFactor = 50 / Math.max(width, height);
    canvas.width = Math.max(1, Math.round(width * scaleFactor));
    canvas.height = Math.max(1, Math.round(height * scaleFactor));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return analyzeCanvas(ctx, canvas.width, canvas.height);
  } catch {
    // 跨域图片会污染画布，直接降级
    return null;
  }
}

// 从已经加载到页面中的图标元素取色，避免重复发起图片请求
export function extractColorFromElement(img: HTMLImageElement): ExtractedColor | null {
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  const cacheKey = img.currentSrc || img.src;
  const cached = colorCache.get(cacheKey);
  if (cached) return cached;
  const result = drawToCanvas(img, img.naturalWidth, img.naturalHeight);
  if (!result) return null;
  colorCache.set(cacheKey, result);
  return result;
}

// 从图片 URL 提取主要颜色（仅在拿不到页面元素时使用）
export async function extractColorFromImage(imgUrl: string): Promise<ExtractedColor | null> {
  if (colorCache.has(imgUrl)) {
    return colorCache.get(imgUrl)!;
  }

  return new Promise((resolve) => {
    const img = new Image();

    img.onload = () => {
      const result = drawToCanvas(img, img.naturalWidth, img.naturalHeight);
      if (result) {
        colorCache.set(imgUrl, result);
        resolve(result);
        return;
      }
      colorCache.set(imgUrl, DEFAULT_COLOR);
      resolve(DEFAULT_COLOR);
    };

    img.onerror = () => {
      colorCache.set(imgUrl, DEFAULT_COLOR);
      resolve(DEFAULT_COLOR);
    };

    img.src = imgUrl;
  });
}

// 从文本生成颜色（用于没有图标的情况）
export function generateColorFromText(text: string): ExtractedColor {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = text.charCodeAt(i) + ((hash << 5) - hash);
  }

  const hue = hash % 360;
  const saturation = 65 + (hash % 15); // 65-80%
  const lightness = 45 + (hash % 10);  // 45-55%

  const hsl = `${hue}, ${saturation}%, ${lightness}%`;

  // 简单的 HSL 到 RGB 转换
  const s = saturation / 100;
  const l = lightness / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = l - c / 2;

  let r = 0, g = 0, b = 0;

  if (0 <= hue && hue < 60) {
    r = c; g = x; b = 0;
  } else if (60 <= hue && hue < 120) {
    r = x; g = c; b = 0;
  } else if (120 <= hue && hue < 180) {
    r = 0; g = c; b = x;
  } else if (180 <= hue && hue < 240) {
    r = 0; g = x; b = c;
  } else if (240 <= hue && hue < 300) {
    r = x; g = 0; b = c;
  } else if (300 <= hue && hue < 360) {
    r = c; g = 0; b = x;
  }

  r = Math.round((r + m) * 255);
  g = Math.round((g + m) * 255);
  b = Math.round((b + m) * 255);

  const hex = rgbToHex(r, g, b);
  const rgb = `${r}, ${g}, ${b}`;

  return { hex, rgb, hsl };
}
