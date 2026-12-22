import { useLayoutEffect, useRef } from 'preact/hooks';
import { onNextFrame } from '@/shared/scheduling';
import { BookmarksBar } from '../features/bookmarks/bookmark-bar';
import { BookmarkSection } from '../features/bookmarks/bookmark-section';
import { ExpandedFolder } from '../features/bookmarks/expanded-folder';
import { Panels } from '../features/dashboard/panels';
import { SearchBox, SearchResults } from '../features/search/search-box';
import { SettingsPanel, TopSitesLimit } from '../features/settings/settings-panel';
import { isInView } from '../ui/dom';
import { UrlTooltip } from '../ui/url-tooltip';
import type { Page } from './page';

export function NewTab({ page }: { page: Page }) {
  const { bookmarks, dashboard, search, settings, toasts, handleOpenEntry, openSavedEntry } = page;
  const path = bookmarks.expandedPath.value;
  const root = path && bookmarks.folders.value?.find(({ folder }) => folder.id === path[0]);
  const opener = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (path) opener.current = path[0];
    else if (opener.current) {
      const target =
        document.getElementById('heading-' + opener.current) ??
        document.querySelector<HTMLElement>('#saved-list .category-title') ??
        search.input.current;
      if (target) target.focus({ preventScroll: isInView(target, 'any') });
      opener.current = undefined;
    }
  }, [path, search.input]);

  const shell = useRef<HTMLDivElement>(null);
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
      <div id="newtab" class="shell" ref={shell} inert={!!root}>
        <SettingsPanel settings={settings} />
        <SearchBox search={search}>
          <BookmarksBar items={bookmarks.bar} onOpen={handleOpenEntry} />
        </SearchBox>
        <SearchResults search={search} />
        <Panels
          dashboard={dashboard}
          showOpenTabs={settings.switches['show-open-tabs']}
          scrollCards={settings.switches['card-scroll']}
          topSitesControl={<TopSitesLimit settings={settings} />}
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
      </div>
      {path && root && (
        <ExpandedFolder
          root={root}
          path={path}
          input={bookmarks.folderSearch}
          open={openSavedEntry}
          close={() => {
            bookmarks.expandedPath.value = undefined;
          }}
        />
      )}
      <toasts.Notifications />
      <UrlTooltip showUrls={settings.switches['show-urls']} />
    </>
  );
}
