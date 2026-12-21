// Escape and backdrop dismissal keep the preceding returnValue. Only the current
// form submission may authorize a batch of tabs or a permanent deletion.
export function confirmDialog(dialog: HTMLDialogElement, action: 'open' | 'delete') {
  dialog.returnValue = 'cancel';
  const answer = new Promise<boolean>((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === action), { once: true });
  });
  dialog.showModal();
  return answer;
}

// Older browsers ignore closedby="any". A drag that starts inside must not close the dialog.
export function enableBackdropDismiss() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pointerDownOnBackdrop = false;
    function onBackdrop(event: MouseEvent) {
      if (event.target !== dialog) return false;
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    }
    dialog.addEventListener('pointerdown', (event) => {
      pointerDownOnBackdrop = onBackdrop(event);
    });
    dialog.addEventListener('click', (event) => {
      if (pointerDownOnBackdrop && onBackdrop(event)) {
        dialog.close('cancel');
      }
      pointerDownOnBackdrop = false;
    });
  }
}
