export const storagePrefix = 'clean-new-tab:';

export function readSetting(key: string, current: string | null = null) {
  try {
    return localStorage.getItem(key);
  } catch {
    return current;
  }
}

export function watchSetting(key: string, restore: () => void) {
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore();
  });
}
