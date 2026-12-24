import type { NavigationNameTheme } from '../../types';

export interface NavigationNameThemeOption {
  id: NavigationNameTheme;
  label: string;
  className: string;
}

export const NAVIGATION_NAME_THEMES: NavigationNameThemeOption[] = [
  {
    id: 'solid',
    label: '纯色',
    className: 'text-blue-600 dark:text-blue-400',
  },
  {
    id: 'gradient',
    label: '蓝紫渐变',
    className: 'bg-gradient-to-r from-blue-500 to-purple-500 bg-clip-text text-transparent',
  },
  {
    id: 'ocean',
    label: '海洋蓝',
    className: 'bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-500 bg-clip-text text-transparent',
  },
  {
    id: 'sunset',
    label: '日落橙',
    className: 'bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 bg-clip-text text-transparent',
  },
  {
    id: 'forest',
    label: '森林绿',
    className: 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 bg-clip-text text-transparent',
  },
  {
    id: 'gold',
    label: '流光金',
    className: 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 bg-clip-text text-transparent',
  },
  {
    id: 'neon',
    label: '霓虹紫',
    className: 'bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-400 bg-clip-text text-transparent',
  },
  {
    id: 'mono',
    label: '极简黑',
    className: 'text-slate-900 dark:text-slate-100',
  },
];

const THEME_MAP = new Map(NAVIGATION_NAME_THEMES.map((theme) => [theme.id, theme]));

export const DEFAULT_NAVIGATION_NAME_THEME: NavigationNameTheme = 'gradient';

export function getNavigationNameTheme(theme?: string | null): NavigationNameThemeOption {
  return (
    THEME_MAP.get(theme as NavigationNameTheme) ||
    THEME_MAP.get(DEFAULT_NAVIGATION_NAME_THEME) ||
    NAVIGATION_NAME_THEMES[0]
  );
}

export function getNavigationNameThemeClass(theme?: string | null): string {
  return getNavigationNameTheme(theme).className;
}

export const DEFAULT_NAVIGATION_NAME_COLOR = '#2563eb';

export function getNavigationNameThemeStyle(
  theme?: string | null,
  color?: string | null,
): { color: string } | undefined {
  if (getNavigationNameTheme(theme).id !== 'solid') return undefined;
  const value = String(color || '').trim();
  return {
    color: /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : DEFAULT_NAVIGATION_NAME_COLOR,
  };
}
