// Run after building both targets with node --test.
import test from 'node:test';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { engines } from './e2e-engines.mjs';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function seed() {
  localStorage.setItem('clean-new-tab:saved-show-all', 'true');
  const api = globalThis.browser;
  const tabs = api.history.search({ text: '' });
  window.openedPages = [];

  const folders = [11, 10, 6, 5, 4, 3, 2, 0].map((n) => ({
    id: String(n),
    title: 'Folder ' + n,
    children: tabs
      .slice(0, n)
      .map((tab, index) => ({ title: tab.title, url: tab.url, id: n + '-' + index })),
  }));
  api.bookmarks.getTree = () => [{ children: [{ id: '1', children: folders }] }];
  api.tabs.create = ({ url }) => window.openedPages.push(url);
  api.storage.local.set = (values) => {
    for (const [key, value] of Object.entries(values))
      localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
  };
}

for (const engine of engines) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(
    engine.name() + ' keeps all entries available in equal-height scrollable cards',
    async () => {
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
        const all = [11, 10, 6, 5, 4, 3, 2, 0];
        await expect.poll(counts).toEqual(all);
        await expect(
          page.locator(
            '.more-pages,.category-title .folder-chevron,.category-title[aria-expanded]',
          ),
        ).toHaveCount(0);
        await expect(page.locator('#heading-6 .count')).toHaveText('6 件');
        await expect(page.locator('.saved-members-empty')).toBeVisible();
        await page.locator('[data-folder-id="6"] .open-all-btn').click();
        await expect
          .poll(() => page.evaluate(() => window.openedPages))
          .toEqual(sites.slice(0, 6).map((site) => site[2]));
        const choose = async (value) => {
          await page.locator('#open-settings').click();
          await page.locator('#saved-limit').click();
          await page.locator('#saved-limit-menu button[value="' + value + '"]').click();
          await page.locator('#close-settings').click();
        };
        const checkRows = async (rows) => {
          await expect.poll(counts).toEqual(all);
          await expect
            .poll(() =>
              page
                .locator('.saved-members')
                .evaluateAll((lists) => lists.map((el) => el.clientHeight)),
            )
            .toEqual(all.map(() => rows * 40 + 3));
          await expect(page.locator('#saved-limit')).toHaveAttribute('value', String(rows));
        };
        await checkRows(5);
        await choose(3);
        await checkRows(3);
        await page.reload();
        await checkRows(3);
        await choose(10);
        await checkRows(10);
        await choose(5);
        await checkRows(5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          320,
        );
      } finally {
        await browser.close();
      }
    },
  );
}
