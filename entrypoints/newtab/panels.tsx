import { useComputed, useSignal, type ReadonlySignal } from '@preact/signals';
import { Component, createRef, type ComponentChildren, type RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Dashboard, DashboardEntry } from './dashboard';
import { isInView, observeDashboardLayout, revealFocus } from './dom';
import { EntryRow, type OpenEntry } from './entry-row';
import { t } from './language';
import { watchList } from './scroll-shadows';
import { findEntryIndex, getEntryIdentity } from './search';
import { supportsTopSitesLimit } from './services/browser-data';
import { topSiteLimits, type Settings } from './settings';

interface Actions {
  searchInput: RefObject<HTMLInputElement | null>;
  onOpen: OpenEntry;
  onClose?: (id: number) => void;
}

interface RowsProps extends Actions {
  id: string;
  entries: readonly DashboardEntry[];
  emptyMessage?: string;
}

interface FocusSnapshot {
  identity?: string;
  index: number;
  close: boolean;
  visible: boolean;
}

// Read focus immediately before Preact moves or removes the old rows. The user
// may have focused a different panel while the browser API was pending.
class PanelRows extends Component<RowsProps> {
  private readonly list = createRef<HTMLUListElement>();
  private stopWatching?: () => void;

  override componentDidMount() {
    if (this.list.current) this.stopWatching = watchList(this.list.current);
  }

  override componentWillUnmount() {
    this.stopWatching?.();
  }

  override getSnapshotBeforeUpdate(): FocusSnapshot | undefined {
    const list = this.list.current;
    const focused = document.activeElement;
    if (!list || !focused || !list.contains(focused)) return undefined;
    const row = focused.closest('li');
    if (!row) return undefined;
    return {
      identity: row.dataset.entryId,
      index: Array.from(list.children).indexOf(row),
      close: focused !== row,
      visible: focused.matches(':focus-visible') && isInView(focused, 'any'),
    };
  }

  override componentDidUpdate(_previous: RowsProps, _state: unknown, focus?: FocusSnapshot) {
    if (!focus) return;
    const index = findEntryIndex(this.props.entries, focus.identity, focus.index);
    const row = this.list.current?.children[index];
    const target = focus.close ? row?.querySelector('.close-btn') : row;
    const restored = target instanceof HTMLElement ? target : this.props.searchInput.current;
    if (!restored) return;
    if (focus.visible) revealFocus(restored);
    else if (document.activeElement !== restored) restored.focus({ preventScroll: true });
  }

  render({ id, entries, emptyMessage, onOpen, onClose }: RowsProps) {
    return (
      <ul ref={this.list} id={id + '-list'} class="item-list">
        {entries.map((entry) => (
          <EntryRow key={getEntryIdentity(entry)} entry={entry} onOpen={onOpen} onClose={onClose} />
        ))}
        {!entries.length && emptyMessage && <li class="empty-state">{emptyMessage}</li>}
      </ul>
    );
  }
}

interface PanelProps extends Actions {
  id: string;
  tallest: ReadonlySignal<string | undefined>;
  title: string;
  empty: string;
  hidden?: boolean;
  data: ReadonlySignal<{ entries: readonly DashboardEntry[]; lastSuccess: number } | undefined>;
  children?: ComponentChildren;
}

function Panel({ id, tallest, title, empty, hidden, data, children, ...actions }: PanelProps) {
  const panelId = id + '-panel';
  const className = useComputed(() =>
    tallest.value === panelId ? 'panel panel-tallest' : 'panel',
  );
  const panel = data.value;
  const entries = panel?.entries ?? [];
  const message =
    panel?.lastSuccess === 0 ? t('一覧を読み込めませんでした', 'Could not load this list') : empty;
  return (
    <div class={className} id={panelId} hidden={hidden}>
      <div class="panel-header">
        <h2>
          <span>{title}</span>
        </h2>
        <span id={id + '-count'} class="count">
          {entries.length}
        </span>
        {children}
      </div>
      <PanelRows {...actions} id={id} entries={entries} emptyMessage={panel && message} />
    </div>
  );
}

function TopSitesLimit({ settings }: { settings: Settings }) {
  return (
    <select
      id="top-sites-limit"
      hidden={!supportsTopSitesLimit()}
      aria-label={t('よく見るサイトの表示上限', 'Maximum frequently visited sites shown')}
      value={settings.topLimit.value}
      onChange={({ currentTarget }) => {
        if (!settings.chooseTopLimit(Number(currentTarget.value)))
          currentTarget.value = String(settings.topLimit.peek());
      }}
    >
      {topSiteLimits.map((n) => (
        <option key={n} value={n}>
          {t('最大' + n + '件', 'Up to ' + n)}
        </option>
      ))}
    </select>
  );
}

interface DashboardProps extends Actions {
  dashboard: Dashboard;
  settings: Settings;
  searching: ReadonlySignal<boolean>;
}

export function Panels({ dashboard, settings, searching, ...actions }: DashboardProps) {
  const grid = useRef<HTMLElement>(null);
  const tallest = useSignal<string>();
  useLayoutEffect(() => {
    if (!grid.current) return undefined;
    return observeDashboardLayout(grid.current, (id) => {
      tallest.value = id;
    });
  }, [tallest]);
  const className = useComputed(() => {
    const scroll = settings.switches['card-scroll'].value;
    return 'dashboard-grid' + (scroll ? '' : ' expand-cards') + (searching.value ? ' hidden' : '');
  });
  return (
    <section
      id="dashboard-grid"
      ref={grid}
      class={className}
      style={{ '--dashboard-rows': String(dashboard.rows.value) }}
    >
      <Panel
        {...actions}
        id="open-tabs"
        tallest={tallest}
        title={t('開いているタブ', 'Open tabs')}
        hidden={!settings.switches['show-open-tabs'].value}
        data={dashboard.tabs}
        empty={t('開いているタブはありません', 'No open tabs')}
        onClose={dashboard.close}
      />
      <Panel
        {...actions}
        id="closed-tabs"
        tallest={tallest}
        title={t('最近閉じたタブ', 'Recently closed tabs')}
        data={dashboard.sessions}
        empty={t('最近閉じたタブはありません', 'No recently closed tabs')}
      />
      <Panel
        {...actions}
        id="top-sites"
        tallest={tallest}
        title={t('よく見るサイト', 'Frequently visited sites')}
        data={dashboard.sites}
        empty={t('履歴がまだありません', 'No browsing history yet')}
      >
        <TopSitesLimit settings={settings} />
      </Panel>
    </section>
  );
}
