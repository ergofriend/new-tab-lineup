import { getRequiredElement, loadPositioning, renderUrlTooltip } from './render';

function urlTooltipOwner(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('button')) return null;
  return node.closest<HTMLElement>('[aria-description]');
}

function urlLineFits(owner: HTMLElement) {
  // Compare the rendered address with its own box, not with the full URL or title.
  const line = owner.querySelector<HTMLElement>('.item-url');
  return !!line && line.clientWidth > 0 && line.scrollWidth <= line.clientWidth;
}

export function bindUrlTooltip() {
  const tooltip = getRequiredElement('url-tooltip', HTMLDivElement);
  let target: HTMLElement | null = null;
  let preview = 0;
  let pointerTarget: HTMLElement | null = null;
  let timer: number | undefined;
  let focusFrame = 0;
  let instantUntil = 0;
  let ignoreMouseUntil = 0;
  let address: string | null = null;
  let keyboardPreview = false;
  let pointerWidth = 0;
  const lineSize = new ResizeObserver(([entry]) => {
    if (entry && entry.target.clientWidth !== pointerWidth) leaveRow();
  });

  function leaveRow() {
    lineSize.disconnect();
    if (pointerTarget && target === pointerTarget) dismiss();
    pointerTarget = null;
  }

  const changes = new MutationObserver(() => {
    if (
      target &&
      (!target.isConnected ||
        !target.getClientRects().length ||
        target.getAttribute('aria-description') !== address ||
        (!keyboardPreview && urlLineFits(target)))
    )
      dismiss();
  });

  function dismiss() {
    window.clearTimeout(timer);
    cancelAnimationFrame(focusFrame);
    focusFrame = 0;
    changes.disconnect();
    target = null;
    preview++;
    if (!tooltip.hidden) {
      instantUntil = performance.now() + 300;
      tooltip.hidden = true;
      tooltip.textContent = '';
    }
  }

  function show(next: HTMLElement, keyboard: boolean) {
    dismiss();
    if (!keyboard && urlLineFits(next)) return;
    keyboardPreview = keyboard;
    target = next;
    address = next.getAttribute('aria-description');
    changes.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['hidden', 'aria-description', 'class'],
    });
    const request = preview;
    const open = async () => {
      const floating = await loadPositioning();
      if (preview !== request) return;
      if (!next.isConnected || !next.getClientRects().length || (!keyboard && urlLineFits(next))) {
        dismiss();
        return;
      }
      renderUrlTooltip(tooltip, next);
      if (floating) await floating.positionFloating(next, tooltip, 'tooltip');
      else tooltip.style.inset = 'auto auto 8px 8px';
    };
    // Tab can scroll the focused row into view before the next paint.
    if (keyboard) {
      focusFrame = requestAnimationFrame(() => {
        focusFrame = 0;
        void open();
      });
    } else if (performance.now() < instantUntil) void open();
    else timer = window.setTimeout(() => void open(), 500);
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || event.buttons || performance.now() < ignoreMouseUntil)
      return;
    const next = urlTooltipOwner(event.target);
    if (next === pointerTarget) return;
    leaveRow();
    pointerTarget = next;
    const line = next?.querySelector<HTMLElement>('.item-url');
    if (line && line.clientWidth > 0) {
      pointerWidth = line.clientWidth;
      lineSize.observe(line);
    }
    if (next && next !== target) show(next, false);
  });
  document.addEventListener('pointerout', (event) => {
    if (!pointerTarget || urlTooltipOwner(event.relatedTarget) === pointerTarget) return;
    leaveRow();
  });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') ignoreMouseUntil = performance.now() + 50;
  });
  document.addEventListener('focusin', (event) => {
    const next = urlTooltipOwner(event.target);
    if (next && next.matches(':focus-visible')) show(next, true);
    else dismiss();
  });
  document.addEventListener('focusout', dismiss);
  document.addEventListener(
    'keydown',
    (event) => {
      if (!target || event.isComposing) return;
      if (event.key === 'Escape') {
        if (!tooltip.hidden) {
          event.preventDefault();
          event.stopPropagation();
        }
        dismiss();
      } else if (
        !tooltip.hidden &&
        tooltip.scrollHeight > tooltip.clientHeight &&
        (event.key === 'PageDown' || event.key === 'PageUp')
      ) {
        event.preventDefault();
        tooltip.scrollTop += (event.key === 'PageDown' ? 1 : -1) * (tooltip.clientHeight - 20);
      }
    },
    true,
  );
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target !== tooltip && !focusFrame) dismiss();
    },
    true,
  );
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('visibilitychange', dismiss);
  window.addEventListener('blur', dismiss);
  window.addEventListener('resize', () => {
    leaveRow();
    dismiss();
  });
  return () => {
    if (pointerTarget?.querySelector('.item-url')) leaveRow();
  };
}
