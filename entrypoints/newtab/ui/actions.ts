import type { UnifiedEntry } from '@/shared/entries';
import type { PageMessages } from '@/shared/i18n';

export type OpenEntry = (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void;

export type StatusMessage = (text: PageMessages) => string;

export interface Notices {
  showStatus: (message: StatusMessage, tone?: 'default' | 'error') => void;
  showFileUrls: (urls: readonly string[]) => void;
  dismissFileUrls: () => void;
}
