export const TOAST_AUTO_DISMISS_MS = 6000;
export const TOAST_STATUS_DISMISS_MS = 4000;
export const TOAST_COPIED_DISMISS_MS = 2000;
export const TOAST_EXIT_MS = 200;
const TOAST_MAX_VISIBLE = 3;
export const TOAST_GAP_PX = 14;
export const TOAST_SWIPE_DISMISS_PX = 45;
export const TOAST_SWIPE_VELOCITY_PX_PER_MS = 0.11;
export const TOAST_DRAG_THRESHOLD_MOUSE_PX = 6;
export const TOAST_DRAG_THRESHOLD_TOUCH_PX = 10;

export type ToastPauseReason = 'hover' | 'press' | 'focus' | 'hidden';

export interface ToastTimer {
  start(durationMs: number): void;
  pause(reason: ToastPauseReason): void;
  resume(reason: ToastPauseReason): void;
  stop(): void;
}

export function getSwipeDragThreshold(pointerType: string): number {
  return pointerType === 'touch' ? TOAST_DRAG_THRESHOLD_TOUCH_PX : TOAST_DRAG_THRESHOLD_MOUSE_PX;
}

export function computeSonnerSwipeOffset(deltaY: number): number {
  if (deltaY >= 0) return deltaY;
  return deltaY / (1.5 + Math.abs(deltaY) / 20);
}

export function shouldDismissSonnerSwipe(params: {
  deltaY: number;
  durationMs: number;
  lastDirection?: 'down' | 'up';
}): boolean {
  if (params.deltaY <= 0 || params.lastDirection === 'up') return false;
  if (params.deltaY > TOAST_SWIPE_DISMISS_PX) return true;
  const velocity = params.deltaY / Math.max(params.durationMs, 1);
  return velocity > TOAST_SWIPE_VELOCITY_PX_PER_MS;
}

export function upsertToastStack<T extends { key: string }>(
  stack: readonly T[],
  next: T,
): { items: T[]; evicted: T[] } {
  const combined = [next, ...stack.filter((item) => item.key !== next.key)];
  return {
    items: combined.slice(0, TOAST_MAX_VISIBLE),
    evicted: combined.slice(TOAST_MAX_VISIBLE),
  };
}

export function clearInteractionPauses(pauseReasons: Set<ToastPauseReason>): void {
  pauseReasons.delete('hover');
  pauseReasons.delete('press');
  pauseReasons.delete('focus');
}

export function createToastTimer(
  onDismiss: () => void,
  initialPauseReasons?: Iterable<ToastPauseReason>,
): ToastTimer {
  const pauseReasons = new Set(initialPauseReasons);

  let active = false;
  let remainingMs = 0;
  let startedAt: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  function clearScheduled(): void {
    if (timerId !== undefined) {
      clearTimeout(timerId);
      timerId = undefined;
    }
  }

  function dismiss(): void {
    timerId = undefined;
    active = false;
    startedAt = null;
    remainingMs = 0;
    clearInteractionPauses(pauseReasons);
    onDismiss();
  }

  function schedule(): void {
    if (remainingMs <= 0) {
      dismiss();
      return;
    }
    startedAt = Date.now();
    timerId = setTimeout(dismiss, remainingMs);
  }

  return {
    start(durationMs: number): void {
      clearScheduled();
      active = true;
      remainingMs = Math.max(0, durationMs);
      startedAt = null;
      if (pauseReasons.size === 0) {
        schedule();
      }
    },

    pause(reason: ToastPauseReason): void {
      if (pauseReasons.has(reason)) return;
      pauseReasons.add(reason);
      if (active && startedAt !== null) {
        const elapsed = Math.max(0, Date.now() - startedAt);
        remainingMs = Math.max(0, remainingMs - elapsed);
        startedAt = null;
        clearScheduled();
      }
    },

    resume(reason: ToastPauseReason): void {
      if (!pauseReasons.delete(reason)) return;
      if (active && pauseReasons.size === 0 && startedAt === null) {
        schedule();
      }
    },

    stop(): void {
      clearScheduled();
      active = false;
      remainingMs = 0;
      startedAt = null;
      clearInteractionPauses(pauseReasons);
    },
  };
}
