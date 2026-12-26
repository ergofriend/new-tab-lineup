// Run after building both targets with node --test on this file.
import test from 'node:test';
import path from 'node:path';
import { firefox, expect, type Page } from '@playwright/test';
import {
  boundingBox,
  buildName,
  engines,
  initDemo,
  serveBuild,
  sharedBrowser,
} from './e2e-engines.ts';
import { selectByKeyboard, selectInDialog } from './e2e-settings.ts';
import {
  prepareDemo,
  sites,
  type Demo,
  type DemoWindow,
} from '../../../scripts/store-assets/demo.ts';

declare const window: DemoWindow & {
  reads: string[];
  requestedLimit?: number;
  allowStorage(): void;
};

function setupDashboard(
  { api, tree }: Demo,
  { sites: destinations, count }: { sites: typeof sites; count: number },
) {
  const entries = Array.from({ length: 25 }, (_, index) => {
    const [title, , url] = destinations[index % destinations.length];
    return { id: index + 1, sessionId: String(index + 1), title, url };
  });
  if (count === 5) {
    for (const folder of tree[0].children[0].children.filter((item) => item.children)) {
      folder.children = entries.slice(0, 5).map(({ id, title, url }) => ({
        id: folder.id + '-' + id,
        title,
        url,
      }));
    }
  }
  localStorage.setItem('clean-new-tab:closed-limit', '5');
  if (!localStorage.getItem('clean-new-tab:saved-contents')) {
    localStorage.setItem('clean-new-tab:saved-contents', '"individual"');
    localStorage.setItem('clean-new-tab:saved-show-all', 'true');
    api.storage.local.set = (values) => {
      for (const [key, value] of Object.entries(values))
        localStorage.setItem('clean-new-tab:' + key, JSON.stringify(value));
    };
  }
  api.tabs.query = () => entries.slice(0, 17);
  api.sessions.getRecentlyClosed = () => entries.map((tab) => ({ tab }));
  api.topSites.get = (options) => {
    window.requestedLimit = options?.limit;
    return entries.slice(0, Math.min(count, options?.limit ?? count));
  };
}

// Start recording only after the initial dashboard has rendered.
function recordReads() {
  const { tabs, sessions, bookmarks, topSites } = window.browser;
  window.reads = [];
  function record<Args extends unknown[], Result>(method: string, read: (...args: Args) => Result) {
    return (...args: Args) => {
      window.reads.push(method);
      return read(...args);
    };
  }
  tabs.query = record('query', tabs.query);
  sessions.getRecentlyClosed = record('getRecentlyClosed', sessions.getRecentlyClosed);
  bookmarks.getTree = record('getTree', bookmarks.getTree);
  topSites.get = record('get', topSites.get);
}

async function checkCompactCards(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('.saved-members .saved-page-link')).toHaveCount(15);
  const measurements = await page
    .locator('.dashboard-grid .panel, .saved-folder')
    .evaluateAll((cards) =>
      cards.map((card) => {
        const rect = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
        const { top, left } = card.getBoundingClientRect();
        const header = card.querySelector('.panel-header');
        const divider = header
          ? header.getBoundingClientRect().bottom -
            parseFloat(getComputedStyle(header).borderBottomWidth)
          : rect('.saved-members').top;
        const offset = (selector: string) => {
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

function denyStorage() {
  const { getItem, setItem } = Object.getOwnPropertyDescriptors(Storage.prototype);
  Storage.prototype.getItem = Storage.prototype.setItem = () => {
    throw new DOMException('Access denied', 'SecurityError');
  };
  window.allowStorage = () => {
    Object.defineProperties(Storage.prototype, { getItem, setItem });
  };
}

for (const engine of engines) {
  const build = buildName(engine);
  const getBrowser = sharedBrowser(engine);
  void test(
    engine.name() + ' keeps applied dashboard settings when storage is denied',
    async () => {
      const browser = await getBrowser();
      const page = await browser.newPage();
      try {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await serveBuild(page, engine);
        await initDemo(page, () => {
          window.browser.topSites.get = () =>
            Array.from({ length: 25 }, (_, i) => ({
              title: String(i),
              url: 'https://example.org/' + i,
            }));
        });
        await page.goto('http://localhost/newtab.html');
        const rows = page.locator('#top-sites-list .item-row');
        await expect(rows).toHaveCount(12);
        const error = page.locator('.toast-message');
        if (engine === firefox) {
          const limit = page.locator('#top-sites-limit');
          await page.evaluate(denyStorage);
          await limit.selectOption('25');
          expect(await limit.inputValue()).toBe('12');
          await expect(rows).toHaveCount(12);
          await expect(error).toHaveText('表示設定を保存できませんでした');
          await page.keyboard.press('Escape');
          await expect(error).toHaveCount(0);
          await page.evaluate(() => window.allowStorage());
          await limit.selectOption('5');
          await expect(rows).toHaveCount(5);
          await page.evaluate(denyStorage);
          await page.evaluate(() =>
            window.dispatchEvent(
              new StorageEvent('storage', { key: 'clean-new-tab:top-sites-limit' }),
            ),
          );
          await limit.selectOption('25');
          expect(await limit.inputValue()).toBe('5');
          await expect(rows).toHaveCount(5);
          await page.evaluate(() => window.allowStorage());
          expect(
            await page.evaluate(() => localStorage.getItem('clean-new-tab:top-sites-limit')),
          ).toBe('5');
          await page.keyboard.press('Escape');
          await expect(error).toHaveCount(0);
        }
        await page.locator('#open-settings').click();
        await page.evaluate(denyStorage);
        await page.setViewportSize({ width: 320, height: 360 });
        const tabs = page.locator('#show-open-tabs');
        await tabs.evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await tabs.click();
        const alert = page.locator('#settings-dialog [role="alert"]');
        await expect(alert).toHaveText('表示設定を保存できませんでした');
        const header = await boundingBox(page.locator('#settings-dialog header'));
        expect((await boundingBox(tabs)).y).toBeGreaterThanOrEqual(header.y + header.height);
        await page.locator('#show-urls').click();
        await expect(alert).toBeInViewport({ ratio: 1 });
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.locator('#style-relaxed').click();
        await expect(page.locator('#style-compact')).toBeChecked();
        await selectInDialog(page, 'saved-limit', 10);
        await expect(page.locator('#saved-limit input:checked')).toHaveValue('3');
        await selectInDialog(page, 'folder-scroll', 'normal');
        await expect(page.locator('#folder-scroll input:checked')).toHaveValue('snap');
        await expect(error).toHaveText('表示設定を保存できませんでした');
        await selectInDialog(page, 'dashboard-rows', 'all');
        await expect(tabs).toBeChecked();
        await expect(page.locator('#show-urls')).not.toBeChecked();
        await expect(page.locator('#dashboard-rows')).toHaveAttribute('value', '5');
        await expect(page.locator('#open-tabs-panel')).toBeVisible();
        await expect(page.locator('html')).not.toHaveClass(/show-urls/);
        await expect(page.locator('#dashboard-grid')).not.toHaveClass(/expand-cards/);
        await expect(error).toHaveText('表示設定を保存できませんでした');
        await page.evaluate(() => window.allowStorage());
        await page.locator('#show-urls').check();
        await expect(alert).toBeHidden();
        await expect(page.locator('html')).toHaveClass(/show-urls/);
        await expect(page.locator('#style-compact')).toBeChecked();
        await page.reload();
        await expect(page.locator('html')).toHaveClass(/show-urls/);
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    },
  );

  void test(
    engine.name() + ' sizes wide dashboard cards by frequent site count and viewport width',
    async () => {
      const browser = await getBrowser();
      await Promise.all(
        [10, 2, 12, 0, 5].map(async (count) => {
          await using page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
          await serveBuild(page, engine);
          await page.addInitScript({
            content: `const demo = (${prepareDemo.toString()})({sites: ${JSON.stringify(sites)},language:localStorage.getItem("clean-new-tab:language") ?? "ja"});
            (${setupDashboard.toString()})(demo, ${JSON.stringify({ sites, count })});`,
          });
          await page.goto('http://localhost/newtab.html');
          await expect(page.locator('#closed-tabs-limit, .saved-settings')).toHaveCount(0);
          await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(17);
          await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(25);
          await expect(page.locator('#top-sites-list .item-row')).toHaveCount(count);
          expect(await page.evaluate(() => window.requestedLimit)).toBe(
            engine === firefox ? 12 : undefined,
          );
          const lists = page.locator('.dashboard-grid .item-list');
          const heights = await page
            .locator('.dashboard-grid .panel')
            .evaluateAll((panels: HTMLElement[]) => panels.map((panel) => panel.offsetHeight));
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
          const rowMode = page.locator('#dashboard-rows');
          await expect(rowMode).toHaveAttribute('value', 'auto');
          await expect(page.locator('#saved-contents')).toHaveCount(0);
          const limit = page.locator('#saved-limit input:checked');
          await expect(limit).toHaveValue('5');
          if (count === 10) {
            await limit.press('ArrowLeft');
            await expect(limit).toBeFocused();
            await expect(limit).toHaveValue('3');
            await page.evaluate(recordReads);
            await selectByKeyboard(page.locator('#ui-language'), 'Home');
            await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
            expect(await page.evaluate(() => window.reads)).toEqual([]);
          }
          await selectInDialog(page, 'dashboard-rows', 'all');
          await expect(rowMode).toHaveAttribute('value', 'all');
          const close = count === 10 ? 'Close' : '閉じる';
          await page.getByRole('button', { name: close, exact: true }).click();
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
                .evaluateAll((panels: HTMLElement[]) => panels.map((el) => el.offsetHeight)),
            ).size,
          ).toBe(3);
          expect(
            await page.evaluate(() => localStorage.getItem('clean-new-tab:dashboard-rows')),
          ).toBe('all');
          if (count === 10) {
            await page.reload();
            await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(25);
            expect(await expanded()).toBe(true);
            await expect(page.locator('#top-sites-list .item-row')).toHaveCount(count);
            const capture = async (name: string) =>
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
            await expect(rowMode).toHaveAttribute('value', 'all');
            await expect(limit).toHaveValue('3');
            await selectInDialog(page, 'dashboard-rows', 'auto');
            expect(await expanded()).toBe(false);
            await capture('settings');
            const inset = await rowMode.evaluate(
              (el) =>
                el.getBoundingClientRect().right -
                el.querySelector('.setting-arrows')!.getBoundingClientRect().right,
            );
            expect(inset).toBeCloseTo(10, 0);
            await rowMode.click();
            await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
            await capture('menu');
            await page.keyboard.press('Escape');
            await expect(rowMode).toBeFocused();
            await expect(page.getByRole('dialog', { name: '設定' })).toBeVisible();
            await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
            await rowMode.click();
            await expect(page.getByRole('menu')).toHaveCSS('transition-duration', '0s');
            await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await capture('dark-menu');
            await page.keyboard.press('Tab');
            await expect(page.locator('#show-open-tabs')).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(limit).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(page.locator('#folder-scroll input:checked')).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(page.locator('#show-urls')).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(page.locator('#theme')).toBeFocused();
            await page.setViewportSize({ width: 320, height: 760 });
            await selectByKeyboard(page.locator('#ui-language'), 'Home');
            await capture('narrow');
            await page.setViewportSize({ width: 320, height: 480 });
            await rowMode.focus();
            await expect(rowMode).toBeInViewport();
            await rowMode.press('Enter');
            await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
            await capture('narrow-menu');
            await page.keyboard.press('Escape');
            await expect(rowMode).toBeFocused();
            await page.keyboard.press('Escape');
            await expect(page.locator('#open-settings')).toBeFocused();
          }
          await page.setViewportSize({ width: 1039, height: 800 });
          expect(await expanded()).toBe((await rowMode.getAttribute('value')) === 'all');
          if (engine === firefox && count === 12) {
            await page.evaluate(recordReads);
            await page.locator('#top-sites-limit').selectOption('5');
            await expect(page.locator('#top-sites-list .item-row')).toHaveCount(5);
            expect(await page.evaluate(() => window.reads)).toEqual(['get']);
          }
        }),
      );
    },
  );
}
