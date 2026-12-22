import { expect, it } from 'vitest';
import { createConfirmation } from '../ui/dialogs';

it('ignores a late close from a canceled dialog after the next confirmation opens', async () => {
  const dialog = createConfirmation();
  const first = dialog.ask(() => ({ description: 'First', confirmLabel: 'Open' }));
  const previous = dialog.question.value!;
  dialog.cancel();
  expect(await first).toBe(false);

  const second = dialog.ask(() => ({ description: 'Second', confirmLabel: 'Open' }));
  previous.answer(true);
  expect(dialog.question.value?.labels().description).toBe('Second');
  dialog.question.value!.answer(true);
  expect(await second).toBe(true);
  expect(dialog.question.value).toBeUndefined();
});
