import type { PageLimit } from './services/browser-data';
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

function createStrokeIconSvg(
  size: number,
  paths: readonly string[],
  options: { className?: string; strokeWidth?: string } = {},
): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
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

function createMoreIconSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const cx of ['5', '12', '19']) {
    const circle = document.createElementNS(svg.namespaceURI, 'circle');
    circle.setAttribute('cx', cx);
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '1.6');
    svg.append(circle);
  }
  return svg;
}

function createPlusIconSvg(size = 15): SVGSVGElement {
  return createStrokeIconSvg(size, ['M12 5v14M5 12h14'], { strokeWidth: '1.9' });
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

export function renderCategoryChoices(
  container: HTMLElement,
  tabs: readonly (BookmarkBarItem & { favIconUrl?: string })[],
) {
  const fragment = document.createDocumentFragment();
  tabs.forEach((tab, index) => {
    const label = document.createElement('label');
    label.className = 'choice-row';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = String(index);
    label.title = `${tab.title}\n${tab.url}`;

    const text = document.createElement('span');
    text.className = 'choice-text';
    const title = document.createElement('span');
    title.className = 'choice-title';
    title.textContent = tab.title;
    const host = document.createElement('span');
    host.className = 'choice-url';
    host.textContent = formatHost(tab.url, { decodePath: true });
    text.append(title, host);

    label.append(input, createFaviconImg(tab.url, tab.favIconUrl), text);
    fragment.append(label);
  });
  if (!tabs.length) {
    const empty = document.createElement('div');
    empty.className = 'choice-empty';
    empty.textContent = t('保存できるタブがありません', 'No tabs available to save');
    fragment.append(empty);
  }
  container.replaceChildren(fragment);
}

// Measure only changed cards. Sparse grid placement keeps visual and tab order together.
export function createFolderLayout(container: HTMLElement) {
  const pending = new Map<HTMLElement, number>();
  const apply = onNextFrame(() => {
    if (!pending.size) return;
    for (const [folder, rows] of pending) folder.style.setProperty('--folder-rows', String(rows));
    pending.clear();
    container.classList.add('measured');
  });
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const height = entry.borderBoxSize[0]?.blockSize;
      if (!height || !(entry.target instanceof HTMLElement)) continue;
      pending.set(entry.target, Math.ceil(height / 4));
    }
    apply();
  });
  return () => {
    observer.disconnect();
    pending.clear();
    container.classList.remove('measured');
    if (container.childElementCount <= 3) return;
    for (const folder of container.children) observer.observe(folder, { box: 'border-box' });
  };
}

export function renderSavedList(
  container: HTMLElement,
  categories: readonly SavedCategory[],
  options: {
    pageLimit: PageLimit;
    expandedPages: ReadonlySet<string>;
    togglePages: (id: string) => void;
    expanded: ReadonlySet<string>;
    toggle: (id: string) => void;
    openAll: (category: SavedCategory) => void;
    addPage: (category: SavedCategory) => void;
    editPage: (category: SavedCategory, index: number) => void;
    removePage: (category: SavedCategory, index: number) => void;
    rename: (category: SavedCategory) => void;
    move: (id: string, targetId: string) => void;
    remove: (category: SavedCategory) => void;
    open: RowRenderOptions['onOpen'];
    onCreateFolder?: () => void;
  },
) {
  const focused = container.contains(document.activeElement) ? document.activeElement : null;
  const oldTrigger = focused?.closest('.set-actions')?.querySelector('summary');
  const triggerIndex = oldTrigger
    ? Array.from(container.querySelectorAll('summary')).indexOf(oldTrigger)
    : -1;
  const scrollPositions = new Map<HTMLElement, number>();
  const fragment = document.createDocumentFragment();
  for (const [folderIndex, category] of categories.entries()) {
    const head = document.createElement('div');
    head.className = 'saved-row';
    const shown = options.expanded.has(category.id);
    const label = document.createElement('button');
    label.className = 'category-title';
    label.title = category.name;
    const nameEl = document.createElement('span');
    nameEl.className = 'category-name';
    nameEl.textContent = category.name;
    const count = document.createElement('span');
    count.id = 'page-count-' + category.id;
    count.className = 'count';
    const pageCount = t(
      category.tabs.length + 'ページ',
      quantity(category.tabs.length, 'ページ', 'page'),
    );
    count.textContent = pageCount;
    label.append(createFolderIconSvg(), nameEl, count);
    const members = document.createElement('ul');
    members.id = 'members-' + category.id;
    const scrollTop = shown ? document.getElementById(members.id)?.scrollTop : 0;
    if (scrollTop) scrollPositions.set(members, scrollTop);
    members.className = 'item-list saved-members';
    members.hidden = !shown;
    label.type = 'button';
    label.id = 'toggle-' + category.id;
    label.setAttribute('aria-label', category.name);
    label.setAttribute('aria-describedby', count.id);
    label.setAttribute('aria-expanded', String(shown));
    label.setAttribute('aria-controls', members.id);
    label.append(createChevronIconSvg());
    const bulk = document.createElement('button');
    bulk.type = 'button';
    bulk.id = 'open-all-' + category.id;
    bulk.className = 'btn-ghost open-all-btn';
    const bulkLabel = document.createElement('span');
    bulkLabel.textContent = t('すべて開く', 'Open all');
    bulk.append(
      createStrokeIconSvg(18, [
        'M15 3h6v6m0-6-8 8',
        'M11 4H9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-2',
        'M3 9v10a2 2 0 0 0 2 2h10',
      ]),
      bulkLabel,
    );
    bulk.disabled = !category.tabs.length;
    bulk.setAttribute(
      'aria-label',
      category.tabs.length
        ? t(
            '「' + category.name + '」の' + pageCount + 'をすべて開く',
            'Open all ' + pageCount + ' in “' + category.name + '”',
          )
        : t(
            '「' + category.name + '」に開くページはありません',
            'No pages to open in “' + category.name + '”',
          ),
    );
    if (!category.tabs.length) {
      bulk.title = t('開くページがありません', 'No pages to open');
    }
    bulk.addEventListener('click', () => options.openAll(category));
    const actions = document.createElement('details');
    actions.className = 'set-actions';
    actions.name = 'set-actions';
    const trigger = document.createElement('summary');
    trigger.id = 'actions-' + category.id;
    trigger.className = 'btn-ghost icon-trigger';
    trigger.title = t(
      '「' + category.name + '」のその他の操作',
      'More actions for “' + category.name + '”',
    );
    trigger.setAttribute('aria-label', trigger.title);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.append(createMoreIconSvg());
    const menu = document.createElement('div');
    menu.className = 'folder-menu';
    menu.setAttribute('role', 'menu');
    const addPage = document.createElement('button');
    addPage.id = 'add-page-to-' + category.id;
    addPage.type = 'button';
    addPage.setAttribute('role', 'menuitem');
    addPage.textContent = t('ページを追加', 'Add page');
    addPage.addEventListener('click', () => {
      actions.open = false;
      trigger.focus();
      options.addPage(category);
    });
    const rename = document.createElement('button');
    rename.id = 'rename-folder-' + category.id;
    rename.type = 'button';
    rename.setAttribute('role', 'menuitem');
    rename.textContent = t('名前を変更', 'Rename');
    rename.addEventListener('click', () => {
      actions.open = false;
      trigger.focus();
      options.rename(category);
    });
    const divider = document.createElement('div');
    divider.className = 'folder-menu-divider';
    divider.setAttribute('role', 'separator');
    const remove = document.createElement('button');
    remove.id = 'remove-folder-' + category.id;
    remove.type = 'button';
    remove.className = 'menu-item-danger';
    remove.setAttribute('role', 'menuitem');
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
    menu.append(addPage, rename);
    function addMoveItem(target: SavedCategory | undefined, text: string) {
      if (!target) return;
      const button = document.createElement('button');
      button.id =
        (target === categories[folderIndex - 1] ? 'move-earlier-' : 'move-later-') + category.id;
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = text;
      button.addEventListener('click', () => {
        actions.open = false;
        trigger.focus();
        options.move(category.id, target.id);
      });
      menu.append(button);
    }
    addMoveItem(categories[folderIndex - 1], t('前へ移動', 'Move earlier'));
    addMoveItem(categories[folderIndex + 1], t('後ろへ移動', 'Move later'));
    menu.append(divider, remove);
    actions.append(trigger, menu);
    head.append(label, bulk, actions);
    const limit =
      options.pageLimit === 0 || options.pageLimit === 'all'
        ? category.tabs.length
        : options.pageLimit;
    const remaining = category.tabs.length - limit;
    const more = remaining > 0 ? document.createElement('button') : null;
    if (more) {
      more.id = 'more-pages-' + category.id;
      more.type = 'button';
      more.className = 'btn-link more-pages';
      more.hidden = !shown;
      more.setAttribute('aria-controls', members.id);
      more.addEventListener('click', () => {
        options.togglePages(category.id);
        populateMembers();
        if (options.expandedPages.has(category.id)) {
          members.querySelectorAll('a')[limit]?.focus();
        } else {
          members.scrollTop = 0;
          more.focus();
          more.scrollIntoView({ block: 'nearest' });
        }
      });
    }
    function populateMembers() {
      const full = options.expandedPages.has(category.id);
      if (more) {
        more.setAttribute('aria-expanded', String(full));
        more.textContent = full
          ? t('先頭' + limit + '件に戻す', 'Show first ' + limit)
          : t('残り' + remaining + '件を表示', 'Show ' + remaining + ' more');
      }
      const rows = document.createDocumentFragment();
      const visible = full || !more ? category.tabs : category.tabs.slice(0, limit);
      visible.forEach((tab, index) => {
        const row = document.createElement('li');
        row.className = 'item-row';
        const link = document.createElement('a');
        link.className = 'saved-page-link';
        link.id = 'link-page-' + category.id + '-' + index;
        link.href = tab.url;
        link.title = `${tab.title}\n${tab.url}`;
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
        address.textContent = formatHost(tab.url, { decodePath: true });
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
          button.className = editing
            ? 'page-action-btn page-action-edit'
            : 'page-action-btn page-action-delete';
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
        rows.append(row);
      });
      if (!category.tabs.length) {
        const emptyRow = document.createElement('li');
        emptyRow.className = 'saved-members-empty';
        const emptyText = document.createElement('span');
        emptyText.textContent = t('このフォルダーにページはありません', 'No pages in this folder');
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn-secondary empty-add-page-btn';
        addBtn.append(
          createPlusIconSvg(14),
          document.createTextNode(t('ページを追加', 'Add page')),
        );
        addBtn.addEventListener('click', () => options.addPage(category));
        emptyRow.append(emptyText, addBtn);
        rows.append(emptyRow);
      }
      members.replaceChildren(rows);
    }
    if (shown) populateMembers();
    label.addEventListener('click', () => {
      options.toggle(category.id);
      const expanded = options.expanded.has(category.id);
      if (members.hidden === !expanded) return;
      label.setAttribute('aria-expanded', String(expanded));
      members.hidden = !expanded;
      if (more) more.hidden = !expanded;
      if (expanded) populateMembers();
      else members.replaceChildren();
    });
    const folder = document.createElement('div');
    folder.className = 'saved-folder';
    folder.setAttribute('data-folder-id', category.id);
    folder.setAttribute('role', 'group');
    folder.setAttribute('aria-label', category.name);
    folder.append(head, members);
    if (more) folder.append(more);
    fragment.append(folder);
  }
  if (!categories.length) {
    const emptyCard = document.createElement('div');
    emptyCard.className = 'saved-empty-card';
    const iconWrap = document.createElement('div');
    iconWrap.className = 'saved-empty-icon';
    iconWrap.append(createFolderIconSvg(24));
    const heading = document.createElement('p');
    heading.className = 'saved-empty-title';
    heading.textContent = t('保存フォルダーはまだありません', 'No saved folders yet');
    const desc = document.createElement('p');
    desc.className = 'saved-empty-desc';
    desc.textContent = t(
      '開いているタブをまとめて保存し、あとから一括で開けます。',
      'Group open tabs into folders and reopen them all at once.',
    );
    emptyCard.append(iconWrap, heading, desc);
    if (options.onCreateFolder) {
      const createBtn = document.createElement('button');
      createBtn.id = 'empty-create-folder';
      createBtn.type = 'button';
      createBtn.className = 'btn-primary saved-empty-cta';
      createBtn.append(
        createPlusIconSvg(15),
        document.createTextNode(t('フォルダーを作成', 'Create folder')),
      );
      createBtn.addEventListener('click', options.onCreateFolder);
      emptyCard.append(createBtn);
    }
    fragment.append(emptyCard);
  }
  container.replaceChildren(fragment);
  for (const [members, scrollTop] of scrollPositions) members.scrollTop = scrollTop;
  if (focused?.id) {
    let target = document.getElementById(focused.id);
    if (oldTrigger) {
      if (target?.matches('[role="menuitem"]')) {
        const details = target.closest('details');
        if (details) details.open = true;
      } else if (!target) {
        const triggers = container.querySelectorAll('summary');
        target =
          document.getElementById(oldTrigger.id) ??
          triggers[Math.min(triggerIndex, triggers.length - 1)] ??
          document.getElementById('add-category');
      }
    }
    target?.focus({ preventScroll: true });
  }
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
      urlEl.title = '';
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
    urlEl.title = item.urls.join('\n');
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
