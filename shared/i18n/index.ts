import * as en from './en';
import * as ja from './ja';

export const pageMessages = { ja: ja.page, en: en.page };
export type Language = keyof typeof pageMessages;
export type PageMessages = typeof ja.page;

// Separate exports keep new tab messages out of the background worker.
export const searchMessages = { ja: ja.search, en: en.search } satisfies Record<
  Language,
  typeof ja.search
>;
export const languageNames: Record<Language, string> = { ja: '日本語', en: 'English' };
