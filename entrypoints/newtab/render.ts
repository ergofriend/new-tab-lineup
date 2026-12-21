import { type LegacyFolder, isFolder, type BookmarkFolder } from './services/browser-data';
import { attachFaviconContrast } from './favicon-contrast';
import { t, quantity } from './language';
import { getEntryIdentity } from './search';
import { formatHost, getFaviconUrl, isFileUrl, isHttpUrl } from './services/browser-data';
import {
  computeSonnerSwipeOffset,
  getSwipeDragThreshold,
  shouldDismissSonnerSwipe,
  TOAST_GAP_PX,
} from './toast-timer';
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
  return img;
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

export function renderUrlTooltip(tooltip: HTMLElement, target: HTMLElement) {
  const title = target.querySelector<HTMLElement>('.item-title, .bm-pill > span');
  const address = target.getAttribute('aria-description') ?? '';
  tooltip.textContent =
    title && title.scrollWidth > title.clientWidth ? `${title.textContent}\n${address}` : address;
  tooltip.hidden = false;
  tooltip.scrollTop = 0;
  const box = target.getBoundingClientRect();
  const margin = 8;
  // Chrome includes the reserved scrollbar gutter in the root's clientWidth.
  const width = document.body.clientWidth;
  const height = document.documentElement.clientHeight;
  const above = box.top - margin;
  const below = height - box.bottom - margin;
  const top =
    above >= tooltip.offsetHeight + margin || above > below
      ? box.top - margin - tooltip.offsetHeight
      : box.bottom + margin;
  tooltip.style.left =
    Math.max(margin, Math.min(box.left, width - margin - tooltip.offsetWidth)) + 'px';
  tooltip.style.top =
    Math.max(margin, Math.min(top, height - margin - tooltip.offsetHeight)) + 'px';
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
    anchor.href = item.url;
    anchor.setAttribute('aria-description', item.url);

    // Chromium blocks direct navigation to internal schemes (e.g. chrome://) from extension pages.
    if (!isHttpUrl(item.url)) {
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

function createStrokeIconSvg(
  size: number,
  paths: readonly string[],
  options: { className?: string; strokeWidth?: string; viewBox?: string } = {},
): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', options.viewBox ?? '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', options.strokeWidth ?? '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (options.className) svg.setAttribute('class', options.className);
  for (const d of paths) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function createFolderIconSvg(size = 18, className = 'folder-icon'): SVGSVGElement {
  return createStrokeIconSvg(
    size,
    ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z'],
    { className },
  );
}

function createChevronIconSvg(): SVGSVGElement {
  return createStrokeIconSvg(14, ['M9 6l6 6-6 6'], {
    className: 'folder-chevron',
    strokeWidth: '1.8',
  });
}

export function createAlertIconSvg(size = 15, className = 'alert-icon'): SVGSVGElement {
  const svg = createStrokeIconSvg(size, ['M12 8v4', 'M12 16h.01'], {
    className,
    strokeWidth: '1.8',
  });
  const circle = document.createElementNS(svg.namespaceURI, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9');
  svg.append(circle);
  return svg;
}

export function folderName(folder: BookmarkFolder) {
  return folder.title.trim() ? folder.title : t('名前のないフォルダー', 'Unnamed folder');
}

export const MAX_BULK_LINKS = 50;
export const CONFIRM_BULK_LINKS = 10;
const rowBatchSize = 48;

export function renderFolder(
  card: HTMLElement,
  folder: BookmarkFolder,
  options: {
    path: string;
    nested: boolean;
    back: () => void;
    enter: (child: BookmarkFolder) => void;
    open: RowRenderOptions['onOpen'];
    busy: boolean;
    unavailable: boolean;
    showPath: (path: string) => void;
    openAll: (links: BookmarkBarItem[], path: string) => void;
    onRowsReady: () => void;
  },
) {
  const id = card.dataset.folderId!;
  const entries = folder.children.filter((node) => node.url || isFolder(node));
  const links = entries.flatMap((node) => (node.url ? [{ title: node.title, url: node.url }] : []));
  const name = folderName(folder);
  const head = document.createElement('div');
  head.className = 'saved-row';
  if (options.nested) {
    const back = document.createElement('button');
    back.id = 'back-' + id;
    back.className = 'btn-ghost folder-back';
    back.setAttribute('aria-label', t('親フォルダーに戻る', 'Back to parent folder'));
    back.append(createStrokeIconSvg(18, ['M20 12H4m7-7-7 7 7 7']));
    back.addEventListener('click', options.back);
    head.append(back);
  }
  const label = document.createElement('h3');
  label.className = 'category-title';
  label.id = 'heading-' + id;
  label.tabIndex = 0;
  label.setAttribute('aria-label', name);
  const nameLabel = document.createElement('span');
  nameLabel.className = 'category-name';
  nameLabel.textContent = name;
  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = quantity(entries.length, '件', 'item');
  const path = document.createElement('span');
  path.className = 'folder-path';
  path.id = 'path-' + id;
  path.textContent = options.path;
  count.id = 'page-count-' + id;
  label.setAttribute('aria-describedby', count.id + ' ' + path.id);
  if (!options.nested) label.append(createFolderIconSvg());
  label.append(nameLabel, count);
  const bulk = document.createElement('button');
  bulk.id = 'open-all-' + id;
  bulk.className = 'btn-ghost open-all-btn';
  const bulkLabel = document.createElement('span');
  const countToOpen = Math.min(MAX_BULK_LINKS, links.length);
  const action =
    links.length > MAX_BULK_LINKS
      ? t(
          '直下の先頭' + countToOpen + '件を開く（全' + links.length + '件）',
          'Open first ' + countToOpen + ' of ' + links.length + ' direct links',
        )
      : t(
          '直下のリンクを開く（' + links.length + '件）',
          'Open direct links (' + links.length + ')',
        );
  bulkLabel.textContent = action;
  bulk.append(
    createStrokeIconSvg(18, [
      'M15 3h6v6m0-6-8 8',
      'M11 4H9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-2',
      'M3 9v10a2 2 0 0 0 2 2h10',
    ]),
    bulkLabel,
  );

  bulk.dataset.empty = String(!links.length);
  bulk.disabled = options.unavailable || !links.length;
  bulk.setAttribute('aria-disabled', String(bulk.disabled || options.busy));
  bulk.setAttribute('aria-label', name + ' · ' + action);
  if (links.length >= CONFIRM_BULK_LINKS) bulk.setAttribute('aria-haspopup', 'dialog');
  bulk.addEventListener('click', () => options.openAll(links, options.path));
  const info = document.createElement('button');
  info.id = 'info-' + id;
  info.className = 'btn-ghost folder-info';
  info.setAttribute('aria-label', t('フォルダーの場所を表示', 'Show folder path'));
  info.setAttribute('aria-haspopup', 'dialog');
  info.append(createStrokeIconSvg(18, ['M12 11v5m0-9v.2', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0']));
  info.addEventListener('click', () => options.showPath(options.path));
  const top = document.createElement('button');
  top.id = 'top-' + id;
  top.className = 'folder-top';
  top.title = t('先頭に戻る', 'Back to top');
  top.setAttribute('aria-label', top.title);
  top.setAttribute('aria-controls', 'members-' + id);
  top.append(createStrokeIconSvg(18, ['M12 20V4m-7 7 7-7 7 7']));
  top.hidden = true;
  top.inert = true;
  head.append(label, path, info, bulk);
  const body = document.createElement('div');
  body.className = 'folder-body';
  const members = document.createElement('ul');
  members.id = 'members-' + id;
  members.className = 'item-list saved-members';
  members.setAttribute('aria-labelledby', label.id);
  members.tabIndex = 0;
  const total = entries.length;
  members.style.setProperty('--item-count', String(total));
  const updateTop = () => {
    // Wait for a row to pass, then keep the control available until the very top.
    const hide = top.hidden
      ? members.scrollTop < (members.firstElementChild?.clientHeight || 1)
      : members.scrollTop <= 0;
    if (hide === top.hidden) return;
    if (hide && document.activeElement === top) members.focus({ preventScroll: true });
    top.inert = hide;
    top.hidden = hide;
  };
  top.addEventListener('click', () => {
    members.scrollTo({ top: 0, behavior: 'instant' });
    members.focus({ preventScroll: true });
    updateTop();
  });
  // Keep keyboard jumps local, including when the list is already at its boundary.
  members.addEventListener('keydown', (event) => {
    if (
      event.target !== members ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    if (event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    members.scrollTo({ top: event.key === 'Home' ? 0 : members.scrollHeight, behavior: 'instant' });
  });
  let timer = 0;
  members.addEventListener(
    'scroll',
    () => {
      updateTop();
      members.classList.add('scrolling');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => members.classList.remove('scrolling'), 800);
    },
    { passive: true },
  );
  let cursor = 0;
  function appendRows() {
    if (cursor && !members.isConnected) return;
    const rows = document.createDocumentFragment();
    const end = Math.min(total, cursor + rowBatchSize);
    for (; cursor < end; cursor++) {
      const node = entries[cursor];
      const row = document.createElement('li');
      row.className = 'item-row';
      if (isFolder(node)) {
        const button = document.createElement('button');
        button.className = 'child-folder';
        button.id = 'child-' + node.id;
        const text = document.createElement('span');
        text.className = 'category-name';
        const childName = folderName(node);
        button.setAttribute('aria-label', childName);
        button.title = childName;
        const chars = Array.from(childName);
        text.textContent = chars.length > 14 ? chars.slice(0, -5).join('') : childName;
        const suffix = document.createElement('span');
        suffix.className = 'folder-suffix';
        suffix.textContent = chars.length > 14 ? chars.slice(-5).join('') : '';
        const labelText = document.createElement('span');
        labelText.className = 'folder-label';
        labelText.append(text, suffix);
        button.append(createFolderIconSvg(), labelText, createChevronIconSvg());
        button.addEventListener('click', () => options.enter(node));
        row.append(button);
      } else if (node.url) {
        const tab = { title: node.title || formatHost(node.url), url: node.url };
        const link = document.createElement('a');
        link.className = 'saved-page-link';
        link.id = 'link-page-' + node.id;
        link.href = tab.url;
        const entry = { kind: 'bookmark', ...tab } as const;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          options.open(entry, { openInNewTab: event.ctrlKey || event.metaKey });
        });
        link.addEventListener('auxclick', (event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          options.open(entry, { openInNewTab: true });
        });
        const text = document.createElement('span');
        text.className = 'item-main';
        const title = document.createElement('span');
        title.className = 'item-title';
        title.textContent = tab.title;
        const address = document.createElement('span');
        address.className = 'item-url';
        address.textContent = listAddress(link, tab.url);
        text.append(title, address);
        link.append(createFaviconImg(tab.url), text);
        row.append(link);
      }
      rows.append(row);
    }
    if (cursor < total) {
      members.append(rows);
      members.setAttribute('aria-busy', 'true');
      requestAnimationFrame(appendRows);
      return;
    }
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.className = 'saved-members-empty';
      empty.textContent = t('このフォルダーは空です', 'This folder is empty');
      rows.append(empty);
    }
    members.append(rows);
    if (members.hasAttribute('aria-busy')) {
      members.removeAttribute('aria-busy');
      options.onRowsReady();
    }
  }
  card.setAttribute('aria-label', options.path);
  body.append(top, members);
  card.replaceChildren(head, body);
  appendRows();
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

export function renderFolderPlaceholder(unavailable: boolean) {
  const empty = document.createElement('div');
  empty.className = 'saved-empty-card';
  const message = document.createElement('p');
  message.className = 'saved-empty-title';
  message.textContent = unavailable
    ? t('ブックマークを読み込めませんでした', 'Could not load bookmarks')
    : t('ブックマークフォルダーはありません', 'No bookmark folders yet');
  const hint = document.createElement('p');
  hint.className = 'saved-empty-desc';
  hint.textContent = unavailable
    ? t(
        'ブラウザのブックマーク権限を確認してください。',
        'Check bookmark permissions in your browser.',
      )
    : t(
        'ブラウザでフォルダーを作成すると、ここに表示されます。',
        'Folders you create in your browser appear here.',
      );
  empty.append(createFolderIconSvg(), message, hint);
  return empty;
}
export interface FileUrlToastItem {
  kind?: 'file-url';
  id: string;
  key: string;
  urls: readonly string[];
  copied: boolean;
  copyFailed?: boolean;
}

export interface StatusToastItem {
  kind: 'status';
  id: string;
  key: string;
  messageJa: string;
  messageEn: string;
  tone?: 'default' | 'error';
}

export type ToastItem = FileUrlToastItem | StatusToastItem;

export interface ToastStackHandlers {
  onCopy: (id: string) => void;
  onDismiss: (id: string, options?: { swipeOut?: boolean }) => void;
  onSwipeStart?: () => void;
  onSwipeEnd?: () => void;
}

const activeSwipeCancels = new WeakMap<HTMLElement, () => boolean>();
const toasterElements = new WeakMap<HTMLElement, Map<string, HTMLLIElement>>();

function getToasterElementMap(toaster: HTMLElement): Map<string, HTMLLIElement> {
  let map = toasterElements.get(toaster);
  if (!map) {
    map = new Map<string, HTMLLIElement>();
    toasterElements.set(toaster, map);
  }
  return map;
}

function createCloseIconSvg(): SVGSVGElement {
  return createStrokeIconSvg(12, ['M3 3l6 6M9 3l-6 6'], {
    viewBox: '0 0 12 12',
    strokeWidth: '1.5',
  });
}

function attachToastSwipeHandlers(
  li: HTMLLIElement,
  id: string,
  handlers: ToastStackHandlers,
): void {
  let activePointerId: number | null = null;
  let pointerType = 'mouse';
  let startY = 0;
  let lastY = 0;
  let startTime = 0;
  let dragging = false;
  let lastDirection: 'down' | 'up' = 'down';
  let suppressClick = false;

  const cancelDrag = (): boolean => {
    if (activePointerId === null && !dragging) return false;
    const wasDragging = dragging;
    const pid = activePointerId;
    activePointerId = null;
    dragging = false;
    li.dataset.swiping = 'false';
    li.style.setProperty('--swipe-y', '0px');
    li.style.removeProperty('--swipe-opacity');
    if (pid !== null && li.hasPointerCapture?.(pid)) {
      li.releasePointerCapture?.(pid);
    }
    if (wasDragging) {
      handlers.onSwipeEnd?.();
    }
    return wasDragging;
  };

  activeSwipeCancels.set(li, cancelDrag);

  li.addEventListener('click', (event) => {
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }
  });

  li.addEventListener('pointerdown', (event) => {
    if (li.dataset.removed === 'true') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;

    activePointerId = event.pointerId;
    pointerType = event.pointerType || 'mouse';
    startY = event.clientY;
    lastY = event.clientY;
    startTime = performance.now();
    dragging = false;
    lastDirection = 'down';
  });

  li.addEventListener('pointermove', (event) => {
    if (activePointerId === null || event.pointerId !== activePointerId) return;
    const rawDeltaY = event.clientY - startY;

    if (!dragging) {
      if (Math.abs(rawDeltaY) < getSwipeDragThreshold(pointerType)) return;
      dragging = true;
      li.dataset.swiping = 'true';
      li.setPointerCapture?.(event.pointerId);
      handlers.onSwipeStart?.();
    }

    if (event.clientY > lastY) lastDirection = 'down';
    else if (event.clientY < lastY) lastDirection = 'up';
    lastY = event.clientY;

    const offsetY = computeSonnerSwipeOffset(rawDeltaY);
    li.style.setProperty('--swipe-y', `${offsetY}px`);
    li.style.setProperty(
      '--swipe-opacity',
      String(offsetY > 0 ? Math.max(0.2, 1 - offsetY / 160) : 1),
    );
  });

  li.addEventListener('pointerup', (event) => {
    if (activePointerId === null || event.pointerId !== activePointerId) return;
    const pid = activePointerId;
    activePointerId = null;

    if (!dragging) return;
    dragging = false;
    li.dataset.swiping = 'false';
    if (li.hasPointerCapture?.(pid)) {
      li.releasePointerCapture?.(pid);
    }
    handlers.onSwipeEnd?.();

    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);

    const rawDeltaY = event.clientY - startY;
    const durationMs = performance.now() - startTime;
    if (shouldDismissSonnerSwipe({ deltaY: rawDeltaY, durationMs, lastDirection })) {
      handlers.onDismiss(id, { swipeOut: true });
      return;
    }

    li.style.setProperty('--swipe-y', '0px');
    li.style.removeProperty('--swipe-opacity');
  });

  li.addEventListener('pointercancel', (event) => {
    if (activePointerId !== null && event.pointerId === activePointerId) {
      cancelDrag();
    }
  });
}

function updateToastElementContent(li: HTMLLIElement, item: ToastItem): void {
  const iconEl = li.querySelector<HTMLElement>('.toast-icon');
  const message = li.querySelector('.toast-message');
  const urlEl = li.querySelector<HTMLElement>('.toast-url');
  const actionBtn = li.querySelector<HTMLButtonElement>('.toast-action-btn');
  const closeBtn = li.querySelector<HTMLButtonElement>('.toast-close-btn');

  if (closeBtn) {
    const closeTitle = t('閉じる', 'Dismiss');
    closeBtn.title = closeTitle;
    closeBtn.setAttribute('aria-label', t('通知を閉じる', 'Dismiss notification'));
  }

  if (item.kind === 'status') {
    const tone = item.tone ?? 'default';
    li.dataset.tone = tone;
    li.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    li.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
    if (iconEl) {
      if (tone === 'error') {
        if (!iconEl.querySelector('svg')) iconEl.replaceChildren(createAlertIconSvg(16));
        iconEl.hidden = false;
      } else {
        iconEl.hidden = true;
      }
    }
    if (message) {
      message.textContent = t(item.messageJa, item.messageEn);
    }
    if (urlEl) {
      urlEl.textContent = '';
      urlEl.setAttribute('aria-description', '');
      urlEl.hidden = true;
    }
    if (actionBtn) {
      actionBtn.hidden = true;
    }
    return;
  }

  li.dataset.tone = 'default';
  li.setAttribute('role', 'status');
  li.setAttribute('aria-live', 'polite');
  if (iconEl) {
    iconEl.hidden = true;
  }

  const isMultiple = item.urls.length > 1;
  const primaryUrl = item.urls[0] ?? '';

  if (message) {
    message.textContent = isMultiple
      ? t(
          `ブラウザの制限で ${item.urls.length} 件の file:// を直接開けません`,
          `Browser restrictions prevent opening ${item.urls.length} file:// links`,
        )
      : t(
          'ブラウザの制限で file:// を直接開けません',
          'Browser restrictions prevent opening file:// links',
        );
  }

  if (urlEl) {
    urlEl.hidden = false;
    urlEl.setAttribute('aria-description', item.urls.join('\n'));
    urlEl.textContent = isMultiple
      ? `${primaryUrl} (${t(`ほか${item.urls.length - 1}件`, `+${item.urls.length - 1} more`)})`
      : primaryUrl;
  }

  if (actionBtn) {
    actionBtn.hidden = false;
    actionBtn.classList.toggle('is-copied', item.copied);
    if (item.copied) {
      actionBtn.textContent = t('コピー済み', 'Copied');
    } else if (item.copyFailed) {
      actionBtn.textContent = t('コピー失敗', 'Copy failed');
    } else {
      actionBtn.textContent = isMultiple
        ? t('URL をコピー', 'Copy URLs')
        : t('URL をコピー', 'Copy URL');
    }
    actionBtn.setAttribute(
      'aria-label',
      isMultiple
        ? t(
            `${item.urls.length} 件の file:// URL をコピー`,
            `Copy ${item.urls.length} file:// URLs`,
          )
        : t(`${primaryUrl} をコピー`, `Copy ${primaryUrl}`),
    );
  }
}

function createToastElement(item: ToastItem, handlers: ToastStackHandlers): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'toast';
  li.setAttribute('role', 'status');
  li.setAttribute('aria-live', 'polite');
  li.setAttribute('aria-atomic', 'true');
  li.dataset.toastId = item.id;
  li.dataset.mounted = 'false';
  li.dataset.swiping = 'false';
  li.dataset.removed = 'false';
  li.style.setProperty('--swipe-y', '0px');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.append(createCloseIconSvg());
  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.onDismiss(item.id);
  });

  const inner = document.createElement('div');
  inner.className = 'toast-inner';

  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.hidden = true;

  const body = document.createElement('div');
  body.className = 'toast-body';

  const message = document.createElement('p');
  message.className = 'toast-message';

  const urlEl = document.createElement('span');
  urlEl.className = 'toast-url';

  body.append(message, urlEl);

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'toast-action-btn';
  actionBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.onCopy(item.id);
  });

  inner.append(iconEl, body, actionBtn);
  li.append(closeBtn, inner);

  updateToastElementContent(li, item);
  attachToastSwipeHandlers(li, item.id, handlers);

  return li;
}

export function renderToastStack(
  toaster: HTMLElement,
  items: readonly ToastItem[],
  handlers: ToastStackHandlers,
): void {
  const existingById = getToasterElementMap(toaster);
  const activeElements: HTMLLIElement[] = [];
  const newlyCreated: HTMLLIElement[] = [];

  for (const item of items) {
    let li = existingById.get(item.id);
    if (li) {
      updateToastElementContent(li, item);
    } else {
      li = createToastElement(item, handlers);
      existingById.set(item.id, li);
      toaster.appendChild(li);
      newlyCreated.push(li);
    }
    activeElements.push(li);
  }

  let cumulativeOffset = 0;
  activeElements.forEach((li, index) => {
    li.dataset.index = String(index);
    li.dataset.front = String(index === 0);
    li.style.setProperty('--index', String(index));
    li.style.setProperty('--z-index', String(activeElements.length - index));
    li.style.setProperty('--offset', `${cumulativeOffset}px`);
    const height = li.offsetHeight || 64;
    cumulativeOffset += height + TOAST_GAP_PX;
  });

  for (const li of newlyCreated) {
    li.getBoundingClientRect?.();
    li.dataset.mounted = 'true';
  }
}

export function markToastRemoving(
  toaster: HTMLElement,
  id: string,
  options?: { swipeOut?: boolean },
): HTMLLIElement | null {
  const existingById = getToasterElementMap(toaster);
  const li = existingById.get(id);
  if (!li) return null;

  existingById.delete(id);
  li.dataset.removed = 'true';
  if (options?.swipeOut) {
    li.dataset.swipeOut = 'true';
  }
  li.inert = true;
  return li;
}

export function cancelActiveToastSwipe(toaster: HTMLElement): boolean {
  let cancelled = false;
  for (const li of getToasterElementMap(toaster).values()) {
    const cancel = activeSwipeCancels.get(li);
    if (cancel?.()) cancelled = true;
  }
  return cancelled;
}
