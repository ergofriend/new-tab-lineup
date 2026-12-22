import type { UnifiedEntry } from '@/shared/entries';

export type OpenEntry = (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void;

export interface Notices {
  showStatus: (ja: string, en: string, tone?: 'default' | 'error') => void;
  showFileUrls: (urls: readonly string[]) => void;
  dismissFileUrls: () => void;
}
