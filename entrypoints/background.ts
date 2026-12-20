import { browser } from 'wxt/browser';
import { setLanguage } from './newtab/language';
import { getDisplayLanguage } from './newtab/services/browser-data';
import {
  formatOmniboxSuggestion,
  getOmniboxDefaultSuggestion,
  OMNIBOX_MAX_RESULTS,
  openOmniboxTarget,
  searchOmniboxEntries,
} from './newtab/services/omnibox';
import type { UnifiedEntry } from './newtab/types';

export default defineBackground(() => {
  if (!browser.omnibox) return;

  let latestSeq = 0;
  let lastSuggestions: UnifiedEntry[] = [];

  const language = getDisplayLanguage(null);
  setLanguage(language);
  void browser.omnibox.setDefaultSuggestion(getOmniboxDefaultSuggestion({ language }));

  browser.omnibox.onInputChanged.addListener((text, suggest) => {
    const seq = ++latestSeq;
    void (async () => {
      try {
        const entries = await searchOmniboxEntries(text, OMNIBOX_MAX_RESULTS);
        if (seq !== latestSeq) return;
        lastSuggestions = entries;
        suggest(entries.map((entry) => formatOmniboxSuggestion(entry, { language })));
      } catch {
        if (seq !== latestSeq) return;
        lastSuggestions = [];
        suggest([]);
      }
    })();
  });

  browser.omnibox.onInputEntered.addListener((text, disposition) => {
    const snapshot = lastSuggestions;
    lastSuggestions = [];
    void openOmniboxTarget(text, disposition, snapshot).catch(() => {
      // Ignore navigation failures for unavailable tabs or restricted URLs.
    });
  });

  browser.omnibox.onInputCancelled?.addListener(() => {
    ++latestSeq;
    lastSuggestions = [];
  });
});
