import { browser } from 'wxt/browser';
import type { PageLink } from '@/shared/entries';
import { storagePrefix } from '@/shared/local-settings';

const legacyFolderPrefix = 'saved-category:';
const legacyOrder = 'saved-folder-order';

export interface LegacyFolder {
  source: 'extension' | 'web';
  id: string;
  name: string;
  tabs: PageLink[];
  incomplete: boolean;
  snapshot: string;
}

function isLegacyRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseStored(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

async function readLegacySource(source: LegacyFolder['source']) {
  const data = new Map<string, unknown>();
  if (source === 'extension') {
    const local = browser.storage?.local;
    if (!local) return [];
    const keys =
      typeof local.getKeys === 'function'
        ? (await local.getKeys()).filter((key) => key.startsWith(legacyFolderPrefix))
        : null;
    if (keys?.length === 0) return [];
    const records = await local.get(keys ? [...keys, legacyOrder] : null);
    for (const [key, value] of Object.entries(records))
      if (key.startsWith(legacyFolderPrefix) || key === legacyOrder) data.set(key, value);
  } else {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (
        !key?.startsWith(storagePrefix + legacyFolderPrefix) &&
        key !== storagePrefix + legacyOrder
      )
        continue;
      const raw = storage.getItem(key);
      if (raw !== null) data.set(key.slice(storagePrefix.length), raw);
    }
  }
  const decode = (value: unknown) =>
    source === 'web' && typeof value === 'string' ? parseStored(value) : value;
  const order = decode(data.get(legacyOrder));
  const positions = new Map<string, number>();
  if (Array.isArray(order))
    order.forEach((id, index) => {
      if (typeof id === 'string') positions.set(id, index);
    });
  const folders = [];
  for (const [key, raw] of data) {
    if (!key.startsWith(legacyFolderPrefix) || raw === undefined) continue;
    const id = key.slice(legacyFolderPrefix.length);
    const value = decode(raw);
    const record: Record<string, unknown> = isLegacyRecord(value) ? value : {};
    const tabs: PageLink[] = [];
    if (Array.isArray(record.tabs))
      for (const tab of record.tabs) {
        if (isLegacyRecord(tab) && typeof tab.url === 'string' && tab.url.trim())
          tabs.push({ title: typeof tab.title === 'string' ? tab.title : '', url: tab.url });
      }
    folders.push({
      source,
      id,
      name: typeof record.name === 'string' ? record.name.trim() : '',
      tabs,
      incomplete:
        !Array.isArray(record.tabs) ||
        tabs.length !== record.tabs.length ||
        typeof record.name !== 'string',
      snapshot: JSON.stringify(raw),
      created: typeof record.created === 'number' ? record.created : 0,
    });
  }
  return folders.toSorted(
    (a, b) =>
      (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity) ||
      b.created - a.created ||
      a.id.localeCompare(b.id),
  );
}

export async function loadLegacyFolders() {
  const results = await Promise.allSettled([
    readLegacySource('extension'),
    readLegacySource('web'),
  ]);
  return {
    folders: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    failed: results.some((r) => r.status === 'rejected'),
  };
}

export function onLegacyFoldersChanged(refresh: (source: LegacyFolder['source']) => void) {
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key.startsWith(storagePrefix + legacyFolderPrefix))
      refresh('web');
  });
  browser.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(legacyFolderPrefix)))
      refresh('extension');
  });
}

// As in the original storage format, order is only a hint. Never rewrite a shared index on deletion.
export async function deleteLegacyFolder(folder: LegacyFolder) {
  const key = legacyFolderPrefix + folder.id;
  await navigator.locks.request(key, async () => {
    if (folder.source === 'web') {
      const storage = window.localStorage;
      const raw = storage.getItem(storagePrefix + key);
      if (raw === null || JSON.stringify(raw) !== folder.snapshot)
        throw new Error('Folder changed');
      storage.removeItem(storagePrefix + key);
    } else {
      const local = browser.storage.local;
      const current = await local.get(key);
      if (JSON.stringify(current[key]) !== folder.snapshot) throw new Error('Folder changed');
      await local.remove(key);
    }
  });
}
