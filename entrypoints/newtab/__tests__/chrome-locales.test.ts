import { expect, it } from 'vitest';
import en from '../../../chrome/_locales/en/messages.json';
import ja from '../../../chrome/_locales/ja/messages.json';
import listing from '../../../docs/store-listing.md?raw';

it.each([en, ja])('matches the store listing and fits Chrome’s description limit', (messages) => {
  const description = messages.extensionDescription.message;
  expect(messages.extensionName.message).toBe('New Tab Lineup');
  expect(description.length).toBeGreaterThan(0);
  expect(description.length).toBeLessThanOrEqual(132);
  expect(listing).toContain(description);
});
