import { signal } from '@preact/signals';
import type { TargetedMouseEvent, TargetedPointerEvent } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { messages } from './language';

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

interface ConfirmationLabels {
  description: string;
  confirmLabel: string;
}

interface Question {
  labels: () => ConfirmationLabels;
  answer: (accepted: boolean) => void;
}

export function createConfirmation() {
  const question = signal<Question>();
  return {
    question,
    ask(labels: () => ConfirmationLabels) {
      if (question.peek()) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const current: Question = {
          labels,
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
  disabled = false,
}: {
  id: 'bulk' | 'legacy';
  question: Question;
  disabled?: boolean;
}) {
  const dialog = useModal();
  // The user can switch languages in another tab while this dialog is open.
  const { description, confirmLabel } = question.labels();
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
          {id === 'bulk' ? messages.value.bulk.title : messages.value.legacy.title}
        </h2>
        <p id={id + '-description'}>{description}</p>
        <div class="folder-actions">
          <button class="btn-secondary" id={'cancel-' + id} value="cancel" autofocus>
            {messages.value.cancel}
          </button>
          <button class="btn-secondary" id={'confirm-' + id} value={action} disabled={disabled}>
            {confirmLabel}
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
        <h2 id="path-title">{messages.value.bookmarks.path}</h2>
        <p id="path-content" dir="auto">
          {path}
        </p>
        <div class="folder-actions">
          <button class="btn-secondary">{messages.value.close}</button>
        </div>
      </form>
    </dialog>
  );
}
