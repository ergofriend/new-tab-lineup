export type Language = 'ja' | 'en';
let language: Language = 'ja';

export function getLanguage(): Language {
  return language;
}

export function setLanguage(value: Language): void {
  language = value;
}

export function t(ja: string, en: string): string {
  return language === 'ja' ? ja : en;
}

export function quantity(n: number, jaUnit: string, enUnit: string): string {
  return t(n + ' ' + jaUnit, n + ' ' + enUnit + (n === 1 ? '' : 's'));
}
