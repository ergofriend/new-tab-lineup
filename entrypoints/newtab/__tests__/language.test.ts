import { effect } from '@preact/signals';
import { afterEach, expect, it } from 'vitest';
import { languageNames, pageMessages, searchMessages } from '@/shared/i18n';
import { displayLanguage, folderName, messages, setLanguage } from '../ui/language';

afterEach(() => {
  setLanguage('ja');
});

it('updates translated views only when the language changes', () => {
  const labels: string[] = [];
  const dispose = effect(() => {
    labels.push(messages.value.settings.title);
  });
  try {
    setLanguage('en');
    setLanguage('en');
    setLanguage('ja');
    expect(labels).toEqual(['設定', 'Settings', '設定']);
  } finally {
    dispose();
  }
});

it('localizes only missing names and keeps language choices recognizable', () => {
  expect(languageNames).toEqual({ ja: '日本語', en: 'English' });
  for (const language of ['ja', 'en'] as const) {
    setLanguage(language);
    expect(displayLanguage.value).toBe(language);
    expect(folderName('旅行 / Travel')).toBe('旅行 / Travel');
    expect(folderName('  ')).toBe(language === 'ja' ? '名前のないフォルダー' : 'Unnamed folder');
    expect(messages.value.search.kinds).toEqual(searchMessages[language].kinds);
  }
});

it('formats zero, singular and plural counts in the selected language', () => {
  const { ja, en } = pageMessages;
  expect([0, 1, 2].map(en.bookmarks.folderCount)).toEqual(['0 folders', '1 folder', '2 folders']);
  expect([0, 1, 2].map(ja.bookmarks.itemCount)).toEqual(['0 件', '1 件', '2 件']);
  expect(en.bookmarks.itemCount(1)).toBe('1 item');
  expect(en.legacy.linkCount(2)).toBe('2 links');
  expect(en.bulk.opened(1)).toBe('Opened 1 tab');
  expect(en.bulk.opened(2)).toBe('Opened 2 tabs');
  expect(ja.bulk.opened(2)).toBe('2件のタブを開きました');
});

it('keeps titles and paths literal and preserves the selected link limit', () => {
  const title = '文書 <b> & $1';
  expect(searchMessages.en.windowTitle(1, title)).toBe('1 tab (文書 <b> & $1)');
  expect(searchMessages.ja.windowTitle(2, title)).toBe('2個のタブ (文書 <b> & $1)');
  expect(pageMessages.en.bulk.limitedDescription(title, 50, 61)).toContain(
    '1–50 of 61 directly in “文書 <b> & $1”',
  );
  expect(pageMessages.ja.bulk.limitedDescription(title, 50, 61)).toContain(
    '「文書 <b> & $1」直下のリンク全61件のうち、先頭の1〜50件',
  );
  expect(pageMessages.en.notifications.copyOne('file:///a%20b')).toBe('Copy file:///a%20b');
});
