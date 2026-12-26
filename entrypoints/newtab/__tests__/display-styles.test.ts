import { signal } from '@preact/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { storagePrefix } from '@/shared/local-settings';
import { createDisplayStyles } from '../features/settings/display-styles';
import type { PageLimit } from '../features/settings/page-limit';

function setup(saved: Record<string, string> = {}) {
  const getItem = (key: string) => saved[key.slice(storagePrefix.length)] ?? null;
  vi.stubGlobal('window', { localStorage: { getItem }, addEventListener() {} });
  const limit = signal<PageLimit>();
  const save = vi.fn<(key: string, value: string) => boolean>((key, value) => {
    saved[key.slice(storagePrefix.length)] = value;
    return true;
  });
  const chooseLimit = vi.fn<(value: PageLimit) => boolean>((value) => {
    limit.value = value;
    return true;
  });
  const styles = createDisplayStyles(save, { limit, chooseLimit });
  return { styles, save, limit, chooseLimit, saved };
}

afterEach(() => vi.unstubAllGlobals());

it('stores URL visibility separately, even when it is the only preference', () => {
  const { styles, save, saved } = setup();
  expect(styles.toggleUrls(true)).toBe(true);
  expect(save).toHaveBeenCalledExactlyOnceWith(storagePrefix + 'show-urls', 'true');
  expect(styles.style.value).toBe('compact');
  expect(styles.hasCustom.value).toBe(false);
  const reopened = setup(saved).styles;
  expect(reopened.style.value).toBe('compact');
  reopened.chooseStyle('relaxed');
  expect(reopened.showUrls.value).toBe(true);
  reopened.chooseLimit(10);
  reopened.toggleUrls(false);
  reopened.chooseStyle('compact');
  reopened.toggleUrls(true);
  reopened.chooseStyle('custom');
  expect(reopened.showUrls.value).toBe(true);
  expect(reopened.limit.value).toBe(10);
});

it('selects the matching preset after edits and remembers the last distinct layout', () => {
  const { styles, saved } = setup();
  styles.toggleUrls(true);
  styles.chooseLimit(5);
  styles.chooseDashboardRows('auto');
  expect(styles.style.value).toBe('custom');
  styles.chooseFolderScroll('normal');
  expect(styles.style.value).toBe('relaxed');
  expect(styles.hasCustom.value).toBe(true);
  styles.chooseStyle('custom');
  expect(styles.folderScroll.value).toBe('snap');
  styles.chooseLimit(3);
  expect(styles.style.value).toBe('custom');
  styles.chooseDashboardRows('5');
  expect(styles.style.value).toBe('compact');
  const reopened = setup(saved).styles;
  expect(reopened.style.value).toBe('compact');
  expect(reopened.showUrls.value).toBe(true);
  reopened.chooseStyle('custom');
  expect(reopened.style.value).toBe('custom');
  expect(reopened.dashboardRows.value).toBe('auto');
});

it.each([
  ['compact', '5', 3, 'snap'],
  ['relaxed', 'auto', 5, 'normal'],
] as const)(
  'recognizes %s in a previously saved Custom layout',
  (style, dashboardRows, limit, folderScroll) => {
    const custom = { dashboardRows, limit, folderScroll, showUrls: true };
    const { styles, saved, save } = setup({
      'display-style': JSON.stringify({ style: 'custom', custom }),
    });
    expect(styles.style.value).toBe(style);
    expect(styles.showUrls.value).toBe(true);
    expect(styles.hasCustom.value).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(setup({ ...saved, 'show-urls': 'false' }).styles.showUrls.value).toBe(false);
    save.mockReturnValueOnce(false);
    expect(styles.chooseLimit(10)).toBe(false);
    expect(styles.style.value).toBe(style);
    expect(styles.showUrls.value).toBe(true);
    expect(styles.chooseLimit(10)).toBe(true);
    expect(JSON.parse(saved['display-style']).custom).not.toHaveProperty('showUrls');
    const reopened = setup(saved).styles;
    expect(reopened.showUrls.value).toBe(true);
    reopened.toggleUrls(false);
    reopened.chooseStyle('relaxed');
    expect(setup(saved).styles.showUrls.value).toBe(false);
  },
);

it.each(['compact', 'relaxed'] as const)(
  'restores legacy preferences when Custom is opened from %s before storage loads',
  (preset) => {
    const { styles, limit, saved } = setup();
    styles.chooseStyle(preset);
    styles.chooseStyle('custom');
    expect(styles.style.value).toBe(preset);
    limit.value = 10;
    expect(styles.style.value).toBe('custom');
    expect(styles.limit.value).toBe(10);
    expect(styles.dashboardRows.value).toBe('auto');
    expect(styles.folderScroll.value).toBe('normal');

    const reopened = setup(saved);
    reopened.limit.value = 10;
    expect(reopened.styles.style.value).toBe('custom');
    expect(reopened.styles.limit.value).toBe(10);
  },
);

it('matches individual legacy settings without rewriting them', () => {
  const { styles, limit, save } = setup({ 'card-scroll': 'true', 'show-urls': 'true' });
  expect(styles.style.value).toBe('relaxed');
  limit.value = 3;
  expect(styles.style.value).toBe('custom');
  expect(save).not.toHaveBeenCalled();
  styles.chooseDashboardRows('5');
  styles.chooseFolderScroll('snap');
  expect(styles.style.value).toBe('compact');
  expect(styles.showUrls.value).toBe(true);
});

it('restores the last distinct layout after individual settings reach a preset', () => {
  const { styles, saved } = setup({ 'dashboard-rows': '5', 'folder-scroll': 'normal' });
  styles.chooseDashboardRows('auto');
  expect(styles.style.value).toBe('relaxed');
  expect(styles.hasCustom.value).toBe(true);
  const reopened = setup(saved).styles;
  expect(reopened.style.value).toBe('relaxed');
  reopened.chooseStyle('custom');
  expect(reopened.style.value).toBe('custom');
  expect(reopened.dashboardRows.value).toBe('5');
  expect(reopened.folderScroll.value).toBe('normal');
});

it('follows the committed row count if an older profile fails to save a matching row count', () => {
  const { styles, limit } = setup({ 'show-urls': 'true' });
  limit.value = 10;
  styles.chooseLimit(5);
  expect(styles.style.value).toBe('relaxed');
  expect(styles.hasCustom.value).toBe(true);
  limit.value = 10;
  expect(styles.style.value).toBe('custom');
  expect(styles.limit.value).toBe(10);
  expect(styles.showUrls.value).toBe(true);
});

it('keeps late legacy folder rows available without changing the selected preset', () => {
  const { styles, limit, chooseLimit } = setup();
  styles.chooseStyle('relaxed');
  limit.value = 10;
  expect(styles.limit.value).toBe(5);
  styles.chooseStyle('custom');
  expect(styles.limit.value).toBe(10);
  styles.chooseLimit(10);
  expect(chooseLimit).not.toHaveBeenCalled();
  styles.chooseLimit(3);
  expect(chooseLimit).toHaveBeenCalledWith(3);
});

it('keeps the existing preferences when the stored layout is incomplete or unreadable', () => {
  for (const raw of ['{', '{"style":"custom","custom":{"limit":3}}']) {
    const { styles, save } = setup({
      'display-style': raw,
      'show-urls': 'true',
      'folder-scroll': 'snap',
    });
    expect(styles.style.value).toBe('custom');
    expect(styles.limit.value).toBe(5);
    expect(styles.showUrls.value).toBe(true);
    expect(save).not.toHaveBeenCalled();
  }
});

it('only commits a preset edit when the whole custom layout can be saved', () => {
  const { styles, save, limit } = setup();
  styles.chooseLimit(3);
  expect(save).not.toHaveBeenCalled();
  save.mockReturnValueOnce(false);
  expect(styles.chooseLimit(10)).toBe(false);
  expect(styles.style.value).toBe('compact');
  expect(styles.limit.value).toBe(3);
  save.mockClear();
  expect(styles.chooseLimit(10)).toBe(true);
  expect(save).toHaveBeenCalledExactlyOnceWith(storagePrefix + 'display-style', expect.any(String));
  expect(JSON.parse(save.mock.calls[0][1])).toEqual({
    style: 'custom',
    custom: { dashboardRows: '5', limit: 10, folderScroll: 'snap' },
  });
  limit.value = 5;
  expect(styles.limit.value).toBe(10);
});
