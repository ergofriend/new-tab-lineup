import { onNextFrame } from '@/shared/scheduling';

// Read every dirty list before changing card backgrounds. Adding or removing
// rows can change the scroll range without resizing the visible part of the list.
const dirtyLists = new Set<Element>();
function flushShadows() {
  const updates = Array.from(dirtyLists, (list) => {
    const card = list.closest<HTMLElement>('.panel, .saved-folder');
    // Neither list has side borders, so only a non-overlay scrollbar takes width.
    if (list instanceof HTMLElement && list.offsetWidth > list.clientWidth) {
      return { card, top: 0, bottom: 0 };
    }
    const top = list.scrollTop;
    return { card, top, bottom: list.scrollHeight - list.clientHeight - top };
  });
  dirtyLists.clear();
  for (const { card, top, bottom } of updates) {
    if (!card) continue;
    setShadow(card, '--top-strength', top);
    setShadow(card, '--bottom-strength', bottom);
  }
}
function setShadow(card: HTMLElement, property: string, distance: number) {
  // Firefox can leave a subpixel remainder at either limit.
  const value = distance <= 1 ? '0' : String(Math.min(1, distance / 24));
  if (card.style.getPropertyValue(property) !== value) card.style.setProperty(property, value);
}
const scheduleShadows = onNextFrame(flushShadows);
const listSizes = new ResizeObserver((entries) => {
  for (const { target } of entries) dirtyLists.add(target);
  flushShadows();
});

export function watchList(list: HTMLElement) {
  const refresh = () => {
    dirtyLists.add(list);
    scheduleShadows();
  };
  listSizes.observe(list);
  const rows = new MutationObserver(refresh);
  rows.observe(list, { childList: true });
  list.addEventListener('scroll', refresh, { passive: true });
  return () => {
    rows.disconnect();
    listSizes.unobserve(list);
    list.removeEventListener('scroll', refresh);
    dirtyLists.delete(list);
  };
}
