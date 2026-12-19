// Run after building both targets with node --test.
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function seed() {
  window.layoutErrors = [];
  window.addEventListener('error', (e) => window.layoutErrors.push(e.message));
  const api = globalThis.browser;
  const data = api.storage.local.get();
  api.tabs.query = () => api.history.search({ text: '' });
  if (location.search === '?empty') {
    api.storage.local.get = () => ({});
  } else {
    for (const [i, name] of ['仕事', '買いもの', '調べもの', '週末の予定'].entries()) {
      const id = String(i + 4);
      data['saved-category:' + id] = {
        id,
        name,
        created: 100 - Number(id),
        tabs: data['saved-category:1'].tabs.slice(0, 1),
      };
    }
    api.storage.local.get = () => data;
  }
  api.storage.local.set = (values) => {
    for (const [key, value] of Object.entries(values))
      localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
  };
}
async function settled(page) {
  const result = await page.evaluate(async () => {
    const sizes = [];
    await new Promise((resolve) => {
      function sample() {
        sizes.push(document.querySelector('main').offsetHeight);
        if (sizes.length < 10) requestAnimationFrame(sample);
        else resolve();
      }
      requestAnimationFrame(sample);
    });
    return { errors: window.layoutErrors, heights: new Set(sizes.slice(-4)).size };
  });
  expect(result).toEqual({ errors: [], heights: 1 });
}

for (const engine of [chromium, firefox]) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(
    engine.name() + ' keeps manual order across drag, keyboard, creation and reload',
    async () => {
      const browser = await engine.launch(
        engine === chromium
          ? { channel: process.env.CHROME_CHANNEL, ignoreDefaultArgs: ['--hide-scrollbars'] }
          : {},
      );
      try {
        const page = await browser.newPage({
          viewport: { width: 1280, height: 1000 },
          reducedMotion: 'reduce',
        });
        await page.route('**/*', (r) => {
          const u = new URL(r.request().url());
          if (u.origin !== 'http://localhost' || u.pathname.startsWith('/_favicon'))
            return r.abort();
          return r.fulfill({ path: path.join('.output', build, u.pathname.slice(1)) });
        });
        await page.addInitScript({
          content: `(${prepareDemo.toString()})({language:'ja',sites:${JSON.stringify(sites)}});(${seed.toString()})();`,
        });
        const capture = async (name) => {
          if (process.env.DASHBOARD_IMAGES)
            await page.screenshot({
              animations: 'disabled',
              path: path.join(process.env.DASHBOARD_IMAGES, build + '-order-' + name + '.png'),
            });
        };
        const url = 'http://localhost/newtab.html';
        await page.goto(url);
        const names = page.locator('.category-name');
        const original = [
          '京都の週末旅行',
          '読みもの',
          '音楽と映像',
          '仕事',
          '買いもの',
          '調べもの',
          '週末の予定',
        ];
        await expect(names).toHaveText(original);
        await settled(page);
        const first = page.locator('#toggle-1');
        const target = page.locator('#toggle-3');
        const a = await first.boundingBox(),
          b = await target.boundingBox();
        await page.mouse.move(a.x + 30, a.y + 20);
        await page.mouse.down();
        await page.mouse.move(b.x + 30, b.y + 20, { steps: 12 });
        await page.mouse.move(b.x + 40, b.y + 20);
        await page.mouse.move(b.x + 41, b.y + 20);
        await expect(page.locator('[data-folder-id="3"]')).toHaveAttribute(
          'data-drop',
          'この後に移動',
        );
        await capture('drag');
        await page.mouse.up();
        const moved = [
          '読みもの',
          '音楽と映像',
          '京都の週末旅行',
          '仕事',
          '買いもの',
          '調べもの',
          '週末の予定',
        ];
        await expect(names).toHaveText(moved);
        await expect(first).toHaveAttribute('aria-expanded', 'true');
        await settled(page);
        await page.reload();
        await expect(names).toHaveText(moved);
        await page.locator('#actions-1').press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('menuitem', { name: '前へ移動' })).toBeFocused();
        await capture('menu');
        await page.keyboard.press('Enter');
        await expect(page.locator('#actions-1')).toBeFocused();
        const ordered = [
          '読みもの',
          '京都の週末旅行',
          '音楽と映像',
          '仕事',
          '買いもの',
          '調べもの',
          '週末の予定',
        ];
        await expect(names).toHaveText(ordered);
        await page.locator('#toggle-1').click();
        await expect(first).toHaveAttribute('aria-expanded', 'false');
        await settled(page);
        const create = async (trigger, name) => {
          await page.locator(trigger).click();
          await page.locator('#category-name').fill(name);
          await page.locator('#category-choices input').first().check();
          await page.locator('#save-category').click();
          await expect(page.locator('#category-dialog')).toBeHidden();
        };
        await create('#add-category', '新規');
        await expect(names).toHaveText([...ordered, '新規']);
        await page.reload();
        await expect(names).toHaveText([...ordered, '新規']);
        await settled(page);
        await page.setViewportSize({ width: 320, height: 760 });
        await page.locator('#open-settings').click();
        await page.locator('#ui-language').click();
        await page.getByRole('menuitemradio', { name: 'English' }).click();
        await page.keyboard.press('Escape');
        await page.locator('#actions-2').click();
        await capture('narrow');
        await page.getByRole('menuitem', { name: 'Move later' }).click();
        await expect(names.first()).toHaveText('京都の週末旅行');
        await settled(page);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await page.evaluate(() => localStorage.clear());
        await page.goto(url + '?empty');
        await create('#empty-create-folder', '最初');
        await create('#add-category', '次');
        await page.reload();
        await expect(names).toHaveText(['最初', '次']);
        await settled(page);
      } finally {
        await browser.close();
      }
    },
  );
}
