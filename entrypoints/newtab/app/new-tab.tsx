import { useLayoutEffect, useRef } from 'preact/hooks';
import { onNextFrame } from '@/shared/scheduling';
import { BookmarksBar } from '../features/bookmarks/bookmark-bar';
import { BookmarkSection, findCardControl } from '../features/bookmarks/bookmark-section';
import { ExpandedFolder } from '../features/bookmarks/expanded-folder';
import { Panels } from '../features/dashboard/panels';
import { SearchBox, SearchResults } from '../features/search/search-box';
import { SettingsPanel, TopSitesLimit } from '../features/settings/settings-panel';
import { isInView } from '../ui/dom';
import { UrlTooltip } from '../ui/url-tooltip';
import type { Page } from './page';

export function NewTab({ page }: { page: Page }) {
  const { bookmarks, dashboard, search, settings, toasts, handleOpenEntry, openSavedEntry } = page;
  const expanded = bookmarks.expanded.value;
  const root =
    expanded && bookmarks.folders.value?.find(({ folder }) => folder.id === expanded.path[0]);
  const opener = useRef<typeof expanded>(undefined);
  useLayoutEffect(() => {
    if (expanded) opener.current = expanded;
    else if (opener.current) {
      const { openerId, path } = opener.current;
      const target =
        findCardControl(path[0], openerId) ??
        document.querySelector<HTMLElement>('#saved-list .category-title') ??
        search.input.current;
      if (target) target.focus({ preventScroll: isInView(target, 'any') });
      opener.current = undefined;
    }
  }, [expanded, search.input]);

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
      {expanded && root && (
        <ExpandedFolder
          root={root}
          path={expanded.path}
          origin={expanded.origin}
          input={bookmarks.folderSearch}
          showUrls={settings.switches['show-urls']}
          snap={settings.folderScroll.value === 'snap'}
          bulk={bookmarks.bulk}
          open={openSavedEntry}
          close={() => {
            bookmarks.expanded.value = undefined;
          }}
        />
      )}
      <toasts.Notifications />
      <UrlTooltip showUrls={settings.switches['show-urls']} />
    </>
  );
}
