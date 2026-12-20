/* oxlint-disable no-await-in-loop -- Browser interactions and subtests share a session and run in order. */
import test from 'node:test';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { engines } from './e2e-engines.mjs';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function mockUpdates() {
  const { tabs, storage } = globalThis.browser;
  const data = storage.local.get();
  storage.local.get = () => data;
  storage.local.set = (values) => Object.assign(data, values);
  const rows = tabs.query();
  tabs.query = () => rows;
  tabs.onUpdated = {
    addListener(fn) {
      globalThis.updated = () => fn(2, { title: rows[1].title });
    },
  };
  globalThis.calls = [];
  tabs.update = () => globalThis.calls.push('open');
  tabs.remove = () => globalThis.calls.push('close');
}

function contrast(row) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- Serialized for page.evaluate.
  function luminance(color) {
    const channels = color
      .match(/\d+/g)
      .slice(0, 3)
      .map(Number)
      .map((n) => n / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  let node = row;
  while (getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement;
  const a = luminance(getComputedStyle(node).backgroundColor);
  const b = luminance(getComputedStyle(row.querySelector('.item-url')).color);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const engine of engines) {
  test(engine.name() + ' UI acceptance', async (t) => {
    const browser = await engine.launch(
      engine === chromium ? { channel: process.env.CHROME_CHANNEL } : {},
    );
    t.after(() => browser.close());
    async function open(language = 'ja', hasTouch = false, width = 1280, height = 800) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch,
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
          return route.abort();
        return route.fulfill({
          path: path.join(
            '.output',
            engine === chromium ? 'chrome-mv3' : 'firefox-mv2',
            url.pathname.slice(1),
          ),
        });
      });
      await page.addInitScript({
        content: `(${prepareDemo.toString()})(${JSON.stringify({ language, sites })});(${mockUpdates.toString()})();`,
      });
      await page.goto('http://localhost/newtab.html');
      await expect(page.locator('#heading-2')).toBeVisible();
      return page;
    }
    for (const lang of ['ja', 'en'])
      await t.test('scroll and resize ' + lang, async () => {
        const page = await open(lang, true, 360, 280);
        await page.locator('#open-settings').click();
        const trigger = page.locator('#saved-limit');
        const menu = page.locator('#saved-limit-menu');
        const dialog = page.locator('#settings-dialog');
        async function choose() {
          await trigger.focus();
          await page.keyboard.press('ArrowDown');
          await expect(menu.locator('[value="5"]')).toBeFocused();
          await page.keyboard.press('ArrowUp');
          await expect(menu.locator('[value="3"]')).toBeFocused();
        }
        await choose();
        await page.mouse.move(30, 160);
        await page.mouse.wheel(0, -(await dialog.evaluate((el) => el.scrollHeight)));
        await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBe(0);
        await expect(menu).toBeHidden();
        await expect(dialog.locator(':focus')).toBeInViewport();
        expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
        await page.keyboard.press('Enter');
        expect(
          await page.evaluate(() => globalThis.browser.storage.local.get()['saved-page-limit']),
        ).toBeUndefined();
        await page.keyboard.press('Escape');
        if (!(await dialog.isVisible())) await page.locator('#open-settings').click();
        await choose();
        await dialog.evaluate((el) => {
          el.scrollTop -=
            el.getBoundingClientRect().bottom -
            document.querySelector('#saved-limit').getBoundingClientRect().top -
            8;
        });
        await expect(trigger).toBeInViewport();
        await expect(trigger).not.toBeInViewport({ ratio: 0.9 });
        await expect(menu.locator('[value="3"]')).toBeInViewport({ ratio: 0.99 });
        await page.setViewportSize({ width: 360, height: 300 });
        await expect(menu.locator('[value="3"]')).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press('End');
        await expect(menu.locator('[value="10"]')).toBeFocused();
        await expect(menu.locator('[value="10"]')).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press('Home');
        await expect(menu.locator('[value="3"]')).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        expect(
          await page.evaluate(() => globalThis.browser.storage.local.get()['saved-page-limit']),
        ).toBeUndefined();
        await page.close();
      });
    await t.test('tab refresh', async () => {
      const page = await open();
      const buttons = page.locator('#open-tabs-list .close-btn');
      await buttons.first().focus();
      await page.evaluate(() => {
        const rows = globalThis.browser.tabs.query();
        rows[1].title = 'Changed';
        rows.unshift(rows.pop());
        globalThis.updated();
      });
      await expect(page.locator('#open-tabs-list')).toContainText('Changed');
      await expect(buttons.nth(1)).toBeFocused();
      await page.evaluate(() => {
        globalThis.browser.tabs.query().splice(1, 1);
        globalThis.updated();
      });
      await expect(buttons).toHaveCount(3);
      await expect(buttons.nth(1)).toBeFocused();
      await page.evaluate(() => {
        const tabs = globalThis.browser.tabs;
        const rows = tabs.query();
        tabs.query = () =>
          new Promise((resolve) => {
            globalThis.finish = () => resolve(rows.slice(1));
          });
        globalThis.updated();
      });
      await page.waitForFunction(() => !!globalThis.finish);
      await page.locator('#search-input').focus();
      await page.evaluate(() => globalThis.finish());
      await expect(buttons).toHaveCount(2);
      await expect(page.locator('#search-input')).toBeFocused();
      await page.close();
    });
    await t.test('folder refresh', async () => {
      const page = await open();

      await page.locator('#heading-2').focus();
      await page.evaluate(() => {
        const tree = globalThis.browser.bookmarks.getTree();
        tree[0].children[0].children.find((node) => node.children && node.id === '2').title =
          'Revised';
        globalThis.browser.bookmarks.getTree = () => tree;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.locator('#heading-2')).toContainText('Revised');
      await expect(page.locator('#heading-2')).toBeFocused();
      await page.close();
    });
    for (const touch of [false, true])
      await t.test('button hit area ' + touch, async () => {
        const page = await open('ja', touch, touch ? 360 : 1280, touch ? 640 : 800);
        const button = page.locator('#open-tabs-list .close-btn').first();
        const box = await button.boundingBox();
        const size = touch ? 32 : 24;
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        const edge = size / 2 - 0.2;
        const points = [
          [x - edge, y],
          [x + edge, y],
          [x, y + edge],
          [x, y - edge],
        ];
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(size);
        for (const [a, b] of points) {
          if (touch) await page.touchscreen.tap(a, b);
          else await page.mouse.click(a, b);
        }
        expect(await page.evaluate(() => globalThis.calls)).toEqual(points.map(() => 'close'));
        await page.close();
      });
    await t.test('URL contrast', async () => {
      const page = await open();
      await page.locator('#search-input').fill('https');
      const rows = page.locator('#search-results-list .item-row');
      await expect(rows.nth(2)).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await rows.nth(2).hover();
      await rows.nth(3).evaluate((el) => {
        el.tabIndex = -1;
        el.focus();
      });
      const measured = [];
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator('html')).toHaveCSS('color-scheme', colorScheme);
        await rows.evaluateAll((nodes) =>
          Promise.all(
            nodes.flatMap((node) => node.getAnimations().map((animation) => animation.finished)),
          ),
        );
        const ratios = [];
        for (const selector of [
          ':not(.active,:hover,:focus)',
          '.active',
          ':hover',
          ':focus-visible',
        ]) {
          const row = page.locator('#search-results-list .item-row' + selector).first();
          await expect(row).toBeVisible();
          ratios.push(await row.evaluate(contrast));
        }
        measured.push(...ratios);
      }
      expect(Math.min(...measured)).toBeGreaterThanOrEqual(4.5);
      await page.close();
    });
  });
}
