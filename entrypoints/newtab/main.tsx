import { computed } from '@preact/signals';
import { render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { BookmarkSection } from './bookmark-section';
import { createBookmarks } from './bookmarks';
import { createDashboard } from './dashboard';
import { BookmarksBar, type OpenEntry } from './entry-row';
import { displayLanguage, t } from './language';
import { Panels } from './panels';
import { onNextFrame } from './scheduling';
import { createSearch, SearchBox, SearchResults } from './search-box';
import { openEntry } from './services/browser-data';
import { createSettings } from './settings';
import { SettingsPanel } from './settings-panel';
import { handleSearchShortcut, isComposing } from './shortcuts';
import { createToaster } from './toaster';
import type { UnifiedEntry } from './types';
import { UrlTooltip } from './url-tooltip';

// One set of browser subscriptions per new tab, independent of component updates.
const toasts = createToaster();
const settings = createSettings(toasts.showStatus);
const dashboard = createDashboard(settings.topLimit);
const bookmarks = createBookmarks(toasts);

async function openEntryAndRecover(
  entry: UnifiedEntry,
  options: { openInNewTab: boolean },
  fromSaved = false,
) {
  const result = await openEntry(entry, options);
  if (result.ok) {
    toasts.dismissFileUrls();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    toasts.showFileUrls([entry.url]);
    if (fromSaved)
      toasts.status.value = t(
        'ブラウザの制限で file:// を直接開けませんでした',
        'Browser restrictions prevented opening the file:// link',
      );
  } else if (fromSaved) {
    toasts.showStatus('ページを開けませんでした', 'Could not open the page', 'error');
  }
  if (entry.kind === 'tab' || entry.kind === 'closed') dashboard.scheduleTabsAndSessions();
}
const handleOpenEntry: OpenEntry = (entry, options) => void openEntryAndRecover(entry, options);
const openSavedEntry: OpenEntry = (entry, options) =>
  void openEntryAndRecover(entry, options, true);

const search = createSearch(
  computed(() => ({
    openTabs: dashboard.openTabs.value,
    closedTabs: dashboard.closedTabs.value,
    allBookmarks: bookmarks.index.value,
  })),
  handleOpenEntry,
);

displayLanguage.subscribe(() => {
  toasts.status.value = '';
  toasts.redraw();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void bookmarks.refresh();
    dashboard.refresh();
  }
});

function inBookmarks(event: KeyboardEvent) {
  return event.target instanceof Element && !!event.target.closest('#saved-section');
}

// Let a preview consume Escape first. Search and notifications get the next
// chance before the key reaches a nested bookmark folder.
function handleEscape(event: KeyboardEvent) {
  if (
    event.key !== 'Escape' ||
    event.defaultPrevented ||
    isComposing(event) ||
    document.querySelector('dialog[open]')
  )
    return;
  if (toasts.cancelSwipe()) event.preventDefault();
  else if (search.input.current?.value && !inBookmarks(event) && !toasts.hasFocus()) {
    search.clear();
    event.preventDefault();
  } else if (toasts.dismissFirst()) event.preventDefault();
}

function handleShortcuts(event: KeyboardEvent) {
  const searchInput = search.input.current;
  if (!searchInput || event.defaultPrevented || isComposing(event)) return;
  const isDialogOpen = !!document.querySelector('dialog[open]');
  if (
    isDialogOpen ||
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen,
    })
  )
    return;
  if (!inBookmarks(event)) search.handleKeydown(event);
}

function NewTab() {
  const shell = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const main = shell.current;
    if (!main) return undefined;
    const measure = onNextFrame(() => {
      document.body.classList.toggle(
        'page-overflows',
        Math.round(main.getBoundingClientRect().height) > window.innerHeight,
      );
    });
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <>
      <main id="newtab" class="shell" ref={shell}>
        <SettingsPanel settings={settings} />
        <SearchBox search={search}>
          <BookmarksBar items={bookmarks.bar} onOpen={handleOpenEntry} />
        </SearchBox>
        <SearchResults search={search} />
        <Panels
          dashboard={dashboard}
          settings={settings}
          searching={search.visible}
          searchInput={search.input}
          onOpen={handleOpenEntry}
        />
        <BookmarkSection
          bookmarks={bookmarks}
          limit={settings.limit}
          searching={search.visible}
          status={toasts.status}
          searchInput={search.input}
          onOpen={openSavedEntry}
        />
      </main>
      <toasts.Notifications />
      <UrlTooltip showUrls={settings.switches['show-urls']} />
    </>
  );
}

const app = document.getElementById('app');
if (!app) throw new Error('New tab root is missing');
render(<NewTab />, app);
document.addEventListener('keydown', handleEscape, { capture: true });
document.addEventListener('keydown', handleShortcuts);
