import { browser } from 'wxt/browser';
import type { Language } from '../i18n';

const NEW_TAB_URL_PREFIXES = ['chrome://newtab', 'edge://newtab', 'brave://newtab', 'about:newtab'];

export function getDisplayLanguage(preference: string | null): Language {
  if (preference === 'ja' || preference === 'en') return preference;
  try {
    const locale = browser.i18n.getUILanguage();
    return /^ja(?:[-_]|$)/i.test(locale) ? 'ja' : 'en';
  } catch {
    return 'en';
  }
}

function getOwnNewTabUrl(): string | null {
  try {
    return browser.runtime.getURL('/newtab.html');
  } catch {
    return null;
  }
}

export function isNewTabUrl(url: string): boolean {
  if (NEW_TAB_URL_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    return true;
  }
  const ownUrl = getOwnNewTabUrl();
  return ownUrl !== null && url.startsWith(ownUrl);
}

export function getFaviconUrl(pageUrl: string, fallbackUrl?: string): string {
  const supportsChromeFavicon =
    import.meta.env.CHROME || import.meta.env.EDGE || import.meta.env.OPERA;

  if (supportsChromeFavicon) {
    try {
      const params = new URLSearchParams({ pageUrl, size: '32' });
      return new URL(`_favicon/?${params.toString()}`, browser.runtime.getURL('/')).href;
    } catch {
      return fallbackUrl ?? '';
    }
  }
  return fallbackUrl ?? '';
}

export async function bookmarkShortcut() {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'mac'
      ? '⌘ + Shift + O'
      : 'Ctrl + Shift + O';
  } catch {
    return 'Windows/Linux: Ctrl + Shift + O · macOS: ⌘ + Shift + O';
  }
}
