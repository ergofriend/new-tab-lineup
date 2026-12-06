// Run after building both targets: node --test entrypoints/newtab/__tests__/folder-keyboard.e2e.mjs
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

for (const [engine, build] of [
  [chromium, 'chrome-mv3'],
  [firefox, 'firefox-mv2'],
]) {
  test(engine.name() + ' folder keyboard navigation', async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
          return route.abort();
        return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
      });
      await page.addInitScript(prepareDemo, { language: 'en', sites });
      await page.addInitScript(() => {
        localStorage.setItem(
          'clean-new-tab:saved-category:keyboard',
          JSON.stringify({
            id: 'keyboard',
            name: 'Keyboard test',
            created: 200,
            tabs: ['First', 'Second'].map((title) => ({
              title,
              url: 'https://example.org/' + title,
            })),
          }),
        );
      });
      await page.goto('http://localhost/newtab.html');
      const toggle = page.getByRole('button', { name: 'Keyboard test', exact: true });
      await toggle.press('Enter');
      const links = page.locator('#members-keyboard').getByRole('link');
      await links.first().focus();
      await page.keyboard.press('Tab');
      const edit = page.getByRole('button', { name: 'Edit “First”', exact: true });
      await expect(edit).toBeFocused();
      await edit.press('Enter');
      await page.locator('#page-title').fill('Edited');
      await page.locator('#add-page').press('Enter');
      const edited = page.getByRole('button', { name: 'Edit “Edited”', exact: true });
      await expect(edited).toBeFocused();
      async function deleteWithKeyboard(title) {
        const remove = page.getByRole('button', { name: 'Remove “' + title + '” from folder' });
        await page.keyboard.press('Tab');
        await expect(remove).toBeFocused();
        page.once('dialog', (dialog) => dialog.accept());
        await remove.press('Enter');
      }
      await deleteWithKeyboard('Edited');
      await expect(links.first()).toBeFocused();
      await page.keyboard.press('Tab');
      await deleteWithKeyboard('Second');
      await expect(toggle).toBeFocused();
    } finally {
      await browser.close();
    }
  });
}
