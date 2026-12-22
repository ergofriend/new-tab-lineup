import { lazy } from '@/shared/scheduling';

// Keep positioning off the startup path and share the first load across menus and previews.
export const loadPositioning = lazy(() => import('./floating').catch(() => null));

export function isInView(target: Element, coverage: 'any' | 'full') {
  const bounds = target.getBoundingClientRect();
  const list = target.closest('.saved-members, .item-list')?.getBoundingClientRect();
  const top = Math.max(0, list?.top ?? 0);
  const bottom = Math.min(innerHeight, list?.bottom ?? innerHeight);
  return coverage === 'full'
    ? bounds.top >= top && bounds.bottom <= bottom
    : bounds.bottom > top && bounds.top < bottom;
}

export function revealFocus(target: HTMLElement) {
  target.focus({ preventScroll: true });
  const reveal = () => {
    if (document.activeElement === target && !isInView(target, 'full')) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  reveal();
  requestAnimationFrame(() => requestAnimationFrame(reveal));
}
