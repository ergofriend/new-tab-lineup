import { useSignal, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { flushSync } from 'preact/compat';
import { useLayoutEffect } from 'preact/hooks';
import { firstInRow, gridCell, type FolderGrid } from './folder-grid';

function columnCount(width: number) {
  if (width >= 768) return 3;
  return width >= 640 ? 2 : 1;
}

// Follow keyboard focus through a reflow unless the user already scrolled away.
function visibleFocus(list: HTMLElement, grid: FolderGrid, firstRow: number) {
  const item = document.activeElement?.closest('li');
  if (item?.parentElement !== list) return undefined;
  const index = Number(item.getAttribute('aria-posinset')) - 1;
  const { row } = gridCell(index, grid);
  return row >= firstRow && row < firstRow + grid.rows ? index : undefined;
}

export function turnPage(list: HTMLElement, direction: number) {
  const height = list.clientHeight;
  if (!height) return;
  const page = Math.round(list.scrollTop / height);
  const top = (page + direction) * height;
  if (Math.abs(list.scrollTop - top) < 1) return;
  list.scrollTo({
    top,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}

// Small wheel steps can snap back to the same page. Group trackpad momentum
// with its initial gesture, leaving touch scrolling and browser zoom native.
function pageWheel(list: HTMLElement) {
  const gesture = { time: 0, delta: 0, moved: false };
  return (event: WheelEvent) => {
    if (
      !event.cancelable ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
      list.scrollHeight <= list.clientHeight
    )
      return;
    event.preventDefault();
    const delta = event.deltaY;
    if (event.timeStamp - gesture.time > 145 || gesture.delta * delta < 0) {
      gesture.delta = 0;
      gesture.moved = false;
    }
    gesture.time = event.timeStamp;
    gesture.delta += delta;
    if (
      gesture.moved ||
      (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(gesture.delta) < 24)
    )
      return;
    gesture.moved = true;
    turnPage(list, Math.sign(delta));
  };
}

export function useFolderGrid(
  list: RefObject<HTMLUListElement | null>,
  folderId: string,
  length: number,
  showUrls: ReadonlySignal<boolean>,
  snap: boolean,
) {
  const grid = useSignal<FolderGrid>({ rows: 10, columns: 3, snap });
  const page = useSignal(1);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return undefined;
    const style = getComputedStyle(el);
    const step = () =>
      parseFloat(style.getPropertyValue('--row-height')) + parseFloat(style.rowGap);
    const maxScroll = () => el.scrollHeight - el.clientHeight;
    const previous = { step: step(), max: maxScroll(), top: -1, anchor: 0 };
    const rememberScroll = () => {
      const top = el.scrollTop;
      if (top !== previous.top) {
        previous.anchor = firstInRow(Math.ceil(top / previous.step), grid.peek());
        previous.top = top;
      }
      if (snap && el.clientHeight) page.value = Math.round(top / el.clientHeight) + 1;
    };
    const resize = () => {
      const height = step();
      const rows = Math.max(1, Math.floor(el.clientHeight / height));
      const columns = columnCount(el.offsetWidth);
      const old = grid.peek();
      const reflow = old.rows !== rows || old.columns !== columns;
      // A pending End jump may already have been clamped to the new scroll range.
      const top = el.scrollTop;
      const max = maxScroll();
      const atEnd =
        (previous.top > 0 && previous.top >= previous.max - 1) ||
        (top > 0 && top > previous.top && top >= Math.min(previous.max, max) - 1);
      // Native snapping can already have moved the list to a resized row.
      if (height === previous.step && (top > previous.top || max === previous.max))
        rememberScroll();
      const focus = visibleFocus(el, old, Math.round(previous.top / previous.step));
      if (reflow || old.snap !== snap)
        flushSync(() => {
          grid.value = { rows, columns, snap };
        });
      previous.max = maxScroll();
      // Turning snapping off keeps the visible rows exactly where they are.
      if (atEnd && focus === undefined) el.scrollTop = previous.max;
      else if (reflow || height !== previous.step || (snap && !old.snap)) {
        const { row } = gridCell(focus ?? previous.anchor, grid.peek());
        el.scrollTop = (snap ? row - (row % rows) : row) * height;
      }
      previous.step = height;
      // Keep the same logical bookmark through successive column and height changes.
      previous.top = el.scrollTop;
      rememberScroll();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    const controller = new AbortController();
    const { signal } = controller;
    el.addEventListener('scroll', rememberScroll, { signal });
    if (snap) {
      el.addEventListener('wheel', pageWheel(el), { passive: false, signal });
      // Proximity snapping permits large scrollbar jumps past unmounted pages.
      // Settle between-page releases once the virtualizer has caught up.
      el.addEventListener('scrollend', () => turnPage(el, 0), { signal });
    }
    window.addEventListener('resize', resize, { signal });
    // Finish the signal batch before measuring the updated grid and its last row.
    const unsubscribe = showUrls.subscribe(() => {
      queueMicrotask(() => {
        if (!signal.aborted) resize();
      });
    });
    return () => {
      unsubscribe();
      controller.abort();
      observer.disconnect();
    };
  }, [list, folderId, length, showUrls, snap, grid, page]);
  const pages = Math.ceil(length / (grid.value.rows * grid.value.columns));
  return {
    grid: grid.value,
    page: snap && pages > 1 ? { current: Math.min(page.value, pages), pages } : undefined,
  };
}
