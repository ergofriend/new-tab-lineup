import type { Signal } from '@preact/signals';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  isFolder,
  resolveFolderPath,
  type BookmarkFolder,
  type BookmarkRoot,
} from '@/shared/browser/bookmarks';
import { revealFocus } from '../../ui/dom';
import { folderName } from '../../ui/language';
import type { FolderEntry } from './bookmark-members';
import { animateFolder, visibleWidth } from './folder-motion';

interface Step {
  childId: string;
  parentScroll: number;
  parentQuery: string;
}

interface ExpandedView {
  path: readonly string[];
  query: Signal<string>;
}

interface Destination {
  childId?: string;
  scroll: number;
  focus: boolean;
  fromWidth?: number;
}

export function folderEntries(folder: BookmarkFolder) {
  return folder.children.filter((node): node is FolderEntry => !!node.url || isFolder(node));
}

export function folderPath(source: string, folders: readonly BookmarkFolder[]) {
  return [source, ...folders.map(({ title }) => folderName(title))]
    .filter((part) => part.trim())
    .join(' / ');
}

function folderContents(root: BookmarkRoot, steps: readonly Step[]) {
  const folders = resolveFolderPath(
    root.folder,
    steps.map(({ childId }) => childId),
  );
  const folder = folders[folders.length - 1];
  return { folders, folder, entries: folderEntries(folder) };
}

export function useFolder(root: BookmarkRoot, { path, query }: ExpandedView) {
  const surface = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [steps, setSteps] = useState<readonly Step[]>(() =>
    path.slice(1).map((childId) => ({ childId, parentScroll: 0, parentQuery: '' })),
  );
  const pending = useRef<Destination | null>(null);
  // A new read can reuse a folder object whose children changed in place.
  const { folders, folder, entries } = useMemo(() => folderContents(root, steps), [root, steps]);

  const depth = folders.length - 1;

  const enter = useCallback(
    (childId: string, event?: MouseEvent) => {
      const parentScroll = list.current?.scrollTop ?? 0;
      const parentQuery = query.peek();
      const fromWidth = visibleWidth(surface.current, event);
      query.value = '';
      pending.current = { focus: true, scroll: 0, fromWidth };
      setSteps((previous) => [...previous, { childId, parentScroll, parentQuery }]);
    },
    [query],
  );

  function goToAncestor(index: number, event?: MouseEvent) {
    // Each step holds the state of the parent we left at that level.
    const step = steps[index];
    if (!step || index >= depth) return;
    const fromWidth = visibleWidth(surface.current, event);
    query.value = step.parentQuery;
    pending.current = { focus: true, childId: step.childId, scroll: step.parentScroll, fromWidth };
    setSteps(steps.slice(0, index));
  }

  useLayoutEffect(() => {
    if (depth < steps.length) {
      // A background refresh must not move focus away from another control.
      query.value = steps[depth].parentQuery;
      pending.current = { scroll: steps[depth].parentScroll, focus: false };
      setSteps(steps.slice(0, depth));
    }
    const next = pending.current;
    const members = list.current;
    if (!next || !members) return undefined;
    pending.current = null;
    members.scrollTop = next.scroll;
    if (!next.focus) return undefined;
    const target = next.childId ? 'expanded-child-' + next.childId : 'back-expanded';
    const focus = document.getElementById(target) ?? document.getElementById('heading-expanded');
    if (focus) revealFocus(focus);
    if (!next.fromWidth || !surface.current) return undefined;
    return animateFolder(surface.current, members, next.fromWidth, !!next.childId);
  }, [depth, steps, query]);

  return {
    surface,
    folders,
    folder,
    depth,
    getPath: () => folderPath(root.source, folders),
    back: () => goToAncestor(depth - 1),
    goToAncestor,
    members: { id: 'expanded', list, entries, enter, returnTo: pending.current?.childId },
  };
}
