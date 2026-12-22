import { readSetting, storagePrefix } from './local-settings';

export const themeKey = storagePrefix + 'theme';
export type Theme = 'system' | 'light' | 'dark';

export function readTheme(): Theme {
  const value = readSetting(themeKey);
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function applyTheme(theme: Theme) {
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
