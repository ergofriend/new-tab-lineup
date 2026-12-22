// Browser APIs can finish out of order and generally cannot be aborted.
// Check the returned predicate after awaiting a read, before applying its result.
export function createRequestGuard() {
  let version = 0;
  return {
    begin() {
      const request = ++version;
      return () => request === version;
    },
    invalidate() {
      version++;
    },
  };
}

export function debounce(callback: () => void, delay: number) {
  let timer: number | undefined;
  function cancel() {
    window.clearTimeout(timer);
    timer = undefined;
  }
  return {
    schedule() {
      cancel();
      timer = window.setTimeout(() => {
        timer = undefined;
        callback();
      }, delay);
    },
    cancel,
  };
}

// Layout writes inside a resize notification can resize an already measured ancestor.
export function onNextFrame(callback: () => void) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      callback();
    });
  };
}

// Share the first result, including an in-flight import or an unavailable resource.
export function lazy<T>(initialize: () => T) {
  let cached: { readonly value: T } | undefined;
  return () => {
    cached ??= { value: initialize() };
    return cached.value;
  };
}
