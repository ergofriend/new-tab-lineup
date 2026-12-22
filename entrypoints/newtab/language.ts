import { signal } from '@preact/signals';

export type Language = 'ja' | 'en';
const language = signal<Language>('ja');

export function getLanguage(): Language {
  return language.value;
}

export function setLanguage(value: Language): void {
  language.value = value;
}

export function t(ja: string, en: string): string {
  return language.value === 'ja' ? ja : en;
}

export function quantity(n: number, jaUnit: string, enUnit: string): string {
  return t(n + ' ' + jaUnit, n + ' ' + enUnit + (n === 1 ? '' : 's'));
}
