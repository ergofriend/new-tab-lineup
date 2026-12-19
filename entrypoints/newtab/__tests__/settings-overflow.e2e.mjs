// Run with node --test after building both targets.
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function shortDashboard() {
  const data = globalThis.browser.storage.local.get();
  data['saved-category:1'].name = 'あ';
  data['saved-category:2'].name = '旅の計画と現地で読みたい資料の一覧・旅行中の参考リンク集';
  data['saved-category:3'].name = 'Research notes and references for the upcoming project review';
  globalThis.browser.storage.local.get = () => data;
}

function overflow() {
  const root = document.documentElement;
  const lists = [...document.querySelectorAll('.item-list, dialog[open]')];
  return {
    x: Math.max(0, root.scrollWidth - root.clientWidth),
    y: root.scrollHeight - root.clientHeight,
    inner: lists
      .filter((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
      .map((el) => el.id),
  };
}

for (const engine of [chromium, firefox]) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(
    engine.name() + ' keeps short dashboards within the viewport and centers folder headers',
    async () => {
      const browser = await engine.launch(
        engine === chromium
          ? { channel: process.env.CHROME_CHANNEL, ignoreDefaultArgs: ['--hide-scrollbars'] }
          : {},
      );
      try {
        await Promise.all(
          [1, 1.25].map(async (scale) => {
            const page = await browser.newPage({
              viewport: { width: 1280, height: 800 },
              deviceScaleFactor: scale,
              hasTouch: scale === 1.25,
              colorScheme: 'dark',
            });
            await page.route('**/*', (route) => {
              const url = new URL(route.request().url());
              if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
                return route.abort();
              return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
            });
            await page.addInitScript({
              content: `(${prepareDemo.toString()})(${JSON.stringify({ language: 'ja', sites })});(${shortDashboard.toString()})();`,
            });
            await page.goto('http://localhost/newtab.html');
            const folder = page.locator('.saved-folder').first();
            await expect(folder.locator('.category-name')).toHaveText('あ');
            await expect(folder.locator('.count')).toHaveText('3ページ');
            await expect(page.locator('#members-1')).toBeVisible();
            async function checkHeaders() {
              const measurements = await page.locator('.saved-folder').evaluateAll((folders) =>
                folders.map((el) => {
                  const rect = (selector) => el.querySelector(selector).getBoundingClientRect();
                  const center = (el.getBoundingClientRect().top + rect('.saved-members').top) / 2;
                  const boxes = [
                    '.folder-icon',
                    '.category-name',
                    '.count',
                    '.folder-chevron',
                    '.open-all-btn',
                    '.icon-trigger',
                  ].map(rect);
                  const title = el.querySelector('.category-name');
                  const count = el.querySelector('.count');
                  return {
                    centered: boxes.every(
                      (box) => Math.abs(box.top + box.height / 2 - center) <= 0.5,
                    ),
                    ordered: boxes.every((box, i) => !i || box.left >= boxes[i - 1].right),
                    gap: boxes[2].left - boxes[1].right,
                    ellipsis:
                      title.scrollWidth > title.clientWidth &&
                      getComputedStyle(title).textOverflow === 'ellipsis',
                    visible:
                      title.clientWidth > 0 &&
                      count.scrollWidth <= count.clientWidth &&
                      count.scrollHeight <= count.clientHeight,
                  };
                }),
              );
              expect(measurements.map((m) => m.ellipsis)).toEqual([false, true, true]);
              for (const m of measurements) {
                expect(m).toMatchObject({ centered: true, ordered: true, visible: true });
                expect(m.gap).toBeCloseTo(page.viewportSize().width <= 700 ? 6 : 8, 1);
              }
            }
            await checkHeaders();
            const fits = async () =>
              expect.poll(() => page.evaluate(overflow)).toEqual({ x: 0, y: 0, inner: [] });
            await fits();
            if (process.env.DASHBOARD_IMAGES && scale === 1) {
              const file = (name) =>
                path.join(process.env.DASHBOARD_IMAGES, build + '-' + name + '.png');
              await page.screenshot({ path: file('short') });
              await folder.screenshot({ path: file('folder') });
            }
            async function checkWidth(width) {
              await page.setViewportSize({ width, height: 800 });
              async function checkMode(enabled) {
                await page.locator('#open-settings').click();
                await fits();
                await page.locator('#card-scroll').setChecked(enabled);
                await page.keyboard.press('Escape');
                await expect(page.locator('#open-settings')).toBeFocused();
                await fits();
              }
              await checkMode(false);
              await checkMode(true);
            }
            await checkWidth(1040);
            await checkWidth(1280);
            await checkWidth(1536);
            async function checkZoom(zoom) {
              await page.setViewportSize({
                width: Math.round(1280 * zoom),
                height: Math.round(800 * zoom),
              });
              await page.locator('main').evaluate((el, factor) => {
                el.style.zoom = String(factor);
              }, zoom);
              await fits();
            }
            await checkZoom(0.9);
            await checkZoom(1.25);
            await checkZoom(1);
            const positions = () =>
              page
                .locator('.search-box, #open-tabs-panel, .saved-folder')
                .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
            const initial = await positions();
            await page.setViewportSize({ width: 1280, height: 720 });
            await expect.poll(() => page.evaluate(overflow).then((o) => o.y)).toBeGreaterThan(0);
            expect(await positions()).toEqual(initial);
            await page.locator('#open-settings').click();
            expect(await positions()).toEqual(initial);
            await page.keyboard.press('Escape');
            async function toggleFolders() {
              await page.locator('#toggle-1').click();
              await page.locator('#toggle-2').click();
              await page.locator('#toggle-3').click();
            }
            await toggleFolders();
            await fits();
            expect(await positions()).toEqual(initial);
            await toggleFolders();
            await page.locator('#members-3 a').last().focus();
            await expect(page.locator('#members-3 a').last()).toBeInViewport();
            await page.setViewportSize({ width: 320, height: 800 });
            await page.locator('#members-3 a').last().blur();
            await checkHeaders();
            const captureFolders = async (name) => {
              if (process.env.DASHBOARD_IMAGES && scale === 1)
                await page.locator('#saved-list').screenshot({
                  path: path.join(process.env.DASHBOARD_IMAGES, build + '-' + name + '.png'),
                });
            };
            await captureFolders('narrow-ja');
            await page.locator('#open-settings').click();
            await page.locator('#ui-language').click();
            await page.getByRole('menuitemradio', { name: 'English' }).click();
            await page.keyboard.press('Escape');
            await expect(folder.locator('.count')).toHaveText('3 pages');
            await checkHeaders();
            await captureFolders('narrow-en');
            await expect.poll(() => page.evaluate(overflow).then((o) => o.x)).toBe(0);
            await page.setViewportSize({ width: 1280, height: 800 });
            await checkHeaders();
            await captureFolders('wide-en');
            await page.close();
          }),
        );
      } finally {
        await browser.close();
      }
    },
  );
}
