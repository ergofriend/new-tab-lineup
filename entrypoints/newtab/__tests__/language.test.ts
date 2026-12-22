import { afterEach, expect, it } from 'vitest';
import { getLanguage, setLanguage, t, quantity } from '../language';
afterEach(() => {
  setLanguage('ja');
});
it('updates labels and counts when switching languages', () => {
  setLanguage('en');
  expect(getLanguage()).toBe('en');
  expect(t('日本語', 'English')).toBe('English');
  expect(quantity(1, 'ページ', 'page')).toBe('1 page');
  expect(quantity(2, 'ページ', 'page')).toBe('2 pages');
  setLanguage('ja');
  expect(getLanguage()).toBe('ja');
  expect(t('日本語', 'English')).toBe('日本語');
  expect(quantity(2, 'ページ', 'page')).toBe('2 ページ');
});
