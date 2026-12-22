export const storagePrefix = 'clean-new-tab:';

export function readSetting(key: string, current: string | null = null) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return current;
  }
}

export function watchSetting(key: string, restore: () => void) {
  // Apply the same decoding on startup and when another tab changes the value.
  restore();
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore();
  });
}
