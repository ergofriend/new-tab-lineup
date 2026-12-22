import { signal, type ReadonlySignal } from '@preact/signals';
import type { Language } from '@/shared/browser/runtime';

const current = signal<Language>('ja');
export const displayLanguage: ReadonlySignal<Language> = current;

export function setLanguage(value: Language): void {
  current.value = value;
}

export function t(ja: string, en: string): string {
  return current.value === 'ja' ? ja : en;
}

export function quantity(n: number, jaUnit: string, enUnit: string): string {
  return t(n + ' ' + jaUnit, n + ' ' + enUnit + (n === 1 ? '' : 's'));
}

export function folderName(title: string) {
  return title.trim() ? title : t('名前のないフォルダー', 'Unnamed folder');
}
