import { getRequiredElement, loadPositioning, renderUrlTooltip } from './render';
import { debounce } from './scheduling';
import { isComposing } from './shortcuts';

function urlTooltipOwner(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('button')) return null;
  return node.closest<HTMLElement>('[aria-description]');
}

function urlLineFits(owner: HTMLElement) {
  // Compare the rendered address with its own box, not with the full URL or title.
  const line = owner.querySelector<HTMLElement>('.item-url');
  return !!line && line.clientWidth > 0 && line.scrollWidth <= line.clientWidth;
}

interface Preview {
  readonly owner: HTMLElement;
  readonly address: string | null;
  readonly keyboard: boolean;
}

function canShow({ owner, address, keyboard }: Preview) {
  return (
    owner.isConnected &&
    owner.getClientRects().length > 0 &&
    owner.getAttribute('aria-description') === address &&
    (keyboard || !urlLineFits(owner))
  );
}

export function bindUrlTooltip() {
  const tooltip = getRequiredElement('url-tooltip', HTMLDivElement);
  let preview: Preview | undefined;
  let hovered: { readonly owner: HTMLElement; readonly width?: number } | undefined;
  let focusFrame = 0;
  let instantUntil = 0;
  let ignoreMouseUntil = 0;
  const hoverDelay = debounce(() => {
    if (preview) void open(preview);
  }, 500);
  const lineSize = new ResizeObserver(([entry]) => {
    if (
      entry &&
      hovered?.owner.contains(entry.target) &&
      entry.target.clientWidth !== hovered.width
    )
      leaveRow();
  });

  function leaveRow() {
    lineSize.disconnect();
    if (hovered && preview?.owner === hovered.owner) dismiss();
    hovered = undefined;
  }

  const changes = new MutationObserver(() => {
    if (preview && !canShow(preview)) dismiss();
  });

  function dismiss() {
    hoverDelay.cancel();
    cancelAnimationFrame(focusFrame);
    focusFrame = 0;
    changes.disconnect();
    preview = undefined;
    if (!tooltip.hidden) {
      instantUntil = performance.now() + 300;
      tooltip.hidden = true;
      tooltip.textContent = '';
    }
  }

  async function open(request: Preview) {
    const floating = await loadPositioning();
    // A second visit to the same element is still a different preview.
    if (request !== preview) return;
    if (!canShow(request)) {
      dismiss();
      return;
    }
    renderUrlTooltip(tooltip, request.owner);
    if (floating) await floating.positionFloating(request.owner, tooltip, 'tooltip');
    else tooltip.style.inset = 'auto auto 8px 8px';
  }

  function show(owner: HTMLElement, keyboard: boolean) {
    dismiss();
    if (!keyboard && urlLineFits(owner)) return;
    const request = { owner, keyboard, address: owner.getAttribute('aria-description') };
    preview = request;
    changes.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['hidden', 'aria-description', 'class'],
    });
    // Tab can scroll the focused row into view before the next paint.
    if (keyboard) {
      focusFrame = requestAnimationFrame(() => {
        focusFrame = 0;
        void open(request);
      });
    } else if (performance.now() < instantUntil) void open(request);
    else hoverDelay.schedule();
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || event.buttons || performance.now() < ignoreMouseUntil)
      return;
    const next = urlTooltipOwner(event.target);
    if (next === (hovered?.owner ?? null)) return;
    leaveRow();
    if (!next) return;
    const line = next.querySelector<HTMLElement>('.item-url');
    hovered = { owner: next, width: line?.clientWidth };
    if (line && hovered.width) lineSize.observe(line);
    if (next !== preview?.owner) show(next, false);
  });
  document.addEventListener('pointerout', (event) => {
    if (!hovered || urlTooltipOwner(event.relatedTarget) === hovered.owner) return;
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
      if (!preview || isComposing(event)) return;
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
    if (hovered?.owner.querySelector('.item-url')) leaveRow();
  };
}
