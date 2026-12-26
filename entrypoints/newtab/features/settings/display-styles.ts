import { computed, signal } from '@preact/signals';
import { readSetting, storagePrefix, watchSetting } from '@/shared/local-settings';
import type { bindPageLimit, PageLimit } from './page-limit';

const presetIds = ['compact', 'relaxed'] as const;
export const styleIds = [...presetIds, 'custom'] as const;
export type StyleId = (typeof styleIds)[number];
type Preset = (typeof presetIds)[number];
export type FolderScroll = 'normal' | 'snap';
export type DashboardRows = '5' | 'auto' | 'all';

interface Layout {
  dashboardRows: DashboardRows;
  limit: PageLimit;
  folderScroll: FolderScroll;
}

const presets: Record<Preset, Layout> = {
  compact: { dashboardRows: '5', limit: 3, folderScroll: 'snap' },
  relaxed: { dashboardRows: 'auto', limit: 5, folderScroll: 'normal' },
};

function matchingPreset(layout: Layout) {
  return presetIds.find((id) => {
    const preset = presets[id];
    return (
      layout.dashboardRows === preset.dashboardRows &&
      layout.limit === preset.limit &&
      layout.folderScroll === preset.folderScroll
    );
  });
}

interface Selection {
  style: StyleId;
  base?: Preset;
  custom?: Layout;
  legacyShowUrls?: boolean;
}

function isLayout(value: unknown): value is Layout {
  if (!value || typeof value !== 'object') return false;
  return (
    'limit' in value &&
    (value.limit === 3 || value.limit === 5 || value.limit === 10) &&
    'dashboardRows' in value &&
    (value.dashboardRows === '5' ||
      value.dashboardRows === 'all' ||
      value.dashboardRows === 'auto') &&
    'folderScroll' in value &&
    (value.folderScroll === 'normal' || value.folderScroll === 'snap')
  );
}

function parseSelection(raw: string | null): Selection | { legacyCustom: Layout } | undefined {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return undefined;
    if ('legacyCustom' in value && isLayout(value.legacyCustom))
      return { legacyCustom: value.legacyCustom };
    if (!('style' in value)) return undefined;
    const { style } = value;
    if (style !== 'compact' && style !== 'relaxed' && style !== 'custom') return undefined;
    if ('custom' in value && isLayout(value.custom)) {
      const { dashboardRows, limit, folderScroll } = value.custom;
      return {
        style,
        custom: { dashboardRows, limit, folderScroll },
        legacyShowUrls: 'showUrls' in value.custom && value.custom.showUrls === true,
      };
    }
    const base = 'base' in value ? value.base : undefined;
    if (base === 'compact' || base === 'relaxed') return { style, base };
    if (style !== 'custom') return { style };
  } catch {
    // Ignore damaged data without discarding any individual preferences.
  }
  return undefined;
}

export function createDisplayStyles(
  save: (key: string, value: string) => boolean,
  folderRows: ReturnType<typeof bindPageLimit>,
) {
  function preference(name: string) {
    const key = storagePrefix + name;
    const raw = signal<string | null>(null);
    watchSetting(key, () => {
      raw.value = readSetting(key, raw.peek());
    });
    return {
      raw,
      set(value: string) {
        if (!save(key, value)) return false;
        raw.value = value;
        return true;
      },
    };
  }

  const { limit } = folderRows;
  const selected = preference('display-style');
  const rows = preference('dashboard-rows');
  const oldScroll = preference('card-scroll');
  const urls = preference('show-urls');
  const scroll = preference('folder-scroll');

  // The previous defaults were automatic dashboard height, 5 rows and free scrolling.
  // Keep those defaults alongside any explicit pre-preset settings, without rewriting them.
  const legacy = computed<Layout | undefined>(() => {
    if (
      limit.value === undefined &&
      [oldScroll, rows, scroll].every(({ raw }) => raw.value === null)
    )
      return undefined;
    const initial = presets.relaxed;
    const height = rows.raw.value;
    const scrolling = scroll.raw.value;
    const custom = { ...initial, limit: limit.value ?? initial.limit };
    if (oldScroll.raw.value !== null)
      custom.dashboardRows = oldScroll.raw.value === 'false' ? 'all' : 'auto';
    if (height === '5' || height === 'all' || height === 'auto') custom.dashboardRows = height;
    if (scrolling === 'snap' || scrolling === 'normal') custom.folderScroll = scrolling;
    return custom;
  });
  const selection = computed<Selection>(() => {
    const stored = parseSelection(selected.raw.value);
    if (stored && 'style' in stored) return stored;
    if (!legacy.value) return { style: 'compact' };
    // Keep following the individual values so failed row writes also restore the selection.
    const preset = matchingPreset(legacy.value);
    if (stored && preset) return { style: preset, custom: stored.legacyCustom };
    return { style: 'custom' };
  });
  const savedCustom = computed(() => selection.value.custom ?? legacy.value);
  const active = computed(() => {
    const current = selection.value;
    if (current.style !== 'custom') return presets[current.style];
    return savedCustom.value ?? presets[current.base ?? 'relaxed'];
  });
  const activeStyle = computed(() => matchingPreset(active.value) ?? 'custom');
  const hasCustom = computed(
    () => savedCustom.value !== undefined && !matchingPreset(savedCustom.value),
  );
  const showUrls = computed(() =>
    urls.raw.value === null ? selection.value.legacyShowUrls === true : urls.raw.value === 'true',
  );

  function commit({ style, custom, base }: Selection) {
    // Preserve an embedded URL preference before replacing an older layout.
    if (urls.raw.peek() === null && showUrls.peek() && !urls.set('true')) return false;
    return selected.set(JSON.stringify({ style, custom, base }));
  }

  function edit<K extends keyof Layout>(key: K, value: Layout[K], saveIndividual: () => boolean) {
    const layout = active.peek();
    if (layout[key] === value) return true;
    const current = selection.peek();
    const next = { ...layout, [key]: value };
    const preset = matchingPreset(next);
    // Keep the previous combination before the individual keys are overwritten.
    if (current.style === 'custom' && !current.custom && legacy.peek()) {
      if (preset && !selected.set(JSON.stringify({ legacyCustom: layout }))) return false;
      return saveIndividual();
    }
    // Matching a preset should leave the last distinct custom layout available.
    return preset
      ? commit({ ...current, style: preset })
      : commit({ style: 'custom', custom: next });
  }

  return {
    style: activeStyle,
    limit: computed(() => active.value.limit),
    dashboardRows: computed(() => active.value.dashboardRows),
    folderScroll: computed(() => active.value.folderScroll),
    showUrls,
    hasCustom,
    chooseStyle(next: StyleId) {
      const current = selection.peek();
      if (next === activeStyle.peek()) return true;
      // Remember the starting preset, not provisional values while extension storage loads.
      if (next === 'custom' && current.style !== 'custom' && !current.custom)
        return commit({ style: next, base: current.base ?? current.style });
      return commit({ ...current, style: next });
    },
    chooseLimit: (value: PageLimit) => edit('limit', value, () => folderRows.chooseLimit(value)),
    chooseDashboardRows: (value: DashboardRows) =>
      edit('dashboardRows', value, () => rows.set(value)),
    chooseFolderScroll: (value: FolderScroll) =>
      edit('folderScroll', value, () => scroll.set(value)),
    toggleUrls: (enabled: boolean) => urls.set(String(enabled)),
  };
}
