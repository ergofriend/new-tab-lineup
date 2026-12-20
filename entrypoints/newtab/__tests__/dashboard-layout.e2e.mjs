// Run after building both targets with node --test on this file.
import test from 'node:test';
import path from 'node:path';
import { chromium, firefox, expect } from '@playwright/test';
import { engines } from './e2e-engines.mjs';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function setupDashboard({ sites: destinations, count }) {
  const entries = Array.from({ length: 25 }, (_, index) => {
    const [title, , url] = destinations[index % destinations.length];
    return { id: index + 1, sessionId: String(index + 1), title, url };
  });
  const api = globalThis.browser;
  if (count === 5) {
    const tree = api.bookmarks.getTree();
    for (const folder of tree[0].children[0].children.filter((item) => item.children)) {
      folder.children = entries.slice(0, 5).map(({ id, title, url }) => ({
        id: folder.id + '-' + id,
        title,
        url,
      }));
    }
    api.bookmarks.getTree = () => tree;
  }
  localStorage.setItem('clean-new-tab:closed-limit', '5');
  if (!localStorage.getItem('clean-new-tab:saved-contents')) {
    localStorage.setItem('clean-new-tab:saved-contents', '"individual"');
    localStorage.setItem('clean-new-tab:saved-show-all', 'true');
    globalThis.browser.storage.local.set = (values) => {
      for (const [key, value] of Object.entries(values))
        localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
    };
  }
  api.tabs.query = () => entries.slice(0, 17);
  api.sessions.getRecentlyClosed = () => entries.map((tab) => ({ tab }));
  api.topSites.get = (options) => {
    globalThis.requestedLimit = options?.limit;
    return entries.slice(0, count);
  };
}

async function checkCompactCards(page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('.saved-members .saved-page-link')).toHaveCount(15);
  const measurements = await page
    .locator('.dashboard-grid .panel, .saved-folder')
    .evaluateAll((cards) =>
      cards.map((card) => {
        const rect = (selector) => card.querySelector(selector).getBoundingClientRect();
        const { top, left } = card.getBoundingClientRect();
        const header = card.querySelector('.panel-header');
        const divider = header
          ? header.getBoundingClientRect().bottom -
            parseFloat(getComputedStyle(header).borderBottomWidth)
          : rect('.saved-members').top;
        const offset = (selector) => {
          const box = rect(selector);
          return (box.top + box.bottom - top - divider) / 2;
        };
        const icon = rect('.favicon');
        return {
          height: divider - top,
          title: offset('h2, .category-title .category-name'),
          count: offset('.count'),
          icon: icon.left + icon.width / 2 - left,
          text: rect('.item-title').left - left,
          fifth: rect('.item-list > :nth-child(5)').bottom,
        };
      }),
    );
  expect(measurements).toHaveLength(6);
  for (const card of measurements) {
    expect(card.height).toBeCloseTo(52, 0);
    expect(card.title).toBeCloseTo(0, 0);
    expect(card.count).toBeCloseTo(0, 0);
    expect(card.icon).toBeCloseTo(26, 0);
    expect(card.text).toBeCloseTo(42, 0);
    expect(card.fifth).toBeLessThanOrEqual(768);
  }
}

for (const engine of engines) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(engine.name() + ' sizes wide dashboard cards by frequent sites', async () => {
    const browser = await engine.launch(
      engine === chromium && process.env.CHROME_CHANNEL
        ? { channel: process.env.CHROME_CHANNEL }
        : {},
    );
    try {
      await Promise.all(
        [10, 2, 12, 0, 5].map(async (count) => {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
              return route.abort();
            return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
          });
          await page.addInitScript({
            content: `(${prepareDemo.toString()})({sites: ${JSON.stringify(sites)},language:localStorage.getItem("clean-new-tab:language") ?? "ja"});
            (${setupDashboard.toString()})(${JSON.stringify({ sites, count })});`,
          });
          await page.goto('http://localhost/newtab.html');
          await expect(page.locator('#closed-tabs-limit, .saved-settings')).toHaveCount(0);
          await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(17);
          await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(25);
          await expect(page.locator('#top-sites-list .item-row')).toHaveCount(count);
          expect(await page.evaluate(() => globalThis.requestedLimit)).toBe(
            engine === firefox ? 12 : undefined,
          );
          const lists = page.locator('.dashboard-grid .item-list');
          const heights = await page
            .locator('.dashboard-grid .panel')
            .evaluateAll((panels) => panels.map((panel) => panel.offsetHeight));
          expect(new Set(heights).size).toBe(1);
          if (count === 5) await checkCompactCards(page);
          const rows = Math.max(5, count);
          expect(
            await lists.evaluateAll((elements) => elements.map((el) => el.clientHeight)),
          ).toEqual(Array(3).fill(rows * 40 - 2));
          if (process.env.DASHBOARD_IMAGES) {
            await page.screenshot({
              path: path.join(process.env.DASHBOARD_IMAGES, build + '-' + count + '.png'),
              fullPage: true,
            });
          }

          expect(
            await lists.evaluateAll((elements) =>
              elements.map((el) => {
                el.scrollTop = el.scrollHeight;
                return el.scrollTop > 0;
              }),
            ),
          ).toEqual([true, true, false]);

          const gear = page.getByRole('button', { name: '設定', exact: true });
          await gear.press('Enter');
          const modal = page.getByRole('dialog', { name: '設定' });
          await expect(modal).toBeVisible();
          await expect(page.locator('#close-settings')).toBeFocused();
          const toggle = page.locator('#card-scroll');
          await expect(toggle).toBeChecked();
          await expect(page.locator('#saved-contents')).toHaveCount(0);
          await expect(page.locator('#saved-limit')).toHaveAttribute('value', '5');
          const limit = page.locator('#saved-limit');
          await limit.press('ArrowDown');
          await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.keyboard.press('Home');
          await page.keyboard.press('Enter');
          await expect(limit).toBeFocused();
          await expect(limit).toHaveAttribute('value', '3');
          await page.locator('#ui-language').press('ArrowDown');
          await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.keyboard.press('Home');
          await page.keyboard.press('Enter');
          await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
          await toggle.press('Space');
          await expect(toggle).not.toBeChecked();
          await page.getByRole('button', { name: 'Close', exact: true }).click();
          await expect(page.locator('#open-settings')).toBeFocused();
          const expanded = () =>
            lists.evaluateAll((elements) =>
              elements.every((el) => el.scrollHeight <= el.clientHeight),
            );
          expect(await expanded()).toBe(true);
          expect(
            new Set(
              await page
                .locator('.dashboard-grid .panel')
                .evaluateAll((panels) => panels.map((el) => el.offsetHeight)),
            ).size,
          ).toBe(3);
          await page.reload();
          await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(25);
          expect(await expanded()).toBe(true);
          if (count === 10) {
            const capture = async (name) =>
              process.env.DASHBOARD_IMAGES &&
              page.screenshot({
                path: path.join(process.env.DASHBOARD_IMAGES, build + '-' + name + '.png'),
                fullPage: name === 'expanded',
                animations: 'disabled',
              });
            await capture('expanded');
            await page.getByRole('button', { name: 'Settings', exact: true }).click();
            await expect(page.locator('#ui-language')).toHaveText('English');
            await page.locator('#ui-language').click();
            await page.getByRole('menuitemradio', { name: '日本語' }).click();
            await expect(toggle).not.toBeChecked();
            await expect(page.locator('#saved-limit')).toHaveAttribute('value', '3');
            await toggle.click();
            expect(await expanded()).toBe(false);
            await capture('settings');
            const inset = await limit.evaluate((el) => {
              const box = el.getBoundingClientRect();
              return [
                el.querySelector('span').getBoundingClientRect().left - box.left,
                box.right - el.querySelector('svg').getBoundingClientRect().right,
              ];
            });
            for (const px of inset) {
              expect(px).toBeGreaterThanOrEqual(14);
              expect(px).toBeLessThanOrEqual(16);
            }
            await limit.click();
            await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
            await capture('menu');
            await page.keyboard.press('Escape');
            await expect(limit).toBeFocused();
            await expect(modal).toBeVisible();
            await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
            await limit.click();
            await expect(page.getByRole('menu')).toHaveCSS('transition-duration', '0s');
            await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await capture('dark-menu');
            await page.keyboard.press('Tab');
            await expect(page.locator('#close-settings')).toBeFocused();
            await page.setViewportSize({ width: 320, height: 760 });
            await page.locator('#ui-language').press('ArrowDown');
            await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await page.keyboard.press('Home');
            await page.keyboard.press('Enter');
            await capture('narrow');
            await page.setViewportSize({ width: 320, height: 480 });
            await limit.focus();
            await expect(limit).toBeInViewport();
            await limit.press('Enter');
            await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
            await capture('narrow-menu');
            await page.keyboard.press('Escape');
            await expect(limit).toBeFocused();
            await page.keyboard.press('Escape');
            await expect(page.locator('#open-settings')).toBeFocused();
          }
          await page.setViewportSize({ width: 1039, height: 800 });
          expect(await expanded()).toBe(!(await toggle.isChecked()));
          await page.close();
        }),
      );
    } finally {
      await browser.close();
    }
  });
}
