import { getRequiredElement, loadPositioning } from './render';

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
  function checkTrigger() {
    if (!menu.matches(':popover-open')) return false;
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
      return false;
    }
    return true;
  }

  async function position() {
    if (!menu.matches(':popover-open')) return;
    const floating = await loadPositioning();
    if (!checkTrigger()) return;
    if (floating) await floating.positionFloating(trigger, menu, 'menu');
    else {
      // The current tab can outlive its bundled code after an extension update.
      menu.style.inset = '0';
      menu.style.margin = 'auto';
    }
    if (!menu.matches(':popover-open')) return;
    if (menu.style.visibility === 'hidden') {
      menu.style.visibility = '';
      items.find((item) => item.value === trigger.value)?.focus({ preventScroll: true });
    }
    if (menu.contains(document.activeElement))
      document.activeElement?.scrollIntoView({ block: 'nearest' });
  }
  menu.addEventListener('beforetoggle', (event) => {
    const opening = event.newState === 'open';
    trigger.setAttribute('aria-expanded', String(opening));
    if (opening) {
      menu.style.visibility = 'hidden';
      menu.style.maxHeight = '';
    }
  });
  trigger.addEventListener('blur', () => {
    // Tab can move on before the initial import resolves.
    if (menu.style.visibility === 'hidden' && menu.matches(':popover-open')) menu.hidePopover();
  });
  menu.addEventListener('toggle', () => void position());
  settingsDialog.addEventListener('scroll', () => void position());
  settingsDialog.addEventListener('transitionend', () => void position());
  window.addEventListener('resize', () => void position());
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
      if (!checkTrigger()) return;
      menu.hidePopover();
      trigger.focus();
      // Each setting selects its committed value when it is applied.
      choose(item.value);
    });
  return select;
}
