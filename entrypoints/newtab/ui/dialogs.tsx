import { signal } from '@preact/signals';
import type { TargetedMouseEvent, TargetedPointerEvent } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from './language';

function onBackdrop(event: MouseEvent, dialog: HTMLDialogElement) {
  if (event.target !== dialog) return false;
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

// Older browsers ignore closedby="any". A drag that starts inside must not close the dialog.
export function useBackdropDismiss() {
  const startedOutside = useRef(false);
  if ('closedBy' in HTMLDialogElement.prototype) return {};
  return {
    onPointerDown(event: TargetedPointerEvent<HTMLDialogElement>) {
      startedOutside.current = onBackdrop(event, event.currentTarget);
    },
    onClick(event: TargetedMouseEvent<HTMLDialogElement>) {
      const dialog = event.currentTarget;
      if (startedOutside.current && onBackdrop(event, dialog)) dialog.close('cancel');
      startedOutside.current = false;
    },
  };
}

function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  const backdrop = useBackdropDismiss();
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    // Escape and backdrop dismissal must never accept a previous confirmation.
    dialog.returnValue = 'cancel';
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close('cancel');
    };
  }, []);
  return { ref, ...backdrop };
}

interface Question {
  description: string;
  confirmLabel: string;
  answer: (accepted: boolean) => void;
}

export function createConfirmation() {
  const question = signal<Question>();
  return {
    question,
    ask(description: string, confirmLabel: string) {
      if (question.peek()) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const current: Question = {
          description,
          confirmLabel,
          answer(accepted) {
            // A canceled dialog can emit its native close event after the next ask.
            if (question.peek() !== current) return;
            question.value = undefined;
            resolve(accepted);
          },
        };
        question.value = current;
      });
    },
    cancel() {
      question.peek()?.answer(false);
    },
  };
}

export function ConfirmationDialog({
  id,
  question,
}: {
  id: 'bulk' | 'legacy';
  question: Question;
}) {
  const dialog = useModal();
  const action = id === 'bulk' ? 'open' : 'delete';
  return (
    <dialog
      {...dialog}
      id={id + '-dialog'}
      closedby="any"
      aria-labelledby={id + '-title'}
      aria-describedby={id + '-description'}
      onClose={({ currentTarget }) => question.answer(currentTarget.returnValue === action)}
    >
      <form method="dialog">
        <h2 id={id + '-title'}>
          {id === 'bulk'
            ? t('リンクを新しいタブで開きますか？', 'Open links in new tabs?')
            : t('旧フォルダーを削除しますか？', 'Delete this saved folder?')}
        </h2>
        <p id={id + '-description'}>{question.description}</p>
        <div class="folder-actions">
          <button class="btn-secondary" id={'cancel-' + id} value="cancel" autofocus>
            {t('キャンセル', 'Cancel')}
          </button>
          <button class="btn-secondary" id={'confirm-' + id} value={action}>
            {question.confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function PathDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const dialog = useModal();
  return (
    <dialog
      {...dialog}
      closedby="any"
      id="path-dialog"
      aria-labelledby="path-title"
      aria-describedby="path-content"
      onClose={onClose}
    >
      <form method="dialog">
        <h2 id="path-title">{t('フォルダーの場所', 'Folder path')}</h2>
        <p id="path-content" dir="auto">
          {path}
        </p>
        <div class="folder-actions">
          <button class="btn-secondary">{t('閉じる', 'Close')}</button>
        </div>
      </form>
    </dialog>
  );
}
