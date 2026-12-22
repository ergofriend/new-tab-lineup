import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { pageMessages, type Language } from '@/shared/i18n';

const current = signal<Language>('ja');
export const displayLanguage: ReadonlySignal<Language> = current;
export const messages = computed(() => pageMessages[current.value]);

export function setLanguage(value: Language): void {
  current.value = value;
}

export function folderName(title: string) {
  return title.trim() ? title : messages.value.bookmarks.unnamed;
}
