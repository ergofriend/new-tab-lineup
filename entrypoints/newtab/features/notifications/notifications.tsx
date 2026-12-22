import { signal } from '@preact/signals';
import type { DOMAttributes, RefObject, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { toast, Toaster } from 'sonner';
import { messages } from '../../ui/language';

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

export function createNotifications(
  root: RefObject<HTMLDivElement | null>,
  forget: (id: number) => void,
  refresh: () => void,
) {
  // Sonner pauses on hover and pointer presses, but a keyboard user may need longer.
  const focused = signal(false);
  function updateFocus() {
    // A blur can fire during unmount. Let Preact finish removing the old item first.
    queueMicrotask(() => {
      const next = !!root.current?.querySelector(':focus-visible, button:focus, textarea:focus');
      if (focused.peek() === next) return;
      focused.value = next;
      refresh();
    });
  }

  const events: DOMAttributes<HTMLDivElement> = {
    onFocusIn: updateFocus,
    onFocusOut: updateFocus,
    onPointerCancel: cancelPointer,
  };

  function View() {
    return (
      <Toaster
        expand={focused.value}
        hotkey={[]}
        swipeDirections={['bottom']}
        gap={14}
        closeButton
        customAriaLabel={messages.value.notifications.title}
        toastOptions={{
          closeButtonAriaLabel: messages.value.notifications.close,
          classNames: { toast: 'toast', closeButton: 'toast-close-btn' },
        }}
      />
    );
  }

  function cancelSwipe() {
    const item = root.current?.querySelector<HTMLElement>(
      '[data-swiping="true"][data-removed="false"]',
    );
    if (!item) return false;
    // End Sonner's drag without releasing its pause until the real pointerup.
    item.style.removeProperty('--swipe-amount-y');
    item.dispatchEvent(new Event('dragend', { bubbles: true }));
    return true;
  }

  function cancelPointer(event: PointerEvent) {
    // Sonner resumes timers on pointerup, which a cancelled pointer never sends.
    if (!(event.target instanceof Element)) return;
    cancelSwipe();
    event.target.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: event.pointerId }),
    );
  }

  return {
    View,
    events,
    cancelSwipe,
    show(id: number, content: () => VNode | null, error: boolean, duration: number) {
      const remove = () => forget(id);
      const notify = error ? toast.error : toast;
      notify(() => <Message content={content} updateFocus={updateFocus} />, {
        id,
        duration: focused.peek() ? Infinity : duration,
        onDismiss: remove,
        onAutoClose: remove,
      });
    },
    dismiss(id: number) {
      toast.dismiss(id);
    },
  };
}
