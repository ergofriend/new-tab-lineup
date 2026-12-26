import { useComputed, useSignal, type ReadonlySignal } from '@preact/signals';
import { Component, createRef, type ComponentChildren, type RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { findEntryIndex, getEntryIdentity } from '@/shared/entries';
import type { OpenEntry } from '../../ui/actions';
import { isInView, revealFocus } from '../../ui/dom';
import { EntryRow } from '../../ui/entry-row';
import { messages } from '../../ui/language';
import { watchList } from '../../ui/scroll-shadows';
import type { Dashboard, DashboardEntry } from './dashboard-state';
import { observeDashboardLayout } from './layout';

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
  const message = panel?.lastSuccess === 0 ? messages.value.dashboard.loadError : empty;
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

interface DashboardProps extends Actions {
  dashboard: Dashboard;
  showOpenTabs: ReadonlySignal<boolean>;
  rowMode: ReadonlySignal<'5' | 'auto' | 'all'>;
  topSitesControl: ComponentChildren;
  searching: ReadonlySignal<boolean>;
}

export function Panels({
  dashboard,
  showOpenTabs,
  rowMode,
  topSitesControl,
  searching,
  ...actions
}: DashboardProps) {
  const labels = messages.value.dashboard;
  const grid = useRef<HTMLElement>(null);
  const tallest = useSignal<string>();
  useLayoutEffect(() => {
    if (!grid.current) return undefined;
    return observeDashboardLayout(grid.current, (id) => {
      tallest.value = id;
    });
  }, [tallest]);
  const className = useComputed(() => {
    const scroll = rowMode.value !== 'all';
    return 'dashboard-grid' + (scroll ? '' : ' expand-cards') + (searching.value ? ' hidden' : '');
  });
  return (
    <section
      id="dashboard-grid"
      ref={grid}
      class={className}
      style={{ '--dashboard-rows': rowMode.value === '5' ? '5' : String(dashboard.rows.value) }}
    >
      <Panel
        {...actions}
        id="open-tabs"
        tallest={tallest}
        title={labels.openTabs}
        hidden={!showOpenTabs.value}
        data={dashboard.tabs}
        empty={labels.noOpenTabs}
        onClose={dashboard.close}
      />
      <Panel
        {...actions}
        id="closed-tabs"
        tallest={tallest}
        title={labels.closedTabs}
        data={dashboard.sessions}
        empty={labels.noClosedTabs}
      />
      <Panel
        {...actions}
        id="top-sites"
        tallest={tallest}
        title={labels.topSites}
        data={dashboard.sites}
        empty={labels.noTopSites}
      >
        {topSitesControl}
      </Panel>
    </section>
  );
}
