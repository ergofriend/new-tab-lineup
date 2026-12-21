import { render, type VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { toast, Toaster } from 'sonner';
import { t } from './language';

// Retain the last frame only for the mounted toast's exit animation, never in Sonner's history.
function Message({
  content,
  updateFocus,
}: {
  content: () => VNode | null;
  updateFocus: () => void;
}) {
  // Firefox can remove a focused button without firing focusout.
  useLayoutEffect(() => updateFocus, [updateFocus]);
  const previous = useRef<VNode | null>(null);
  previous.current = content() ?? previous.current;
  return previous.current;
}

export function mountNotifications(
  root: HTMLElement,
  forget: (id: number) => void,
  refresh: () => void,
) {
  // Sonner pauses on hover and pointer presses, but a keyboard user may need longer.
  let focused = false;
  function updateFocus() {
    // A blur can fire during unmount. Let Preact finish removing the old item first.
    queueMicrotask(() => {
      const next = !!root.querySelector(':focus-visible, button:focus, textarea:focus');
      if (focused === next) return;
      focused = next;
      refresh();
    });
  }
  root.addEventListener('focusin', updateFocus);
  root.addEventListener('focusout', updateFocus);

  function redraw() {
    render(
      <Toaster
        expand={focused}
        hotkey={[]}
        swipeDirections={['bottom']}
        gap={14}
        closeButton
        customAriaLabel={t('通知', 'Notifications')}
        toastOptions={{
          closeButtonAriaLabel: t('通知を閉じる', 'Dismiss notification'),
          classNames: { toast: 'toast', closeButton: 'toast-close-btn' },
        }}
      />,
      root,
    );
  }
  redraw();

  function cancelSwipe() {
    const item = root.querySelector<HTMLElement>('[data-swiping="true"][data-removed="false"]');
    if (!item) return false;
    // End Sonner's drag without releasing its pause until the real pointerup.
    item.style.removeProperty('--swipe-amount-y');
    item.dispatchEvent(new Event('dragend', { bubbles: true }));
    return true;
  }

  root.addEventListener('pointercancel', (event) => {
    // Sonner resumes timers on pointerup, which a cancelled pointer never sends.
    if (!(event.target instanceof Element)) return;
    cancelSwipe();
    event.target.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: event.pointerId }),
    );
  });

  return {
    redraw,
    cancelSwipe,
    show(id: number, content: () => VNode | null, error: boolean, duration: number) {
      const remove = () => forget(id);
      const notify = error ? toast.error : toast;
      notify(() => <Message content={content} updateFocus={updateFocus} />, {
        id,
        duration: focused ? Infinity : duration,
        onDismiss: remove,
        onAutoClose: remove,
      });
    },
    dismiss(id: number) {
      toast.dismiss(id);
    },
  };
}
