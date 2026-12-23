import type { Signal } from '@preact/signals';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isFolder, resolveFolderPath, type BookmarkRoot } from '@/shared/browser/bookmarks';
import { revealFocus } from '../../ui/dom';
import { folderName } from '../../ui/language';
import type { FolderEntry } from './bookmark-members';

interface Step {
  childId: string;
  parentScroll: number;
  parentQuery?: string;
}

interface ExpandedView {
  path: readonly string[];
  query: Signal<string>;
}

function folderContents(root: BookmarkRoot, steps: readonly Step[]) {
  const folders = resolveFolderPath(
    root.folder,
    steps.map(({ childId }) => childId),
  );
  const folder = folders[folders.length - 1];
  const entries = folder.children.filter(
    (node): node is FolderEntry => !!node.url || isFolder(node),
  );
  return { folders, folder, entries };
}

// The card and the folder dialog each keep their own location in the same tree.
export function useFolder(root: BookmarkRoot, expanded?: ExpandedView) {
  const id = expanded ? 'expanded' : root.folder.id;
  const query = expanded?.query;
  const list = useRef<HTMLUListElement>(null);
  const [steps, setSteps] = useState<readonly Step[]>(
    () => expanded?.path.slice(1).map((childId) => ({ childId, parentScroll: 0 })) ?? [],
  );
  const pending = useRef<{ childId?: string; scroll: number; focus: boolean } | null>(null);
  // A new read can reuse a folder object whose children changed in place.
  const { folders, folder, entries } = useMemo(() => folderContents(root, steps), [root, steps]);

  const depth = folders.length - 1;

  const enter = useCallback(
    (childId: string) => {
      const parentScroll = list.current?.scrollTop ?? 0;
      const parentQuery = query?.peek();
      if (query) query.value = '';
      pending.current = { focus: true, scroll: 0 };
      setSteps((previous) => [...previous, { childId, parentScroll, parentQuery }]);
    },
    [query],
  );

  const getPath = () =>
    [root.source, ...folders.map(({ title }) => folderName(title))]
      .filter((part) => part.trim())
      .join(' / ');

  function goToAncestor(index: number) {
    // Each step holds the state of the parent we left at that level.
    const step = steps[index];
    if (!step || index >= depth) return;
    if (query) query.value = step.parentQuery ?? '';
    pending.current = { focus: true, childId: step.childId, scroll: step.parentScroll };
    setSteps(steps.slice(0, index));
  }

  useLayoutEffect(() => {
    if (depth < steps.length) {
      // A background refresh must not move focus away from another control.
      if (query) query.value = steps[depth].parentQuery ?? '';
      pending.current = { scroll: steps[depth].parentScroll, focus: false };
      setSteps(steps.slice(0, depth));
    }
    const next = pending.current;
    const members = list.current;
    if (!next || !members) return;
    pending.current = null;
    members.scrollTop = next.scroll;
    if (!next.focus) return;
    const target = next.childId
      ? (query ? 'expanded-' : '') + 'child-' + next.childId
      : 'back-' + id;
    const focus = document.getElementById(target) ?? document.getElementById('heading-' + id);
    if (focus) revealFocus(focus);
  }, [depth, steps, id, query]);

  return {
    folders,
    folder,
    depth,
    getPath,
    back: () => goToAncestor(depth - 1),
    goToAncestor,
    members: { id, list, entries, enter, returnTo: pending.current?.childId },
  };
}
