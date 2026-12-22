import { afterEach, expect, it, vi } from 'vitest';
import { readTheme, themeKey } from '@/shared/theme';

afterEach(() => vi.unstubAllGlobals());

it('uses the system theme if local settings cannot be read at startup', () => {
  vi.stubGlobal('window', {
    get localStorage() {
      throw new DOMException('Storage unavailable', 'SecurityError');
    },
  });
  expect(readTheme()).toBe('system');
});

it.each(['dark', 'light', 'system'] as const)('preserves the saved %s theme', (value) => {
  const getItem = vi.fn<(key: string) => string>(() => value);
  vi.stubGlobal('window', { localStorage: { getItem } });
  expect(readTheme()).toBe(value);
  expect(getItem).toHaveBeenCalledWith(themeKey);
});
