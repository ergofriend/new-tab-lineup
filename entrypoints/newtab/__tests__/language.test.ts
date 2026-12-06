import { afterEach, expect, it } from 'vitest';
import { setLanguage, t, quantity } from '../language';
afterEach(() => {
  setLanguage('ja');
});
it('uses Japanese for a missing or unsupported preference', () => {
  for (const value of [null, 'invalid']) {
    expect(setLanguage(value)).toBe('ja');
    expect(t('日本語', 'English')).toBe('日本語');
  }
});
it('updates labels and counts when switching languages', () => {
  setLanguage('en');
  expect(quantity(1, 'ページ', 'page')).toBe('1 page');
  expect(quantity(2, 'ページ', 'page')).toBe('2 pages');
  setLanguage('ja');
  expect(quantity(2, 'ページ', 'page')).toBe('2 ページ');
});
