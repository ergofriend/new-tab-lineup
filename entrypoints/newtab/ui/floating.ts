import { computePosition, flip, offset, shift, size } from '@floating-ui/dom';

// Both elements use position: fixed. A popover can extend beyond the scrolling
// dialog, and a preview can extend beyond the list containing its row.
export async function positionFloating(
  anchor: HTMLElement,
  popup: HTMLElement,
  kind: 'menu' | 'tooltip',
) {
  const menu = kind === 'menu';
  const bounds = {
    boundary: [],
    padding: 8,
    // Chrome's root clientWidth includes the reserved scrollbar gutter.
    rootBoundary: {
      x: 0,
      y: 0,
      width: document.body.clientWidth,
      height: document.documentElement.clientHeight,
    },
  };
  const { x, y } = await computePosition(anchor, popup, {
    strategy: 'fixed',
    placement: menu ? 'bottom-start' : 'top-start',
    middleware: [
      offset(menu ? 6 : 8),
      flip({ ...bounds, crossAxis: false }),
      shift({ ...bounds, crossAxis: !menu }),
      menu &&
        size({
          ...bounds,
          apply({ availableHeight, rects }) {
            popup.style.width = rects.reference.width + 'px';
            popup.style.maxHeight = Math.max(0, availableHeight) + 'px';
          },
        }),
    ],
  });
  popup.style.left = x + 'px';
  popup.style.top = y + 'px';
}
