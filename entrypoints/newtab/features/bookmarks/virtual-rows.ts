import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from '@tanstack/virtual-core';

// All rows in a folder share one CSS height. Only the viewport needs observing.
export function watchRows(
  list: HTMLUListElement,
  count: number,
  render: (indexes: readonly number[]) => void,
) {
  const style = getComputedStyle(list);
  const rowHeight = () => parseFloat(style.getPropertyValue('--row-height'));
  const size = { height: rowHeight() };
  const rows = new Virtualizer<HTMLUListElement, HTMLLIElement>({
    count,
    getScrollElement: () => list,
    estimateSize: () => size.height,
    gap: parseFloat(style.rowGap),
    paddingStart: parseFloat(style.paddingTop),
    overscan: 5,
    scrollToFn: elementScroll,
    observeElementOffset,
    observeElementRect: (instance, notify) =>
      observeElementRect(instance, (rect) => {
        // Keep the current window while search hides the entire section.
        if (!rect.height) return;
        const height = rowHeight();
        if (size.height !== height) {
          size.height = height;
          instance.measure();
        }
        notify(rect);
      }),
    onChange: (instance) => render(instance.getVirtualIndexes()),
  });
  // TanStack's framework adapter lifecycle attaches and releases the scroll observers.
  // oxlint-disable-next-line no-underscore-dangle
  const dispose = rows._didMount();
  // oxlint-disable-next-line no-underscore-dangle
  rows._willUpdate();
  return dispose;
}
