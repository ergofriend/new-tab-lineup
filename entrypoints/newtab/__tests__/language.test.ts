import { effect } from '@preact/signals';
import { afterEach, expect, it } from 'vitest';
import { displayLanguage, setLanguage, t, quantity } from '../ui/language';

afterEach(() => {
  setLanguage('ja');
});

it('updates translated views only when the language changes', () => {
  const labels: string[] = [];
  const dispose = effect(() => {
    labels.push(t('設定', 'Settings'));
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

it('updates labels and counts when switching languages', () => {
  setLanguage('en');
  expect(displayLanguage.value).toBe('en');
  expect(t('日本語', 'English')).toBe('English');
  expect(quantity(1, 'ページ', 'page')).toBe('1 page');
  expect(quantity(2, 'ページ', 'page')).toBe('2 pages');
  setLanguage('ja');
  expect(displayLanguage.value).toBe('ja');
  expect(t('日本語', 'English')).toBe('日本語');
  expect(quantity(2, 'ページ', 'page')).toBe('2 ページ');
});
