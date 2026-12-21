/* oxlint-disable no-await-in-loop -- Each snapshot depends on the previous scroll position. */
import test from 'node:test';
import { expect, type Locator } from '@playwright/test';
import { engines, initDemo, launch, serveBuild } from './e2e-engines.ts';
import type {
  Demo,
  DemoBookmark,
  DemoFolder,
  DemoWindow,
} from '../../../scripts/store-assets/demo.ts';

declare const window: DemoWindow;

function seed({ api, tree, rows, frequent }: Demo) {
  const entries = [...rows, ...frequent];
  api.tabs.query = () => entries;
  api.sessions.getRecentlyClosed = () =>
    entries.map((tab) => ({ tab: { ...tab, sessionId: String(tab.id) } }));
  const [first, second] = tree[0].children[0].children.filter(
    (node): node is DemoFolder => !!node.children,
  );
  const pages = (prefix: string): DemoBookmark[] =>
    entries.map(({ id, title, url }) => ({ id: prefix + id, title, url }));
  api.storage.local.set = () => {};
  first.children = pages('root');
  first.children.splice(3, 0, { id: 'nested', title: '交通とアクセス', children: pages('child') });
  second.children = pages('fit').slice(0, 5);
  localStorage.setItem('clean-new-tab:saved-page-limit', '5');
}

// Sample from the divider and the card edge, including the gaps outside the list.
async function edges(list: Locator, top: boolean, bottom: boolean) {
  await list.page().mouse.move(0, 0);
  const card = list.page().locator('.panel, .saved-folder').filter({ has: list });
  const png = await card.screenshot({ animations: 'disabled' });
  const shades = await list.evaluate(async (el, data) => {
    const panel = el.closest('.panel, .saved-folder')!;
    const box = panel.getBoundingClientRect();
    const start =
      (panel.querySelector('.panel-header')?.getBoundingClientRect().bottom ??
        el.getBoundingClientRect().top + 1) - box.top;
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    ctx.drawImage(image, 0, 0);
    const red = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[0];
    const base = red(4, start + 30);
    const x = image.width / 2;
    const profile = (y: number) => [28, x, image.width - 28].map((px) => base - red(px, y));
    return [profile(start + 2), profile(image.height - 3)];
  }, png.toString('base64'));
  for (const [i, visible] of [top, bottom].entries()) {
    const [left, center, right] = shades[i];
    if (visible) {
      expect(center, JSON.stringify(shades)).toBeGreaterThan(6);
      expect(Math.max(left, right)).toBeLessThan(center / 2);
    } else expect(Math.max(...shades[i].map(Math.abs))).toBeLessThan(3);
  }
}

for (const engine of engines) {
  void test(
    engine.name() + ' paints scroll shadows behind rows only on sides with more content',
    async () => {
      const browser = await launch(engine, { ignoreDefaultArgs: ['--hide-scrollbars'] });
      try {
        const page = await browser.newPage({
          viewport: { width: 1366, height: 950 },
          reducedMotion: 'reduce',
        });
        await serveBuild(page, engine);
        await initDemo(page, seed);
        await page.goto('http://localhost/newtab.html');
        const folder = page.locator('#members-1');
        await expect(folder.locator('li')).toHaveCount(9);
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
          for (const list of [
            page.locator('#open-tabs-list'),
            page.locator('#closed-tabs-list'),
            folder,
          ]) {
            await list.evaluate((el) => {
              el.scrollTop = 0;
            });
            await edges(list, false, true);
            await list.evaluate((el) => {
              el.scrollTop = 80;
            });
            await edges(list, true, true);
            await list.evaluate((el) => {
              el.scrollTop = el.scrollHeight;
            });
            await edges(list, true, false);
          }
          await edges(page.locator('#members-2'), false, false);
          await edges(page.locator('#top-sites-list'), false, false);
        }
        // The tab count can change while the page is in the background.
        await page.evaluate(async () => {
          const tabs = window.browser.tabs;
          const remaining = (await tabs.query()).slice(0, 5);
          tabs.query = async () => remaining;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(5);
        await edges(page.locator('#open-tabs-list'), false, false);
        await page.setViewportSize({ width: 960, height: 900 });
        const sitesList = page.locator('#top-sites-list');
        // The normal layout grows to fit top sites. Exercise a smaller scrollport, too.
        await sitesList.evaluate((el) => (el.style.maxHeight = '78px'));
        await edges(sitesList, false, true);
        await sitesList.evaluate((el) => el.style.removeProperty('max-height'));
        await edges(sitesList, false, false);
        await page.locator('.folder-top').first().click();
        await edges(folder, false, true);
        await folder.evaluate((el) => {
          el.scrollTop = 80;
        });
        await folder.locator('.child-folder').click();
        await expect(folder.locator('li')).toHaveCount(8);
        await edges(folder, false, true);
        await page.locator('.folder-back').click();
        await edges(folder, true, true);
        await page.locator('#open-settings').click();
        await page.locator('#show-urls').check();
        await page.locator('#card-scroll').uncheck();
        await page.locator('#saved-limit').click();
        await page.locator('#saved-limit-menu button[value="10"]').click();
        await page.locator('#close-settings').click();
        await expect(folder.locator('.item-url').first()).toBeVisible();
        await edges(folder, false, false);
        await edges(page.locator('#closed-tabs-list'), false, false);
        await page.locator('#open-settings').click();
        await page.locator('#card-scroll').check();
        await page.locator('#saved-limit').click();
        await page.locator('#saved-limit-menu button[value="3"]').click();
        await page.locator('#close-settings').click();
        await edges(folder, false, true);
        await edges(page.locator('#closed-tabs-list'), false, true);
        await page.evaluate(async () => {
          const tree = await window.browser.bookmarks.getTree();
          const target = tree[0].children[0].children.find((node) => node.children);
          if (!target?.children) throw new Error('Missing folder');
          target.children.splice(3);
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(folder.locator('li')).toHaveCount(3);
        await edges(folder, false, false);
      } finally {
        await browser.close();
      }
    },
  );
}
