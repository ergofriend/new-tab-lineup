// Run after building both targets with node --test.
import test from 'node:test';
import { expect } from '@playwright/test';
import { sites, type Demo } from '../../../scripts/store-assets/demo.ts';
import type { PageLimit } from '../features/settings/page-limit.ts';
import { engines, initDemo, launch, serveBuild } from './e2e-engines.ts';

declare const window: Window & { openedPages: string[] };

function seed({ api, entries: tabs }: Demo) {
  localStorage.setItem('clean-new-tab:saved-show-all', 'true');
  window.openedPages = [];

  const folders = [11, 10, 6, 5, 4, 3, 2, 0].map((n) => ({
    id: String(n),
    title: 'Folder ' + n,
    children: tabs
      .slice(0, n)
      .map((tab, index) => ({ title: tab.title, url: tab.url, id: n + '-' + index })),
  }));
  api.bookmarks.getTree = () => [{ children: [{ id: '1', title: '', children: folders }] }];
  api.tabs.create = ({ url }) => {
    window.openedPages.push(url);
  };
  api.storage.local.set = (values) => {
    for (const [key, value] of Object.entries(values))
      localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
  };
}

for (const engine of engines) {
  void test(
    engine.name() + ' keeps all entries available in equal-height scrollable cards',
    async () => {
      const browser = await launch(engine);
      try {
        const page = await browser.newPage({
          viewport: { width: 320, height: 740 },
          reducedMotion: 'reduce',
        });
        await serveBuild(page, engine);
        await initDemo(page, seed);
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
        const choose = async (value: PageLimit) => {
          await page.locator('#open-settings').click();
          await page.locator('#saved-limit').click();
          await page.locator('#saved-limit-menu button[value="' + value + '"]').click();
          await page.locator('#close-settings').click();
        };
        const checkRows = async (rows: PageLimit) => {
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
