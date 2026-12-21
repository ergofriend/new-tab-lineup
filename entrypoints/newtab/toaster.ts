import {
  cancelActiveToastSwipe,
  markToastRemoving,
  renderToastStack,
  type FileUrlToastItem,
  type StatusToastItem,
  type ToastItem,
} from './render';
import {
  clearInteractionPauses,
  createToastTimer,
  TOAST_AUTO_DISMISS_MS,
  TOAST_COPIED_DISMISS_MS,
  TOAST_EXIT_MS,
  TOAST_STATUS_DISMISS_MS,
  upsertToastStack,
  type ToastPauseReason,
  type ToastTimer,
} from './toast-timer';

type ManagedToast = ToastItem & {
  timer: ToastTimer;
};

export type Toaster = ReturnType<typeof bindToaster>;

export function bindToaster(toaster: HTMLOListElement, status: HTMLElement) {
  let sequence = 0;
  let stack: ManagedToast[] = [];
  const pauses = new Set<ToastPauseReason>();
  if (document.hidden) pauses.add('hidden');

  function syncExpanded() {
    toaster.dataset.expanded = String(
      stack.length > 0 && (pauses.has('hover') || pauses.has('focus')),
    );
  }

  function pause(reason: ToastPauseReason) {
    pauses.add(reason);
    for (const toast of stack) toast.timer.pause(reason);
    syncExpanded();
  }

  function resume(reason: ToastPauseReason) {
    if (!pauses.delete(reason)) return;
    for (const toast of stack) toast.timer.resume(reason);
    syncExpanded();
  }

  function retire(toast: ManagedToast, options?: { swipeOut?: boolean }) {
    toast.timer.stop();
    const li = markToastRemoving(toaster, toast.id, options);
    if (!li) return;
    if (document.activeElement instanceof HTMLElement && li.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    window.setTimeout(() => li.remove(), TOAST_EXIT_MS);
  }

  function redraw() {
    renderToastStack(toaster, stack, {
      onCopy: (id) => void copyUrls(id),
      onDismiss: dismiss,
    });
    syncExpanded();
  }

  function show(item: Omit<FileUrlToastItem, 'id'> | Omit<StatusToastItem, 'id'>) {
    let toast = stack.find((entry) => entry.key === item.key);
    if (toast) {
      Object.assign(toast, item);
    } else {
      const id = item.kind + '-toast-' + String(++sequence);
      const timer = createToastTimer(() => dismiss(id), pauses);
      toast = { ...item, id, timer };
    }

    const { items, evicted } = upsertToastStack(stack, toast);
    stack = items;
    for (const old of evicted) retire(old);
    toast.timer.start(
      item.kind === 'status' && item.tone !== 'error'
        ? TOAST_STATUS_DISMISS_MS
        : TOAST_AUTO_DISMISS_MS,
    );
    redraw();
  }

  function dismissMatching(
    matches: (toast: ManagedToast) => boolean,
    options?: { swipeOut?: boolean },
  ) {
    const removed = stack.filter(matches);
    if (!removed.length) return;
    stack = stack.filter((toast) => !removed.includes(toast));
    for (const toast of removed) retire(toast, options);
    if (!stack.length) clearInteractionPauses(pauses);
    redraw();
  }

  function dismiss(id: string, options?: { swipeOut?: boolean }) {
    dismissMatching((toast) => toast.id === id, options);
  }

  async function copyUrls(id: string) {
    const current = stack.find((item) => item.id === id);
    if (!current || current.kind === 'status') return;
    try {
      await navigator.clipboard.writeText(current.urls.join('\n'));
      if (!stack.includes(current)) return;
      current.copied = true;
      current.copyFailed = false;
      current.timer.start(TOAST_COPIED_DISMISS_MS);
    } catch {
      if (!stack.includes(current)) return;
      current.copied = false;
      current.copyFailed = true;
    }
    redraw();
  }

  toaster.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse' && stack.length) pause('hover');
  });
  toaster.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') resume('hover');
  });
  // Escape can cancel a swipe while the pointer is still down.
  toaster.addEventListener('pointerdown', () => {
    if (stack.length) pause('press');
  });
  window.addEventListener('pointerup', () => resume('press'));
  window.addEventListener('pointercancel', () => resume('press'));
  toaster.addEventListener('focusin', () => {
    if (stack.length) pause('focus');
  });
  toaster.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && toaster.contains(event.relatedTarget)) return;
    resume('focus');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause('hidden');
    else resume('hidden');
  });

  function showStatus(
    messageJa: string,
    messageEn: string,
    tone: StatusToastItem['tone'] = 'default',
  ) {
    status.textContent = '';
    show({ kind: 'status', key: `status:${tone}:${messageEn}`, messageJa, messageEn, tone });
  }

  return {
    redraw,
    showStatus,
    showFileUrls(urls: readonly string[]) {
      if (!urls.length) return;
      show({
        kind: 'file-url',
        key: urls.join('\n'),
        urls: [...urls],
        copied: false,
        copyFailed: false,
      });
    },
    dismissFileUrls: () => dismissMatching((toast) => toast.kind !== 'status'),
    hasFocus: () => stack.length > 0 && toaster.contains(document.activeElement),
    cancelSwipe: () => cancelActiveToastSwipe(toaster),
    dismissFirst() {
      if (!stack.length) return false;
      dismiss(stack[0].id);
      return true;
    },
  };
}
