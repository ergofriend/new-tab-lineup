// Include any unfinished transition so a second click can reverse it in place.
export function visibleWidth(surface: HTMLElement | null, event?: MouseEvent) {
  if (!event?.detail || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
  return surface?.getBoundingClientRect().width;
}

export function animateFolder(
  surface: HTMLElement,
  list: HTMLElement,
  from: number,
  back: boolean,
) {
  const header = surface.parentElement?.querySelector('.expanded-header');
  const width = surface.getBoundingClientRect().width;
  if (!header || !width) return undefined;

  const offset = (from - width) / 2;
  const slide = 12;
  const motion = offset
    ? { duration: 220, easing: 'cubic-bezier(0.28, 0.08, 0.22, 1)' }
    : { duration: 150, easing: 'ease-out' };
  const animations: Animation[] = [];
  function move(element: Element, start: Keyframe, end: Keyframe = {}) {
    animations.push(element.animate([start, end], motion));
  }
  function reveal(element: Element, inset: string) {
    move(element, { clipPath: `inset(${inset})` }, { clipPath: 'inset(0)' });
  }

  // Follow the left edge with a small directional inset so titles stay readable.
  move(list, { opacity: 0.22, translate: `${-offset + (back ? -slide : slide)}px` });
  if (offset) {
    // Lay out the grid once at its final width. Only the background stretches.
    move(surface, { transform: `scaleX(${from / width})` });
    for (const item of header.querySelectorAll(
      '.folder-path-nav, .expanded-close, .search-box, .folder-options-trigger',
    )) {
      const path = item.matches('.folder-path-nav');
      move(item, {
        translate: `${path ? -offset : offset}px`,
        opacity: path || item.matches('.expanded-close') ? 1 : 0,
      });
      // Leave room for the search box as the two edges move apart.
      if (path && offset < 0) reveal(item, `0 ${-2 * offset}px 0 0`);
    }
    if (offset < 0) {
      reveal(header, `0 ${-offset}px`);
      reveal(list, `0 ${slide - 2 * offset}px 0 ${slide}px`);
    }
  }
  return () => animations.forEach((animation) => animation.cancel());
}
