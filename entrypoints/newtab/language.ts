export type Language = 'ja' | 'en';
let language: Language = 'ja';

export function setLanguage(value: string | null): Language {
  language = value === 'en' ? 'en' : 'ja';
  return language;
}

export function t(ja: string, en: string): string {
  return language === 'ja' ? ja : en;
}

export function quantity(n: number, jaUnit: string, enUnit: string): string {
  return t(n + ' ' + jaUnit, n + ' ' + enUnit + (n === 1 ? '' : 's'));
}
