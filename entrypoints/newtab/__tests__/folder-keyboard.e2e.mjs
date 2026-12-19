// Run after building both targets: node --test entrypoints/newtab/__tests__/folder-keyboard.e2e.mjs
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

const boxes = (elements) => elements.map((el) => el.getBoundingClientRect().toJSON());

for (const [engine, build] of [
  [chromium, 'chrome-mv3'],
  [firefox, 'firefox-mv2'],
]) {
  test(engine.name() + ' folder actions remain visible on touch screens', async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ hasTouch: true, viewport: { width: 360, height: 800 } });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
          return route.abort();
        return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
      });
      await page.addInitScript(prepareDemo, { language: 'ja', sites });
      await page.goto('http://localhost/newtab.html');
      await expect(page.locator('#toggle-1')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#members-1')).toBeVisible();
      await expect(page.locator('#open-all-1 span')).toBeVisible();
      await expect(page.locator('#members-1 .page-actions').last()).toHaveCSS('opacity', '1');
      const edit = page.locator('#edit-page-1-0');
      const box = await edit.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await edit.tap();
      await expect(page.locator('#page-dialog')).toBeVisible();
      await page.locator('#cancel-page').tap();
      await page.locator('#delete-page-1-0').tap();
      await expect(page.locator('#confirm-dialog')).toBeVisible();
    } finally {
      await browser.close();
    }
  });

  test(engine.name() + ' folder keyboard navigation and wrapping', async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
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
      await expect(page.locator('.more-pages')).toHaveCount(0);

      // Check real layout, including after the dashboard is hidden and restored.
      const panels = page.locator('#dashboard-grid > .panel');
      const folders = page.locator('#saved-list > .saved-folder');
      await expect(folders).toHaveCount(4);
      await expect(panels).toHaveCount(3);
      await expect(panels.first()).toHaveCSS('border-top-style', 'solid');
      await expect(page.locator('#dashboard-grid > .panel-tallest')).toHaveCount(1);
      await expect(page.locator('#toggle-1')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#toggle-2')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#members-1')).toBeVisible();
      await expect(page.locator('#members-2')).toBeVisible();
      await expect
        .poll(async () => {
          const cards = await folders.evaluateAll(boxes);
          return cards[3].top < cards[1].bottom && cards[3].top >= cards[0].bottom;
        })
        .toBe(true);
      await page.locator('#search-input').fill('news');
      await expect(folders.first()).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(page.locator('#members-1')).toBeVisible();
      await expect(page.locator('#members-2')).toBeVisible();
      async function checkLayout(width) {
        await page.setViewportSize({ width, height: 800 });
        const panelBoxes = await panels.evaluateAll(boxes);
        const folderBoxes = await folders.evaluateAll(boxes);
        expect(new Set(panelBoxes.map((box) => box.x)).size).toBe(
          width >= 1040 ? 3 : width >= 701 ? 2 : 1,
        );
        expect(new Set(folderBoxes.map((box) => box.x)).size).toBe(width >= 1040 ? 3 : 1);
        const library = await page.locator('#saved-section').boundingBox();
        expect(library.y).toBeGreaterThan(Math.max(...panelBoxes.map((box) => box.bottom)));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
      }
      await checkLayout(1040);
      await checkLayout(1039);
      await checkLayout(820);
      await checkLayout(701);
      await checkLayout(700);
      await checkLayout(360);
      await checkLayout(1280);
      await page.locator('#toggle-1').press('Enter');
      await page.locator('#toggle-2').press('Enter');

      // Verify English folder title stays single-line (no Firefox mid-word "Readin / g list" break).
      const readingBtn = page.getByRole('button', { name: 'Reading list', exact: true });
      const readingBox = await readingBtn.boundingBox();
      expect(readingBox).not.toBeNull();
      expect(readingBox.height).toBeLessThanOrEqual(46);

      // Folder starts expanded; collapse and reopen via keyboard, then edit first page.
      const toggle = page.getByRole('button', { name: 'Keyboard test', exact: true });
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const originalToggle = await toggle.elementHandle();
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.press('Enter');
      await expect(toggle).toBeFocused();
      expect(await originalToggle.evaluate((el) => el.isConnected)).toBe(true);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const links = page.locator('#members-keyboard').getByRole('link');
      const controls = page.locator('#members-keyboard .page-actions').first();
      await page.mouse.move(1, 1);
      await expect(controls).toHaveCSS('opacity', '0');
      await links.first().scrollIntoViewIfNeeded();
      const idleBox = await links.first().boundingBox();
      await links.first().hover();
      await expect(controls).toHaveCSS('opacity', '1');
      expect(await links.first().boundingBox()).toEqual(idleBox);
      await page.mouse.move(1, 1);
      await links.first().focus();
      await expect(controls).toHaveCSS('opacity', '1');
      await page.keyboard.press('Tab');
      const edit = page.getByRole('button', { name: 'Edit “First”', exact: true });
      await expect(edit).toBeFocused();
      await edit.press('Enter');
      await page.locator('#page-title').fill('Edited');
      await page.locator('#add-page').press('Enter');
      const edited = page.getByRole('button', { name: 'Edit “Edited”', exact: true });
      await expect(edited).toBeFocused();

      // Open folder menu via keyboard, arrow-navigate to Rename, submit, and verify focus returns.
      const actionsTrigger = page.locator('#actions-keyboard');
      await actionsTrigger.focus();
      await page.keyboard.press('ArrowDown');
      await expect(
        page.locator('#actions-keyboard + .folder-menu [role="menuitem"]').first(),
      ).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(page.locator('#category-dialog')).toBeVisible();
      await page.locator('#category-name').fill('Keyboard renamed');
      await page.locator('#save-category').press('Enter');
      await expect(page.locator('#actions-keyboard')).toBeFocused();

      // Cancel delete confirmation with Escape and confirm focus returns to Remove button.
      const firstRemove = page.getByRole('button', { name: 'Remove “Edited” from folder' });
      await firstRemove.focus();
      await firstRemove.press('Enter');
      await expect(page.locator('#confirm-dialog')).toBeVisible();
      await expect(page.locator('#cancel-confirm')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('#confirm-dialog')).toBeHidden();
      await expect(firstRemove).toBeFocused();

      // Confirm deletion of both pages via custom confirmation dialog.
      async function deleteWithKeyboard(title) {
        const remove = page.getByRole('button', { name: 'Remove “' + title + '” from folder' });
        await remove.focus();
        await remove.press('Enter');
        await expect(page.locator('#confirm-dialog')).toBeVisible();
        await expect(page.locator('#cancel-confirm')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#accept-confirm')).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await deleteWithKeyboard('Edited');
      await expect(links.first()).toBeFocused();
      await deleteWithKeyboard('Second');
      const renamedToggle = page.getByRole('button', { name: 'Keyboard renamed', exact: true });
      await expect(renamedToggle).toBeFocused();
      await expect(page.locator('#open-all-keyboard')).toBeDisabled();
      await page.locator('#open-all-1').press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator('#open-all-1 span')).toBeVisible();

      await page.setViewportSize({ width: 320, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('#open-settings').press('Enter');
      const panel = page.locator('#settings-dialog');
      await expect(panel).toBeVisible();
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      await page.keyboard.press('Escape');
      await expect(page.locator('#open-settings')).toBeFocused();
      await expect(renamedToggle.locator('.folder-chevron')).toHaveCSS('transition-duration', '0s');
    } finally {
      await browser.close();
    }
  });
}
