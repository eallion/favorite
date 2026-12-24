import React from 'react';
import { Globe, Search } from 'lucide-react';
import {
  BaiduLogo,
  BingLogo,
  DuckDuckGoLogo,
  GithubLogo,
  GoogleLogo,
  QihooLogo,
  YandexLogo,
} from './icons/SearchLogos';

const ENGINE_LOGOS: Record<string, React.FC<React.SVGProps<SVGSVGElement>>> = {
  google: GoogleLogo,
  bing: BingLogo,
  baidu: BaiduLogo,
  duckduckgo: DuckDuckGoLogo,
  github: GithubLogo,
  yandex: YandexLogo,
  so: QihooLogo,
};

export function SearchEngineLogo({
  engine,
  customIcon,
  isInternal = false,
  className = '',
  size = 16,
}: {
  engine: string;
  customIcon?: string;
  isInternal?: boolean;
  className?: string;
  size?: number;
}) {
  const LogoComponent = ENGINE_LOGOS[engine];
  const filterClass = isInternal && engine !== 'internal' ? 'grayscale opacity-50' : 'grayscale-0 opacity-100';
  const combinedClass = `${className} transition-all ${filterClass}`;

  if (engine === 'internal') {
    return <Search size={size} className={combinedClass} />;
  }

  if (customIcon) {
    if (customIcon.trim().startsWith('<svg')) {
      return (
        <div
          className={`${combinedClass} [&_svg]:w-full [&_svg]:h-full`}
          dangerouslySetInnerHTML={{ __html: customIcon }}
          style={{ width: size, height: size }}
        />
      );
    }
    return (
      <img
        src={customIcon}
        alt=""
        className={combinedClass}
        style={{ width: size, height: size, objectFit: 'contain' }}
      />
    );
  }

  if (LogoComponent) {
    return <LogoComponent className={combinedClass} style={{ width: size, height: size }} />;
  }

  return <Globe size={size} className={combinedClass} />;
}
