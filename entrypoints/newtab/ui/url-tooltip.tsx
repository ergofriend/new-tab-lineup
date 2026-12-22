import { useSignal, type ReadonlySignal, type Signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { debounce } from '@/shared/scheduling';
import { loadPositioning } from './dom';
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
  readonly title: string | undefined;
  readonly keyboard: boolean;
}

function titleElement(owner: HTMLElement) {
  return owner.querySelector<HTMLElement>('.item-title, .bm-pill > span');
}

function canShow({ owner, address, title, keyboard }: Preview) {
  return (
    owner.isConnected &&
    owner.getClientRects().length > 0 &&
    owner.getAttribute('aria-description') === address &&
    titleElement(owner)?.textContent === title &&
    (keyboard || !urlLineFits(owner))
  );
}

interface VisiblePreview {
  owner: HTMLElement;
  text: string;
  floating: Awaited<ReturnType<typeof loadPositioning>>;
}

export function UrlTooltip({ showUrls }: { showUrls: ReadonlySignal<boolean> }) {
  const element = useRef<HTMLDivElement>(null);
  const visible = useSignal<VisiblePreview>();
  const current = visible.value;

  useLayoutEffect(() => {
    if (!element.current) return undefined;
    return watchPreviews(element.current, visible, showUrls);
  }, [visible, showUrls]);
  useLayoutEffect(() => {
    const tooltip = element.current;
    if (!current || !tooltip) return;
    tooltip.scrollTop = 0;
    if (current.floating) void current.floating.positionFloating(current.owner, tooltip, 'tooltip');
    else tooltip.style.inset = 'auto auto 8px 8px';
  }, [current]);
  return (
    <div id="url-tooltip" ref={element} dir="ltr" aria-hidden="true" hidden={!current}>
      {current?.text}
    </div>
  );
}

function watchPreviews(
  tooltip: HTMLDivElement,
  visible: Signal<VisiblePreview | undefined>,
  showUrls: ReadonlySignal<boolean>,
) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const capture = { ...options, capture: true };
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
    if (visible.peek()) {
      instantUntil = performance.now() + 300;
      visible.value = undefined;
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
    const { owner, address } = request;
    const title = titleElement(owner);
    const text =
      title && title.scrollWidth > title.clientWidth ? title.textContent + '\n' + address : address;
    visible.value = { owner, text: text ?? '', floating };
  }

  function show(owner: HTMLElement, keyboard: boolean) {
    dismiss();
    if (!keyboard && urlLineFits(owner)) return;
    const request = {
      owner,
      keyboard,
      address: owner.getAttribute('aria-description'),
      title: titleElement(owner)?.textContent,
    };
    preview = request;
    // Preact can edit a keyed row's title in place without replacing the owner.
    changes.observe(owner, { subtree: true, characterData: true });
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

  document.addEventListener(
    'pointermove',
    (event) => {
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
    },
    options,
  );
  document.addEventListener(
    'pointerout',
    (event) => {
      if (!hovered || urlTooltipOwner(event.relatedTarget) === hovered.owner) return;
      leaveRow();
    },
    options,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerType === 'touch') ignoreMouseUntil = performance.now() + 50;
    },
    options,
  );
  document.addEventListener(
    'focusin',
    (event) => {
      const next = urlTooltipOwner(event.target);
      if (next && next.matches(':focus-visible')) show(next, true);
      else dismiss();
    },
    options,
  );
  document.addEventListener('focusout', dismiss, options);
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
    capture,
  );
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target !== tooltip && !focusFrame) dismiss();
    },
    capture,
  );
  document.addEventListener('pointerdown', dismiss, capture);
  document.addEventListener('visibilitychange', dismiss, options);
  window.addEventListener('blur', dismiss, options);
  window.addEventListener(
    'resize',
    () => {
      leaveRow();
      dismiss();
    },
    options,
  );
  const unsubscribe = showUrls.subscribe(() => {
    if (hovered?.owner.querySelector('.item-url')) leaveRow();
  });
  return () => {
    controller.abort();
    unsubscribe();
    lineSize.disconnect();
    dismiss();
  };
}
