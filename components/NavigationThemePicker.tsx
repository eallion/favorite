import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { NavigationNameTheme } from '../types';
import {
  DEFAULT_NAVIGATION_NAME_COLOR,
  NAVIGATION_NAME_THEMES,
  getNavigationNameTheme,
  getNavigationNameThemeClass,
} from '../src/utils/navigationThemes';

interface NavigationThemePickerProps {
  label: string;
  value?: string | null;
  color?: string;
  onChange: (theme: NavigationNameTheme) => void;
  onColorChange?: (color: string) => void;
}

const NavigationThemePicker: React.FC<NavigationThemePickerProps> = ({
  label,
  value,
  color,
  onChange,
  onColorChange,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);
  const current = getNavigationNameTheme(value);
  const colorValue = /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim())
    ? String(color)
    : DEFAULT_NAVIGATION_NAME_COLOR;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const previewStyle = (themeId: NavigationNameTheme) =>
    themeId === 'solid' ? { color: colorValue } : undefined;

  return (
    <div ref={rootRef} className="min-w-0 w-fit max-w-full">
      <label className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
      <div className="relative min-w-0">
        <button
          type="button"
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="w-auto max-w-full h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none flex items-center gap-2 text-sm text-left whitespace-nowrap"
        >
          <span
            className={`${getNavigationNameThemeClass(current.id)} whitespace-nowrap`}
            style={previewStyle(current.id)}
          >
            导航
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {current.label}
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        {open && (
          <div
            role="listbox"
            aria-label={label}
            className="absolute right-0 z-30 mt-1 w-max min-w-[8rem] max-w-[18rem] rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 shadow-xl p-1"
          >
            {NAVIGATION_NAME_THEMES.map((theme) => {
              const active = theme.id === current.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(theme.id);
                    setOpen(false);
                    if (theme.id === 'solid') {
                      colorInputRef.current?.click();
                    }
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-sm text-left transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <span
                    className={`${getNavigationNameThemeClass(theme.id)} whitespace-nowrap`}
                    style={previewStyle(theme.id)}
                  >
                    导航
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {theme.label}
                  </span>
                  {active && <Check size={14} className="shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
        <input
          ref={colorInputRef}
          type="color"
          value={colorValue}
          onChange={(e) => onColorChange?.(e.target.value)}
          aria-label={`${label}自定义颜色`}
          tabIndex={-1}
          className="sr-only"
        />
      </div>
    </div>
  );
};

export default NavigationThemePicker;
