import type { ReadonlySignal } from '@preact/signals';
import type { TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Language } from '@/shared/browser/runtime';
import { loadPositioning } from '../../ui/dom';
import { isComposing } from '../../ui/shortcuts';

interface SettingMenuProps<T extends string | number> {
  id: string;
  label: string;
  selection: ReadonlySignal<T>;
  choices: readonly [T, string, Language?][];
  choose: (value: T) => void;
  describedBy?: string;
  wrapTab?: boolean;
}

function checkTrigger(trigger: HTMLButtonElement, menu: HTMLElement) {
  const settingsDialog = trigger.closest('dialog');
  if (!settingsDialog?.open || !menu.matches(':popover-open')) return false;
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

async function position(trigger: HTMLButtonElement | null, menu: HTMLElement) {
  if (!trigger || !menu.matches(':popover-open')) return;
  const floating = await loadPositioning();
  if (!checkTrigger(trigger, menu)) return;
  if (floating) await floating.positionFloating(trigger, menu, 'menu');
  else {
    // The current tab can outlive its bundled code after an extension update.
    menu.style.inset = '0';
    menu.style.margin = 'auto';
  }
  if (!menu.matches(':popover-open')) return;
  if (menu.style.visibility === 'hidden') {
    menu.style.visibility = '';
    menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
  if (menu.contains(document.activeElement))
    document.activeElement?.scrollIntoView({ block: 'nearest' });
}

export function SettingMenu<T extends string | number>({
  id,
  label,
  selection,
  choices,
  choose,
  describedBy,
  wrapTab,
}: SettingMenuProps<T>) {
  const value = selection.value;
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const menuId = id + '-menu';
  const labelId = id + '-label';
  const valueId = id + '-value';

  useLayoutEffect(() => {
    const trigger = button.current;
    const menu = popover.current;
    const dialog = trigger?.closest('dialog');
    if (!open || !trigger || !menu || !dialog) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const update = () => void position(trigger, menu);
    dialog.addEventListener('scroll', update, { signal });
    dialog.addEventListener('transitionend', update, { signal });
    window.addEventListener('resize', update, { signal });
    return () => controller.abort();
  }, [open]);

  function navigate(event: TargetedKeyboardEvent<HTMLDivElement>) {
    const trigger = button.current;
    if (!trigger || isComposing(event)) return;
    const menu = event.currentTarget;
    if (event.key === 'Tab' || event.key === 'Escape') {
      const wrap = event.key === 'Tab' && !event.shiftKey && wrapTab;
      if (event.key === 'Escape' || wrap) event.preventDefault();
      menu.hidePopover();
      if (wrap) trigger.closest('dialog')?.querySelector('button')?.focus();
      else trigger.focus();
      return;
    }
    const items = Array.from(menu.querySelectorAll('button'));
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
  }

  return (
    <div class="setting-row">
      <label id={labelId} for={id}>
        {label}
      </label>
      <button
        type="button"
        class="setting-choice"
        id={id}
        value={value}
        aria-labelledby={labelId + ' ' + valueId}
        aria-describedby={describedBy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        popovertarget={menuId}
        ref={button}
        onBlur={() => {
          // Tab can move on before the positioning module loads.
          const menu = popover.current;
          if (menu?.style.visibility === 'hidden' && menu.matches(':popover-open'))
            menu.hidePopover();
        }}
        onKeyDown={(event) => {
          if (isComposing(event) || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          if (!popover.current?.matches(':popover-open')) event.currentTarget.click();
        }}
      >
        <span id={valueId}>{choices.find(([key]) => key === value)?.[1]}</span>
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m3 6 5 5 5-5" />
        </svg>
      </button>
      <div
        class="setting-menu"
        id={menuId}
        role="menu"
        aria-labelledby={labelId}
        popover="auto"
        ref={popover}
        onBeforeToggle={(event) => {
          const opening = event.newState === 'open';
          setOpen(opening);
          if (opening) {
            event.currentTarget.style.visibility = 'hidden';
            event.currentTarget.style.maxHeight = '';
          }
        }}
        onToggle={(event) => void position(button.current, event.currentTarget)}
        onKeyDown={navigate}
      >
        {choices.map(([key, text, lang]) => (
          <button
            type="button"
            role="menuitemradio"
            key={key}
            tabIndex={-1}
            lang={lang}
            value={key}
            aria-checked={value === key}
            onClick={() => {
              const trigger = button.current;
              const menu = popover.current;
              if (!trigger || !menu || !checkTrigger(trigger, menu)) return;
              menu.hidePopover();
              trigger.focus();
              choose(key);
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
