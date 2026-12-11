import { attachFaviconContrast } from './favicon-contrast';
import { t, quantity } from './language';
import { formatHost, getFaviconUrl, isFileUrl, isHttpUrl } from './services/browser-data';
import {
  computeSonnerSwipeOffset,
  getSwipeDragThreshold,
  shouldDismissSonnerSwipe,
  TOAST_GAP_PX,
} from './toast-timer';
import type { BookmarkBarItem, SavedCategory, EntryKind, UnifiedEntry } from './types';

const BADGE_META: Record<EntryKind, { cls: string; label: string; ja: string }> = {
  tab: { cls: 'badge-tab', label: 'Tab', ja: 'タブ' },
  closed: { cls: 'badge-closed', label: 'Closed', ja: '最近閉じたタブ' },
  bookmark: { cls: 'badge-bm', label: 'Bookmark', ja: 'ブックマーク' },
  history: { cls: 'badge-hist', label: 'History', ja: '履歴' },
  top: { cls: 'badge-hist', label: 'Top', ja: 'よく見るサイト' },
};

export interface RowRenderOptions {
  showBadge?: boolean;
  showUrl?: boolean;
  isActive?: boolean;
  optionId?: string;
  onOpen: (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void;
  onClose?: () => void;
}

export function getSearchOptionId(index: number): string {
  return `search-option-${index}`;
}

export function observeDashboardLayout(grid: HTMLElement) {
  const panels = Array.from(grid.querySelectorAll<HTMLElement>('.panel'));
  const observer = new ResizeObserver(() => {
    const heights = panels.map((panel) => panel.offsetHeight);
    const tallest = Math.max(...heights);
    if (!tallest) return;
    const index = heights.indexOf(tallest);
    panels.forEach((panel, i) => panel.classList.toggle('panel-tallest', i === index));
  });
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

export function renderRow(entry: UnifiedEntry, options: RowRenderOptions): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `item-row${options.isActive ? ' active' : ''}`;
  if (options.optionId) {
    li.id = options.optionId;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', options.isActive ? 'true' : 'false');
  } else {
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

  if (options.showUrl) {
    const urlEl = document.createElement('span');
    urlEl.className = 'item-url';
    urlEl.textContent = formatHost(entry.url);
    main.appendChild(urlEl);
  }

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

export function renderCategoryChoices(container: HTMLElement, tabs: readonly BookmarkBarItem[]) {
  const fragment = document.createDocumentFragment();
  tabs.forEach((tab, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = String(index);
    label.title = tab.url;
    label.append(input, tab.title);
    fragment.append(label);
  });
  if (!tabs.length) fragment.append(t('保存できるタブがありません', 'No tabs available to save'));
  container.replaceChildren(fragment);
}

export function renderSavedList(
  container: HTMLElement,
  categories: readonly SavedCategory[],
  options: {
    always: boolean;
    expanded: ReadonlySet<string>;
    toggle: (id: string) => void;
    openAll: (category: SavedCategory) => void;
    addPage: (category: SavedCategory) => void;
    editPage: (category: SavedCategory, index: number) => void;
    removePage: (category: SavedCategory, index: number) => void;
    rename: (category: SavedCategory) => void;
    remove: (category: SavedCategory) => void;
    open: RowRenderOptions['onOpen'];
  },
) {
  const focusedId = container.contains(document.activeElement) ? document.activeElement?.id : null;
  const fragment = document.createDocumentFragment();
  for (const category of categories) {
    const head = document.createElement('div');
    head.className = 'saved-row';
    const shown = options.always || options.expanded.has(category.id);
    const label = document.createElement(options.always ? 'strong' : 'button');
    label.textContent = category.name;
    label.className = 'category-title';
    label.title = category.name;
    const members = document.createElement('ul');
    members.id = 'members-' + category.id;
    members.className = 'item-list saved-members';
    members.hidden = !shown;
    if (label instanceof HTMLButtonElement) {
      label.id = 'toggle-' + category.id;
      label.setAttribute('aria-expanded', String(shown));
      label.setAttribute('aria-controls', members.id);
      label.addEventListener('click', () => options.toggle(category.id));
    }
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = quantity(category.tabs.length, 'ページ', 'page');
    const bulk = document.createElement('button');
    bulk.textContent = t('全ページを開く', 'Open all pages');
    bulk.disabled = !category.tabs.length;
    bulk.addEventListener('click', () => options.openAll(category));
    const actions = document.createElement('details');
    actions.className = 'set-actions';
    actions.name = 'set-actions';
    const trigger = document.createElement('summary');
    trigger.id = 'actions-' + category.id;
    trigger.textContent = '•••';
    trigger.title = t(
      '「' + category.name + '」のその他の操作',
      'More actions for “' + category.name + '”',
    );
    trigger.setAttribute('aria-label', trigger.title);
    const menu = document.createElement('div');
    menu.className = 'folder-menu';
    const addPage = document.createElement('button');
    addPage.textContent = t('ページを追加', 'Add page');
    addPage.addEventListener('click', () => {
      actions.open = false;
      trigger.focus();
      options.addPage(category);
    });
    const rename = document.createElement('button');
    rename.textContent = t('名前を変更', 'Rename');
    rename.addEventListener('click', () => {
      actions.open = false;
      trigger.focus();
      options.rename(category);
    });
    const remove = document.createElement('button');
    remove.textContent = t('フォルダーを削除', 'Delete folder');
    remove.setAttribute(
      'aria-label',
      t('フォルダー「' + category.name + '」を削除', 'Delete folder “' + category.name + '”'),
    );
    remove.addEventListener('click', () => {
      actions.open = false;
      trigger.focus();
      options.remove(category);
    });
    menu.append(addPage, rename, remove);
    actions.append(trigger, menu);
    const heading = document.createElement('div');
    heading.className = 'folder-heading';
    heading.append(label, count);
    head.append(heading, bulk, actions);
    if (shown) {
      category.tabs.forEach((tab, index) => {
        const row = document.createElement('li');
        row.className = 'item-row';
        const link = document.createElement('a');
        link.className = 'saved-page-link';
        link.id = 'link-page-' + category.id + '-' + index;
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
        address.textContent = formatHost(tab.url);
        text.append(title, address);
        link.append(createFaviconImg(tab.url), text);
        row.append(link);
        const controls = document.createElement('div');
        controls.className = 'page-actions';
        for (const action of ['edit', 'delete'] as const) {
          const button = document.createElement('button');
          button.type = 'button';
          button.id = action + '-page-' + category.id + '-' + index;
          const editing = action === 'edit';
          button.title = editing
            ? t('ページを編集', 'Edit page')
            : t('フォルダーから削除', 'Remove from folder');
          button.setAttribute(
            'aria-label',
            editing
              ? t('「' + tab.title + '」を編集', 'Edit “' + tab.title + '”')
              : t(
                  '「' + tab.title + '」をフォルダーから削除',
                  'Remove “' + tab.title + '” from folder',
                ),
          );
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.setAttribute('aria-hidden', 'true');
          const path = document.createElementNS(svg.namespaceURI, 'path');
          path.setAttribute(
            'd',
            editing
              ? 'M4 20l4.5-1 12-12a1.8 1.8 0 0 0-3.5-3l-12 12L4 20ZM15.5 6.5l3 3'
              : 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
          );
          svg.append(path);
          button.append(svg);
          button.addEventListener('click', () =>
            editing ? options.editPage(category, index) : options.removePage(category, index),
          );
          controls.append(button);
        }
        row.append(controls);
        members.append(row);
      });
      if (!category.tabs.length)
        members.append(createEmptyItem(t('保存したページはありません', 'No saved pages'), false));
    }
    const folder = document.createElement('div');
    folder.className = 'saved-folder';
    folder.setAttribute('role', 'group');
    folder.setAttribute('aria-label', category.name);
    folder.append(head, members);
    fragment.append(folder);
  }
  if (!categories.length) fragment.append(t('保存したフォルダーはありません', 'No saved folders'));
  container.replaceChildren(fragment);
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
}

export interface FileUrlToastItem {
  id: string;
  key: string;
  urls: readonly string[];
  copied: boolean;
  copyFailed?: boolean;
}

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
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M3 3l6 6M9 3l-6 6');
  svg.append(path);
  return svg;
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

function updateToastElementContent(li: HTMLLIElement, item: FileUrlToastItem): void {
  const isMultiple = item.urls.length > 1;
  const primaryUrl = item.urls[0] ?? '';

  const message = li.querySelector('.toast-message');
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

  const urlEl = li.querySelector<HTMLElement>('.toast-url');
  if (urlEl) {
    urlEl.title = item.urls.join('\n');
    urlEl.textContent = isMultiple
      ? `${primaryUrl} (${t(`ほか${item.urls.length - 1}件`, `+${item.urls.length - 1} more`)})`
      : primaryUrl;
  }

  const actionBtn = li.querySelector<HTMLButtonElement>('.toast-action-btn');
  if (actionBtn) {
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

  const closeBtn = li.querySelector<HTMLButtonElement>('.toast-close-btn');
  if (closeBtn) {
    const closeTitle = t('閉じる', 'Dismiss');
    closeBtn.title = closeTitle;
    closeBtn.setAttribute('aria-label', t('通知を閉じる', 'Dismiss notification'));
  }
}

function createToastElement(item: FileUrlToastItem, handlers: ToastStackHandlers): HTMLLIElement {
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

  inner.append(body, actionBtn);
  li.append(closeBtn, inner);

  updateToastElementContent(li, item);
  attachToastSwipeHandlers(li, item.id, handlers);

  return li;
}

export function renderToastStack(
  toaster: HTMLElement,
  items: readonly FileUrlToastItem[],
  handlers: ToastStackHandlers,
): void {
  const existingById = getToasterElementMap(toaster);
  const activeElements: HTMLLIElement[] = [];
  const newlyCreated: HTMLLIElement[] = [];

  for (const item of items) {
    let li = existingById.get(item.id);
    if (li && li.dataset.removed !== 'true') {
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
  if (!li || li.dataset.removed === 'true') return null;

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
