import { effect, signal } from '@preact/signals';
import { render } from 'preact';
import { folderName, renderFolder, renderFolderPlaceholder } from './bookmark-card';
import { bindBulkOpen } from './bulk-open';
import { displayLanguage, quantity, type Language } from './language';
import { getRequiredElement, revealFocus, type RowRenderOptions } from './render';
import { isFolder, type BookmarkFolder, type BookmarkRoot } from './services/browser-data';
import type { Toaster } from './toaster';

interface BookmarkCardsOptions {
  savedList: HTMLElement;
  searchInput: HTMLInputElement;
  toasts: Toaster;
  onOpen: RowRenderOptions['onOpen'];
  onRetry: () => Promise<void>;
}

interface Level {
  folder: BookmarkFolder;
  scroll: number;
}

interface CardState {
  element: HTMLElement;
  source: string;
  levels: Level[];
  view?: {
    signature: string;
    language: Language;
    members: HTMLUListElement;
  };
}

function createCard({ folder, source }: BookmarkRoot): CardState {
  const element = document.createElement('div');
  element.className = 'saved-folder';
  element.dataset.folderId = folder.id;
  element.setAttribute('role', 'group');
  return { element, source, levels: [{ folder, scroll: 0 }] };
}

// Keep the user's path and scroll position through a refresh. A moved or removed
// child takes the card back to the closest parent that still exists.
function updatePath(state: CardState, { folder, source }: BookmarkRoot) {
  const { levels, view } = state;
  if (view && !view.members.hasAttribute('aria-busy'))
    levels[levels.length - 1].scroll = view.members.scrollTop;
  state.source = source;
  levels[0].folder = folder;
  for (let i = 1; i < levels.length; i++) {
    const next = levels[i - 1].folder.children.find((node) => node.id === levels[i].folder.id);
    if (!next || !isFolder(next)) {
      levels.length = i;
      break;
    }
    levels[i].folder = next;
  }
}

function restoreCardFocus(card: HTMLElement, targetId: string) {
  const target = document.getElementById(targetId);
  const fallback = card.querySelector<HTMLElement>('.category-title');
  if (target && !target.hidden && card.contains(target)) revealFocus(target);
  else if (fallback) {
    revealFocus(fallback);
    if (card.querySelector('[aria-busy="true"]')) fallback.dataset.pendingFocus = targetId;
  }
}

// Compare just the visible level. Descendants are resolved from the latest tree on entry.
function cardSignature(state: CardState) {
  const current = state.levels[state.levels.length - 1];
  return JSON.stringify([
    state.source,
    state.levels.map((level) => [level.folder.id, level.folder.title]),
    current.folder.children.map((node) => [node.id, node.title, node.url, isFolder(node)]),
  ]);
}

export function bindBookmarkCards({
  savedList,
  searchInput,
  toasts,
  onOpen,
  onRetry,
}: BookmarkCardsOptions) {
  const pathDialog = getRequiredElement('path-dialog', HTMLDialogElement);
  const warning = getRequiredElement('bookmark-warning', HTMLElement);
  const retry = getRequiredElement('retry-bookmarks', HTMLButtonElement);
  const bulk = bindBulkOpen(toasts, syncFolderActions);
  const folders = signal<readonly BookmarkRoot[]>();
  let unavailable = false;
  const cards = new Map<string, CardState>();

  function syncFolderActions() {
    warning.hidden = !unavailable;
    for (const button of savedList.querySelectorAll<HTMLButtonElement>('.open-all-btn')) {
      button.disabled = unavailable || button.dataset.empty === 'true';
      button.setAttribute(
        'aria-disabled',
        String(button.disabled || bulk.activeFolderId !== undefined),
      );
    }
  }

  retry.addEventListener('click', () => void retryBookmarks());
  async function retryBookmarks() {
    if (retry.disabled) return;
    retry.disabled = true;
    try {
      await onRetry();
    } finally {
      retry.disabled = false;
      if (unavailable) retry.focus();
      else
        (savedList.querySelector<HTMLElement>('.category-title') ?? searchInput).focus({
          preventScroll: true,
        });
    }
  }

  function drawCard(state: CardState, signature = cardSignature(state)) {
    const { element: card, levels } = state;
    const id = levels[0].folder.id;
    const current = levels[levels.length - 1];
    function redraw(focusId: string) {
      drawCard(state);
      restoreCardFocus(card, focusId);
    }
    const language = displayLanguage.value;
    const members = renderFolder(card, language + signature, current.folder, {
      rootId: id,
      path: [state.source, ...levels.map((level) => folderName(level.folder))]
        .filter((part) => part?.trim())
        .join(' / '),
      nested: levels.length > 1,
      enter(child) {
        const folder = current.folder.children.find((node) => node.id === child.id);
        if (!folder || !isFolder(folder)) return;
        current.scroll = members.scrollTop;
        levels.push({ folder, scroll: 0 });
        redraw('back-' + id);
      },
      back() {
        levels.pop();
        redraw('child-' + current.folder.id);
      },
      open: onOpen,
      onRowsReady() {
        const fallback = card.querySelector<HTMLElement>('.category-title');
        if (current.scroll && members.scrollTop === 0) members.scrollTop = current.scroll;
        if (fallback?.dataset.pendingFocus && document.activeElement === fallback) {
          const targetId = fallback.dataset.pendingFocus;
          delete fallback.dataset.pendingFocus;
          restoreCardFocus(card, targetId);
        }
      },
      busy: bulk.activeFolderId !== undefined,
      unavailable,
      showPath(path) {
        getRequiredElement('path-content', HTMLElement).textContent = path;
        pathDialog.showModal();
      },
      openAll(links, path) {
        if (!unavailable) void bulk.open(id, path, links);
      },
    });
    if (!members.hasAttribute('aria-busy')) members.scrollTop = current.scroll;
    state.view = { signature, language, members };
  }

  function updateCard(root: BookmarkRoot) {
    const { id } = root.folder;
    const existing = cards.get(id);
    const state = existing ?? createCard(root);
    if (existing) updatePath(existing, root);
    else cards.set(id, state);
    const signature = cardSignature(state);
    // Translating labels does not change the links the user chose to open.
    const changed = signature !== state.view?.signature;
    if (changed && bulk.activeFolderId === id) bulk.invalidate();
    if (changed || state.view?.language !== displayLanguage.value) drawCard(state, signature);
    return state.element;
  }

  effect(() => {
    const roots = folders.value;
    if (!roots) return;
    getRequiredElement('saved-count', HTMLElement).textContent = quantity(
      roots.length,
      '件',
      'folder',
    );
    const focus = savedList.contains(document.activeElement) ? document.activeElement : null;
    const focusRoot = focus?.closest<HTMLElement>('.saved-folder')?.dataset.folderId;
    const live = new Set(roots.map(({ folder }) => folder.id));
    for (const [id, state] of cards) {
      if (live.has(id)) continue;
      if (bulk.activeFolderId === id) bulk.invalidate();
      render(null, state.element);
      cards.delete(id);
    }
    const nextCards = roots.map(updateCard);
    const reorder =
      !roots.length ||
      nextCards.length !== savedList.childElementCount ||
      nextCards.some((el, index) => savedList.children[index] !== el);
    if (reorder) {
      const fragment = document.createDocumentFragment();
      fragment.append(...nextCards);
      if (!roots.length) fragment.append(renderFolderPlaceholder(unavailable));
      savedList.replaceChildren(fragment);
      for (const { levels, view } of cards.values()) {
        const scroll = levels[levels.length - 1].scroll;
        if (scroll && view && !view.members.hasAttribute('aria-busy'))
          view.members.scrollTop = scroll;
      }
    }
    if (focus && (reorder || !focus.isConnected)) {
      const card = focusRoot && cards.get(focusRoot)?.element;
      if (card) restoreCardFocus(card, focus.id);
      else revealFocus(savedList.querySelector<HTMLElement>('.category-title') ?? searchInput);
    }
  });

  return {
    invalidateBulk: bulk.invalidate,
    goBack(target: Element) {
      const back = target
        .closest('.saved-folder')
        ?.querySelector<HTMLButtonElement>('.folder-back');
      back?.click();
      return !!back;
    },
    update(roots: readonly BookmarkRoot[]) {
      unavailable = false;
      folders.value = roots;
      syncFolderActions();
    },
    showError() {
      unavailable = true;
      bulk.invalidate();
      // Keep the last readable folders, but don't open a batch from a stale tree.
      if (!folders.value?.length) folders.value = [];
      syncFolderActions();
    },
  };
}
