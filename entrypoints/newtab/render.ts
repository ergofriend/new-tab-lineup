import { attachFaviconContrast } from './favicon-contrast';
import { t, quantity } from './language';
import { formatHost, getFaviconUrl, isHttpUrl } from './services/browser-data';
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
      anchor.addEventListener('click', (event) => {
        if (event.shiftKey || event.altKey) return;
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
