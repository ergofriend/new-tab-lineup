// Run after building both targets with node --test.
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function seed() {
  localStorage.setItem('clean-new-tab:saved-show-all', 'true');
  const api = globalThis.browser;
  const tabs = api.history.search({ text: '' });
  window.openedPages = [];
  api.tabs.create = ({ url }) => window.openedPages.push(url);
  const data = Object.fromEntries(
    [0, 2, 3, 4, 5, 6, 10, 11].map((n) => [
      'saved-category:' + n,
      { name: 'Folder ' + n, id: String(n), created: n, tabs: tabs.slice(0, n) },
    ]),
  );
  api.storage.local.get = () => data;
  api.storage.local.set = (values) => {
    for (const [key, value] of Object.entries(values))
      localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
  };
}

for (const engine of [chromium, firefox]) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(engine.name() + ' limits pages independently without hiding folders', async () => {
    const browser = await engine.launch(
      engine === chromium ? { channel: process.env.CHROME_CHANNEL } : {},
    );
    try {
      const page = await browser.newPage({
        viewport: { width: 320, height: 740 },
        reducedMotion: 'reduce',
      });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
          return route.abort();
        return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
      });
      await page.addInitScript({
        content:
          '(' +
          prepareDemo.toString() +
          ')(' +
          JSON.stringify({ sites, language: 'ja' }) +
          ');(' +
          seed.toString() +
          ')();',
      });
      await page.goto('http://localhost/newtab.html');
      const counts = () =>
        page
          .locator('.saved-folder')
          .evaluateAll((cards) =>
            cards.map((card) => card.querySelectorAll('.saved-page-link').length),
          );
      const more = page.locator('#more-pages-6');
      await expect.poll(counts).toEqual([5, 5, 5, 5, 4, 3, 2, 0]);
      await expect(page.locator('.more-pages')).toHaveCount(3);
      await expect(page.locator('#toggle-6 .count')).toHaveText('6ページ');
      await expect(more).toHaveText('残り1件を表示');
      await page.locator('[data-folder-id="6"] .open-all-btn').click();
      expect(await page.evaluate(() => window.openedPages)).toEqual(
        sites.slice(0, 6).map((site) => site[2]),
      );
      await more.press('Enter');
      await expect(page.locator('#link-page-6-5')).toBeFocused();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect.poll(counts).toEqual([5, 5, 6, 5, 4, 3, 2, 0]);
      await page.locator('#toggle-6').press('Space');
      await expect(more).toBeHidden();
      await page.locator('#toggle-6').press('Space');
      await more.press('Space');
      await expect(more).toBeFocused();
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      const choose = async (value) => {
        await page.locator('#open-settings').click();
        await page.locator('#saved-limit').click();
        await page.locator('#saved-limit-menu button[value="' + value + '"]').click();
        await page.locator('#close-settings').click();
      };
      await more.click();
      await choose(0);
      const closed = page.locator('.category-title[aria-expanded="false"]');
      await expect(closed).toHaveCount(8);
      await expect(page.locator('.more-pages, .saved-page-link')).toHaveCount(0);
      await page.locator('#toggle-11').press('Enter');
      await expect(page.locator('#toggle-11')).toBeFocused();
      await expect.poll(counts).toEqual([11, 0, 0, 0, 0, 0, 0, 0]);
      await page.locator('#toggle-6').click();
      await expect.poll(counts).toEqual([11, 0, 6, 0, 0, 0, 0, 0]);
      await page.locator('#toggle-11').press('Space');
      await expect.poll(counts).toEqual([0, 0, 6, 0, 0, 0, 0, 0]);
      await page.reload();
      await expect(closed).toHaveCount(8);
      await expect(page.locator('#saved-limit')).toHaveAttribute('value', '0');
      await page.locator('#toggle-0').click();
      await expect(page.locator('.saved-members-empty')).toBeVisible();
      await choose(3);
      await expect.poll(counts).toEqual([3, 3, 3, 3, 3, 3, 2, 0]);
      await expect(page.locator('.more-pages')).toHaveCount(5);
      await page.reload();
      await expect.poll(counts).toEqual([3, 3, 3, 3, 3, 3, 2, 0]);
      await choose(10);
      await expect.poll(counts).toEqual([10, 10, 6, 5, 4, 3, 2, 0]);
      await expect(page.locator('.more-pages')).toHaveCount(1);
      await choose('all');
      await page.reload();
      await expect.poll(counts).toEqual([11, 10, 6, 5, 4, 3, 2, 0]);
      await expect(page.locator('.more-pages')).toHaveCount(0);
      await page.locator('#toggle-6').click();
      await expect(closed).toHaveCount(1);
      await choose(0);
      await expect(closed).toHaveCount(8);
      await choose(5);
      await expect.poll(counts).toEqual([5, 5, 5, 5, 4, 3, 2, 0]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    } finally {
      await browser.close();
    }
  });
}
