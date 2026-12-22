import type { ReadonlySignal } from '@preact/signals';
import type { BookmarkBarItem } from '@/shared/entries';
import { isFileUrl, isHttpUrl, isNavigableUrl } from '@/shared/urls';
import type { OpenEntry } from '../../ui/actions';
import { Favicon } from '../../ui/favicon';
import { t } from '../../ui/language';

function BookmarkPill({ item, onOpen }: { item: BookmarkBarItem; onOpen: OpenEntry }) {
  const { title, url } = item;
  const enabled = isNavigableUrl(url);
  // Web links retain native browser behavior. Internal and file links use extension APIs.
  const intercept = enabled && !isHttpUrl(url);
  const open = (openInNewTab: boolean) =>
    onOpen({ kind: 'bookmark', title, url }, { openInNewTab });
  return (
    <a
      class="bm-pill"
      href={enabled ? url : undefined}
      aria-disabled={enabled ? undefined : true}
      aria-description={url}
      onClick={(event) => {
        if (!intercept || (!isFileUrl(url) && (event.shiftKey || event.altKey))) return;
        event.preventDefault();
        open(event.ctrlKey || event.metaKey);
      }}
      onAuxClick={(event) => {
        if (!intercept || event.button !== 1) return;
        event.preventDefault();
        open(true);
      }}
    >
      <Favicon url={url} />
      <span>{title}</span>
    </a>
  );
}

export function BookmarksBar({
  items,
  onOpen,
}: {
  items: ReadonlySignal<readonly BookmarkBarItem[]>;
  onOpen: OpenEntry;
}) {
  return (
    <nav
      id="bookmarks-bar"
      class="bookmarks-bar"
      aria-label={t('ブックマークバー', 'Bookmarks bar')}
    >
      {items.value.map((item) => (
        <BookmarkPill key={item.id} item={item} onOpen={onOpen} />
      ))}
    </nav>
  );
}
