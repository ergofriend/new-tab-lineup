import type { ReadonlySignal } from '@preact/signals';
import type { RefObject, TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Language } from '@/shared/i18n';
import { loadPositioning } from '../../ui/dom';
import { Icon } from '../../ui/icon';
import { isComposing } from '../../ui/shortcuts';

interface SettingMenuProps<T extends string> {
  id: string;
  label: string;
  selection: ReadonlySignal<T>;
  choices: readonly [T, string, Language?][];
  choose: (value: T) => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}

function checkTrigger(trigger: HTMLButtonElement, menu: HTMLElement) {
  const settingsDialog = trigger.closest('dialog');
  if (!settingsDialog?.open || !menu.matches(':popover-open')) return false;
  const box = trigger.getBoundingClientRect();
  const dialog = settingsDialog.getBoundingClientRect();
  const pinned = settingsDialog.querySelector('header:has([role="alert"])');
  const top = Math.max(
    0,
    dialog.top + settingsDialog.clientTop,
    pinned?.getBoundingClientRect().bottom ?? 0,
  );
  const bottom = Math.min(
    window.innerHeight,
    dialog.top + settingsDialog.clientTop + settingsDialog.clientHeight,
  );
  if (box.bottom <= top || box.top >= bottom) {
    const ownsFocus = menu.contains(document.activeElement) || document.activeElement === trigger;
    menu.hidePopover();
    if (ownsFocus) {
      const controls = settingsDialog.querySelectorAll<HTMLElement>(
        'input:not([type=radio]), input:checked, button:not([popover] *)',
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
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
  if (menu.contains(document.activeElement))
    document.activeElement?.scrollIntoView({ block: 'nearest' });
}

export function SettingMenu<T extends string>({
  id,
  label,
  selection,
  choices,
  choose,
  buttonRef,
}: SettingMenuProps<T>) {
  const value = selection.value;
  const title = choices.find(([key]) => key === value)?.[1];
  const ownButton = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? ownButton;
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
    // Only a change to the dialog itself can move the anchor during a transition.
    dialog.addEventListener(
      'transitionend',
      (event) => {
        if (event.target === dialog && event.propertyName === 'transform') update();
      },
      { signal },
    );
    window.addEventListener('resize', update, { signal });
    return () => controller.abort();
  }, [open]);

  function close() {
    const trigger = button.current;
    const menu = popover.current;
    if (!trigger || !menu || !checkTrigger(trigger, menu)) return false;
    menu.hidePopover();
    trigger.focus();
    return true;
  }

  function navigate(event: TargetedKeyboardEvent<HTMLDivElement>) {
    const trigger = button.current;
    if (!trigger || isComposing(event)) return;
    const menu = event.currentTarget;
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') event.preventDefault();
      menu.hidePopover();
      trigger.focus();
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
          if (isComposing(event)) return;
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          if (!popover.current?.matches(':popover-open')) event.currentTarget.click();
        }}
      >
        <span id={valueId}>{title}</span>
        <span class="setting-arrows">
          <Icon name="up" />
          <Icon name="down" />
        </span>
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
            // Resizing a short window can leave a focused trigger outside the dialog viewport.
            button.current?.scrollIntoView({ block: 'nearest' });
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
              if (close()) choose(key);
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
