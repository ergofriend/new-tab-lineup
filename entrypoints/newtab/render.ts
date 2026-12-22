import type { LegacyFolder } from './services/browser-data';
import { attachFaviconContrast } from './favicon-contrast';
import type * as Floating from './floating';
import { t, quantity } from './language';
import { getEntryIdentity } from './search';
import { isComposing } from './shortcuts';
import {
  formatHost,
  getFaviconUrl,
  isFileUrl,
  isHttpUrl,
  isNavigableUrl,
} from './services/browser-data';
import type { BookmarkBarItem, EntryKind, UnifiedEntry } from './types';

const BADGE_META: Record<EntryKind, { cls: string; label: string; ja: string }> = {
  tab: { cls: 'badge-tab', label: 'Tab', ja: 'タブ' },
  closed: { cls: 'badge-closed', label: 'Closed', ja: '最近閉じたタブ' },
  bookmark: { cls: 'badge-bm', label: 'Bookmark', ja: 'ブックマーク' },
  history: { cls: 'badge-hist', label: 'History', ja: '履歴' },
  top: { cls: 'badge-hist', label: 'Top', ja: 'よく見るサイト' },
};

export interface RowRenderOptions {
  showBadge?: boolean;
  isActive?: boolean;
  optionId?: string;
  onOpen: (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void;
  onClose?: () => void;
}

export function getSearchOptionId(index: number): string {
  return `search-option-${index}`;
}

// Layout writes inside a resize notification can resize an already measured ancestor.
export function onNextFrame(callback: () => void) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      callback();
    });
  };
}

export function observeDashboardLayout(grid: HTMLElement) {
  const panels = Array.from(grid.querySelectorAll<HTMLElement>('.panel'));
  const observer = new ResizeObserver(
    onNextFrame(() => {
      const heights = panels.map((panel) => panel.offsetHeight);
      const tallest = Math.max(...heights);
      if (!tallest) return;
      const index = heights.indexOf(tallest);
      panels.forEach((panel, i) => panel.classList.toggle('panel-tallest', i === index));
    }),
  );
  panels.forEach((panel) => observer.observe(panel));
}

export function getRequiredElement<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(`Expected element #${id} to be an instance of ${ctor.name}`);
  }
  return el;
}

function getEntryFallbackFavicon(entry: UnifiedEntry): string | undefined {
  if (entry.kind === 'tab' || entry.kind === 'closed') {
    return entry.favIconUrl;
  }
  return undefined;
}

export function createFaviconImg(url: string, fallbackUrl?: string): HTMLImageElement {
  const img = document.createElement('img');
  initFavicon(img, url, fallbackUrl);
  return img;
}

export function initFavicon(img: HTMLImageElement, url: string, fallbackUrl?: string) {
  img.className = 'favicon';
  const faviconUrl = getFaviconUrl(url, fallbackUrl);
  const globe =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23888892' stroke-width='1.5'%3E%3Ccircle cx='10' cy='10' r='7.3'/%3E%3Cellipse cx='10' cy='10' rx='3' ry='7.3'/%3E%3Cpath d='M3 10h14'/%3E%3C/svg%3E";
  img.src = faviconUrl || globe;
  img.alt = '';
  img.loading = 'lazy';
  img.addEventListener(
    'error',
    () => {
      img.classList.remove('favicon-invert');
      img.dataset.faviconTone = 'normal';
      img.src = globe;
    },
    { once: true },
  );
  attachFaviconContrast(img, globe);
}

function createEmptyItem(message: string, isListbox: boolean): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'empty-state';
  if (isListbox) {
    li.setAttribute('role', 'presentation');
  }
  li.textContent = message;
  return li;
}

function listAddress(target: HTMLElement, url: string) {
  target.setAttribute('aria-description', url);
  return formatHost(url, { decodePath: true });
}

// Keep positioning off the startup path and share the first load across menus and previews.
let positioning: Promise<typeof Floating | null> | undefined;
export function loadPositioning() {
  return (positioning ??= import('./floating').catch(() => null));
}

export function renderUrlTooltip(tooltip: HTMLElement, target: HTMLElement) {
  const title = target.querySelector<HTMLElement>('.item-title, .bm-pill > span');
  const address = target.getAttribute('aria-description') ?? '';
  tooltip.textContent =
    title && title.scrollWidth > title.clientWidth ? `${title.textContent}\n${address}` : address;
  tooltip.hidden = false;
  tooltip.scrollTop = 0;
}

export function renderRow(entry: UnifiedEntry, options: RowRenderOptions): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `item-row${options.isActive ? ' active' : ''}`;
  if (options.optionId) {
    li.id = options.optionId;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', options.isActive ? 'true' : 'false');
  } else {
    li.dataset.entryId = getEntryIdentity(entry);
    li.tabIndex = 0;
  }

  li.addEventListener('click', (event) => {
    options.onOpen(entry, { openInNewTab: event.ctrlKey || event.metaKey });
  });

  li.addEventListener('mousedown', (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });

  li.addEventListener('auxclick', (event) => {
    if (event.button === 1) {
      event.preventDefault();
      options.onOpen(entry, { openInNewTab: true });
    }
  });

  if (!options.optionId) {
    li.addEventListener('keydown', (event) => {
      if (isComposing(event)) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        options.onOpen(entry, { openInNewTab: event.ctrlKey || event.metaKey });
      }
    });
  }

  li.appendChild(createFaviconImg(entry.url, getEntryFallbackFavicon(entry)));

  const main = document.createElement('div');
  main.className = 'item-main';

  const titleEl = document.createElement('span');
  titleEl.className = 'item-title';
  titleEl.textContent = entry.title;
  main.appendChild(titleEl);

  const urlEl = document.createElement('span');
  urlEl.className = 'item-url';
  urlEl.textContent = options.optionId ? formatHost(entry.url) : listAddress(li, entry.url);
  main.appendChild(urlEl);

  li.appendChild(main);

  if (options.showBadge) {
    const badge = document.createElement('span');
    const meta = BADGE_META[entry.kind];
    badge.className = `badge ${meta.cls}`;
    badge.textContent = t(meta.ja, meta.label);
    li.appendChild(badge);
  }

  if (options.onClose) {
    const onClose = options.onClose;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'close-btn';
    if (entry.kind === 'tab') {
      li.id = 'tab-' + entry.tabId;
      btn.id = 'close-tab-' + entry.tabId;
    }
    btn.title = t('タブを閉じる', 'Close tab');
    btn.setAttribute('aria-label', t(`${entry.title} を閉じる`, `Close ${entry.title}`));
    btn.textContent = '×';
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      onClose();
    });
    btn.addEventListener('mousedown', (event) => {
      event.stopPropagation();
    });
    btn.addEventListener('auxclick', (event) => {
      event.stopPropagation();
    });
    btn.addEventListener('keydown', (event) => {
      event.stopPropagation();
    });
    li.appendChild(btn);
  }

  return li;
}

export function isInView(target: Element, coverage: 'any' | 'full') {
  const bounds = target.getBoundingClientRect();
  const list = target.closest('.saved-members, .item-list')?.getBoundingClientRect();
  const top = Math.max(0, list?.top ?? 0);
  const bottom = Math.min(innerHeight, list?.bottom ?? innerHeight);
  return coverage === 'full'
    ? bounds.top >= top && bounds.bottom <= bottom
    : bounds.bottom > top && bounds.top < bottom;
}

export function revealFocus(target: HTMLElement) {
  target.focus({ preventScroll: true });
  const reveal = () => {
    if (document.activeElement === target && !isInView(target, 'full')) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  reveal();
  requestAnimationFrame(() => requestAnimationFrame(reveal));
}

export function renderEntryList(
  listEl: HTMLUListElement,
  countEl: HTMLElement | null,
  entries: readonly UnifiedEntry[],
  emptyMessage: string,
  createRowOptions: (entry: UnifiedEntry, index: number) => RowRenderOptions,
): void {
  if (countEl) {
    countEl.textContent = String(entries.length);
  }

  if (entries.length === 0) {
    listEl.replaceChildren(
      createEmptyItem(emptyMessage, listEl.getAttribute('role') === 'listbox'),
    );
    return;
  }

  const fragment = document.createDocumentFragment();
  entries.forEach((entry, index) => {
    fragment.appendChild(renderRow(entry, createRowOptions(entry, index)));
  });
  listEl.replaceChildren(fragment);
}

export function renderBookmarksBar(
  container: HTMLElement,
  items: readonly BookmarkBarItem[],
  onOpen: (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void,
): void {
  const fragment = document.createDocumentFragment();

  for (const item of items) {
    const anchor = document.createElement('a');
    anchor.className = 'bm-pill';
    const navigable = isNavigableUrl(item.url);
    if (navigable) anchor.href = item.url;
    else anchor.setAttribute('aria-disabled', 'true');
    anchor.setAttribute('aria-description', item.url);

    // Chromium blocks direct navigation to internal schemes (e.g. chrome://) from extension pages.
    if (navigable && !isHttpUrl(item.url)) {
      const entry: UnifiedEntry = { kind: 'bookmark', title: item.title, url: item.url };
      const fileUrl = isFileUrl(item.url);
      anchor.addEventListener('click', (event) => {
        if (!fileUrl && (event.shiftKey || event.altKey)) return;
        event.preventDefault();
        onOpen(entry, { openInNewTab: event.ctrlKey || event.metaKey });
      });
      anchor.addEventListener('auxclick', (event) => {
        if (event.button === 1) {
          event.preventDefault();
          onOpen(entry, { openInNewTab: true });
        }
      });
    }

    anchor.appendChild(createFaviconImg(item.url));

    const label = document.createElement('span');
    label.textContent = item.title;
    anchor.appendChild(label);

    fragment.appendChild(anchor);
  }

  container.replaceChildren(fragment);
}

export function updateActiveSearchResult(
  listEl: HTMLUListElement,
  inputEl: HTMLInputElement,
  prevIndex: number,
  nextIndex: number,
): void {
  const prevRow = listEl.children.item(prevIndex);
  if (prevRow instanceof HTMLElement) {
    prevRow.classList.remove('active');
    prevRow.setAttribute('aria-selected', 'false');
  }

  const nextRow = listEl.children.item(nextIndex);
  if (nextRow instanceof HTMLElement) {
    nextRow.classList.add('active');
    nextRow.setAttribute('aria-selected', 'true');
    nextRow.scrollIntoView({ block: 'nearest' });
    inputEl.setAttribute('aria-activedescendant', nextRow.id);
  } else {
    inputEl.removeAttribute('aria-activedescendant');
  }
}

export function legacyLabel(folder: LegacyFolder, index: number) {
  const source =
    folder.source === 'web'
      ? t('ローカル保存', 'Local storage')
      : t('拡張機能', 'Extension storage');
  const name = folder.name || t('名前のないフォルダー', 'Unnamed folder');
  return {
    name,
    detail: source + ' #' + (index + 1) + ' · ' + quantity(folder.tabs.length, '件', 'link'),
  };
}

export function renderLegacyFolders(
  list: HTMLElement,
  folders: LegacyFolder[],
  onDelete: (folder: LegacyFolder, index: number) => void,
) {
  const expanded = new Set(
    Array.from(list.querySelectorAll<HTMLElement>('details[open]'), (el) => el.dataset.key),
  );
  const fragment = document.createDocumentFragment();
  folders.forEach((folder, index) => {
    const { name, detail } = legacyLabel(folder, index);
    const row = document.createElement('details');
    row.dataset.key = folder.source + ':' + folder.id;
    row.open = expanded.has(row.dataset.key);
    const summary = document.createElement('summary');
    const title = document.createElement('span');
    title.textContent = name;
    const caption = document.createElement('small');
    caption.textContent = detail;
    summary.append(title, caption);
    row.append(summary);
    const pages = document.createElement('ul');
    for (const tab of folder.tabs) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = tab.title.trim() || tab.url;
      item.append(label);
      const address = document.createElement(isHttpUrl(tab.url) ? 'a' : 'span');
      if (address instanceof HTMLAnchorElement) address.href = tab.url;
      address.textContent = tab.url;
      item.append(address);
      pages.append(item);
    }
    if (!folder.tabs.length || folder.incomplete) {
      const info = document.createElement('li');
      info.textContent = folder.incomplete
        ? t('読み取れないデータがあります。', 'Some data could not be read.')
        : t('リンクはありません', 'No links');
      pages.append(info);
    }
    const button = document.createElement('button');
    button.className = 'btn-secondary legacy-delete';
    button.textContent = t('このフォルダーを削除', 'Delete this folder');
    button.setAttribute('aria-label', button.textContent + ' · ' + name + ' · ' + detail);
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => onDelete(folder, index));
    row.append(pages, button);
    fragment.append(row);
  });
  list.replaceChildren(fragment);
}
