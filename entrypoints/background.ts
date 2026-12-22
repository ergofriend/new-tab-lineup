import { browser, type Browser } from 'wxt/browser';
import { setLanguage } from './newtab/language';
import { createRequestGuard } from './newtab/scheduling';
import { getDisplayLanguage } from './newtab/services/browser-data';
import {
  formatOmniboxSuggestion,
  getOmniboxDefaultSuggestion,
  openOmniboxTarget,
  searchOmniboxEntries,
} from './newtab/services/omnibox';
import type { UnifiedEntry } from './newtab/types';

export default defineBackground(() => {
  if (!browser.omnibox) return;

  const searches = createRequestGuard();
  let lastSuggestions: readonly UnifiedEntry[] = [];

  const language = getDisplayLanguage(null);
  setLanguage(language);
  void browser.omnibox.setDefaultSuggestion(getOmniboxDefaultSuggestion({ language }));

  async function updateSuggestions(
    text: string,
    suggest: (results: Browser.omnibox.SuggestResult[]) => void,
  ) {
    const isCurrent = searches.begin();
    const entries = await searchOmniboxEntries(text).catch(() => []);
    if (!isCurrent()) return;
    lastSuggestions = entries;
    try {
      suggest(entries.map((entry) => formatOmniboxSuggestion(entry, { language })));
    } catch {
      // The browser may have closed the session. Do not retry the expired callback.
      if (isCurrent()) resetSuggestions();
    }
  }

  function resetSuggestions() {
    searches.invalidate();
    lastSuggestions = [];
  }

  browser.omnibox.onInputChanged.addListener(
    (text, suggest) => void updateSuggestions(text, suggest),
  );
  browser.omnibox.onInputEntered.addListener((text, disposition) => {
    const snapshot = lastSuggestions;
    resetSuggestions();
    void openOmniboxTarget(text, disposition, snapshot).catch(() => {
      // Ignore navigation failures for unavailable tabs or restricted URLs.
    });
  });

  browser.omnibox.onInputCancelled?.addListener(resetSuggestions);
});
