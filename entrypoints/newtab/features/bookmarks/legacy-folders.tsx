import { signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { createRequestGuard } from '@/shared/scheduling';
import { isHttpUrl, isNavigableUrl } from '@/shared/urls';
import type { Notices } from '../../ui/actions';
import { createConfirmation, ConfirmationDialog } from '../../ui/dialogs';
import { folderName, messages } from '../../ui/language';
import {
  deleteLegacyFolder,
  loadLegacyFolders,
  onLegacyFoldersChanged,
  type LegacyFolder,
} from './legacy-storage';

function legacyLabel(folder: LegacyFolder, index: number) {
  const { storage, linkCount } = messages.value.legacy;
  return {
    name: folderName(folder.name),
    detail: storage[folder.source] + ' #' + (index + 1) + ' · ' + linkCount(folder.tabs.length),
  };
}

export function createLegacyFolders(showStatus: Notices['showStatus']) {
  const confirmation = createConfirmation();
  const reads = createRequestGuard();
  const saved = signal<readonly LegacyFolder[]>([]);
  const restore = signal<number>();
  let phase: 'confirming' | 'deleting' | undefined;

  async function refreshLegacy() {
    const isCurrent = reads.begin();
    const { folders, failed } = await loadLegacyFolders();
    if (!isCurrent()) return;
    if (failed) showStatus((text) => text.legacy.loadError, 'error');
    saved.value = folders;
  }

  async function requestDelete(folder: LegacyFolder, index: number) {
    if (phase) return;
    phase = 'confirming';
    const confirmed = await confirmation.ask(() => {
      const { name, detail } = legacyLabel(folder, index);
      const labels = messages.value.legacy;
      const description =
        labels.description(name, detail) + (folder.incomplete ? labels.deleteIncomplete : '');
      return { description, confirmLabel: labels.confirm };
    });
    if (!confirmed) {
      phase = undefined;
      return;
    }
    phase = 'deleting';
    try {
      await deleteLegacyFolder(folder);
      showStatus((text) => text.legacy.deleted);
    } catch {
      showStatus((text) => text.legacy.deleteError, 'error');
    } finally {
      phase = undefined;
      const inList =
        document.activeElement?.closest('#legacy-list') || document.activeElement === document.body;
      await refreshLegacy();
      if (inList) restore.value = index;
    }
  }

  onLegacyFoldersChanged((source) => {
    // Extension storage also reports the deletion we refresh after above.
    if (source === 'extension' && phase === 'deleting') return;
    void refreshLegacy();
  });

  void refreshLegacy();
  return { saved, restore, requestDelete, question: confirmation.question };
}

type Legacy = ReturnType<typeof createLegacyFolders>;

function SavedFolder({
  folder,
  index,
  onDelete,
}: {
  folder: LegacyFolder;
  index: number;
  onDelete: Legacy['requestDelete'];
}) {
  const { name, detail } = legacyLabel(folder, index);
  const action = messages.value.legacy.remove;
  return (
    <details data-key={folder.source + ':' + folder.id}>
      <summary>
        <span>{name}</span>
        <small>{detail}</small>
      </summary>
      <ul>
        {folder.tabs.map((tab, i) => (
          <li key={i}>
            <span>{tab.title.trim() || tab.url}</span>
            {isHttpUrl(tab.url) && isNavigableUrl(tab.url) ? (
              <a href={tab.url}>{tab.url}</a>
            ) : (
              <span>{tab.url}</span>
            )}
          </li>
        ))}
        {(!folder.tabs.length || folder.incomplete) && (
          <li>
            {folder.incomplete ? messages.value.legacy.incomplete : messages.value.legacy.empty}
          </li>
        )}
      </ul>
      <button
        class="btn-secondary legacy-delete"
        aria-label={action + ' · ' + name + ' · ' + detail}
        aria-haspopup="dialog"
        onClick={() => void onDelete(folder, index)}
      >
        {action}
      </button>
    </details>
  );
}

export function LegacyFolders({ legacy }: { legacy: Legacy }) {
  const list = useRef<HTMLDivElement>(null);
  const folders = legacy.saved.value;
  const question = legacy.question.value;
  const restore = legacy.restore.value;
  useLayoutEffect(() => {
    if (restore === undefined) return;
    legacy.restore.value = undefined;
    if (document.activeElement !== document.body) return;
    const rows = list.current?.querySelectorAll('summary');
    const next = rows?.[Math.min(restore, rows.length - 1)];
    (
      next ??
      document.getElementById(import.meta.env.FIREFOX ? 'open-settings' : 'manage-bookmarks')
    )?.focus();
  }, [restore]);

  return (
    <>
      <details id="legacy-notice" hidden={!folders.length}>
        <summary>
          <span>{messages.value.legacy.heading}</span>
          <span id="legacy-count" class="count">
            {folders.length}
          </span>
        </summary>
        <p>{messages.value.legacy.explanation}</p>
        <div id="legacy-list" ref={list}>
          {folders.map((folder, index) => (
            <SavedFolder
              key={folder.source + ':' + folder.id}
              folder={folder}
              index={index}
              onDelete={legacy.requestDelete}
            />
          ))}
        </div>
      </details>
      {question && <ConfirmationDialog id="legacy" question={question} />}
    </>
  );
}
