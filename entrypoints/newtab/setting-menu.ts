import { getRequiredElement } from './render';

export function bindSettingMenu(
  settingsDialog: HTMLDialogElement,
  id: string,
  choose: (value: string) => void,
  wrapTo?: HTMLButtonElement,
) {
  const trigger = getRequiredElement(id, HTMLButtonElement);
  const menu = getRequiredElement(id + '-menu', HTMLElement);
  const label = getRequiredElement(id + '-value', HTMLElement);
  const items = Array.from(menu.querySelectorAll('button'));
  function select(value: string) {
    trigger.value = value;
    for (const item of items) {
      item.setAttribute('aria-checked', String(item.value === value));
      if (item.value === value) label.textContent = item.textContent.trim();
    }
  }
  function position() {
    if (!menu.matches(':popover-open')) return;
    const box = trigger.getBoundingClientRect();
    const dialog = settingsDialog.getBoundingClientRect();
    const top = Math.max(0, dialog.top + settingsDialog.clientTop);
    const bottom = Math.min(
      window.innerHeight,
      dialog.top + settingsDialog.clientTop + settingsDialog.clientHeight,
    );
    if (box.bottom <= top || box.top >= bottom) {
      const ownsFocus = menu.contains(document.activeElement) || document.activeElement === trigger;
      menu.hidePopover();
      if (ownsFocus) {
        const controls = settingsDialog.querySelectorAll<HTMLElement>(
          'input, button:not([role="menuitemradio"])',
        );
        const visible = Array.from(controls).filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.height > 0 && rect.bottom > top && rect.top < bottom;
        });
        if (box.top >= bottom) visible.reverse();
        const target = visible.find((control) => {
          const rect = control.getBoundingClientRect();
          return rect.top >= top && rect.bottom <= bottom;
        });
        (target ?? visible[0] ?? settingsDialog).focus({ preventScroll: true });
      }
      return;
    }
    const above = box.top - 14;
    const below = window.innerHeight - box.bottom - 14;
    menu.style.width = box.width + 'px';
    const up = below < menu.scrollHeight && above > below;
    menu.style.maxHeight = Math.max(0, up ? above : below) + 'px';
    menu.style.left = box.left + 'px';
    menu.style.top = (up ? box.top - menu.offsetHeight - 6 : box.bottom + 6) + 'px';
    if (menu.contains(document.activeElement))
      document.activeElement?.scrollIntoView({ block: 'nearest' });
  }
  menu.addEventListener('beforetoggle', (event) => {
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') requestAnimationFrame(position);
  });
  menu.addEventListener('toggle', () => {
    if (!menu.matches(':popover-open')) return;
    position();
    if (!menu.matches(':popover-open')) return;
    const selected = items.find((item) => item.value === trigger.value);
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest' });
  });
  settingsDialog.addEventListener('scroll', position);
  settingsDialog.addEventListener('transitionend', position);
  window.addEventListener('resize', position);
  trigger.addEventListener('keydown', (event) => {
    if (event.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (!menu.matches(':popover-open')) trigger.click();
  });
  menu.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Tab' || event.key === 'Escape') {
      const next = event.key === 'Tab' && !event.shiftKey ? wrapTo : undefined;
      if (event.key === 'Escape' || next) event.preventDefault();
      menu.hidePopover();
      (next ?? trigger).focus();
      return;
    }
    const current = items.findIndex((item) => item === document.activeElement);
    const next: Record<string, number> = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (Object.hasOwn(next, event.key)) {
      event.preventDefault();
      items[next[event.key]].focus();
    }
  });
  for (const item of items)
    item.addEventListener('click', () => {
      // Scroll and resize events may still be queued when Enter activates the item.
      position();
      if (!menu.matches(':popover-open')) return;
      menu.hidePopover();
      trigger.focus();
      // Each setting selects its committed value when it is applied.
      choose(item.value);
    });
  return select;
}
