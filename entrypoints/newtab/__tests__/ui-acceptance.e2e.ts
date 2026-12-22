/* oxlint-disable no-await-in-loop -- Browser interactions and subtests share a session and run in order. */
import test from 'node:test';
import { expect } from '@playwright/test';
import {
  sites as demoSites,
  type Demo,
  type DemoWindow,
} from '../../../scripts/store-assets/demo.ts';
import type { Language } from '../../../shared/i18n/index.ts';
import { boundingBox, engines, initDemo, launch, serveBuild } from './e2e-engines.ts';

declare const window: DemoWindow & {
  dashboard: Pick<Demo, 'rows' | 'closed'> & {
    sites: Demo['frequent'];
    reads: { tabs: number; sessions: number; sites: number };
  };
  calls: (string | number | { url: string })[];
  updated(): void;
  dashboardLoaded(): void;
  removed(id: number): void;
  sessionsChanged(): void;
  changeRowLimit(value?: number): void;
  finish(): void;
  tabReadFailed: boolean;
};

function mockUpdates({ api, rows, closed, frequent: sites }: Demo) {
  const { tabs, storage, sessions, topSites } = api;
  const data = storage.local.get();
  storage.local.get = () => data;
  storage.local.set = (values) => {
    Object.assign(data, values);
  };
  const listeners: Parameters<typeof storage.onChanged.addListener>[0][] = [];
  storage.onChanged = { addListener: (notify) => listeners.push(notify) };
  window.changeRowLimit = (newValue) => {
    const key = 'saved-page-limit';
    const oldValue = data[key];
    if (newValue === undefined) delete data[key];
    else data[key] = newValue;
    for (const notify of listeners) notify({ [key]: { oldValue, newValue } }, 'local');
  };
  const reads = { tabs: 0, sessions: 0, sites: 0 };
  tabs.query = () => {
    reads.tabs++;
    return rows;
  };
  sessions.getRecentlyClosed = () => {
    reads.sessions++;
    return closed;
  };
  topSites.get = () => {
    reads.sites++;
    return sites;
  };
  tabs.onUpdated = {
    addListener(fn) {
      window.updated = () => fn(rows[1].id, { title: rows[1].title }, rows[1]);
      window.dashboardLoaded = () =>
        fn(99, { status: 'complete' }, { id: 99, title: document.title, url: location.href });
    },
  };
  tabs.onRemoved = {
    addListener(fn) {
      window.removed = fn;
    },
  };
  sessions.onChanged = {
    addListener(fn) {
      window.sessionsChanged = fn;
    },
  };
  window.dashboard = { rows, closed, sites, reads };
  window.calls = [];
  tabs.update = (target) => window.calls.push(target);
  tabs.remove = () => window.calls.push('close');
  sessions.restore = (id) => window.calls.push(id);
}

function contrast(row: Element) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- Serialized for page.evaluate.
  function luminance(color: string) {
    const channels = color
      .match(/\d+/g)!
      .slice(0, 3)
      .map(Number)
      .map((n) => n / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  let node = row;
  while (getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement!;
  const a = luminance(getComputedStyle(node).backgroundColor);
  const b = luminance(getComputedStyle(row.querySelector('.item-url')!).color);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const engine of engines) {
  void test(engine.name() + ' UI acceptance', async (t) => {
    const browser = await launch(engine);
    t.after(() => browser.close());
    async function open(language: Language = 'ja', hasTouch = false, width = 1280, height = 800) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch,
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
      await serveBuild(page, engine);
      await initDemo(page, mockUpdates, { language });
      await page.goto('http://localhost/newtab.html');
      await expect(page.locator('#heading-2')).toBeVisible();
      return page;
    }
    for (const lang of ['ja', 'en'] as const)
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
        // Allow the dialog to finish opening, then wheel over its padding, clear of the menu.
        await expect(dialog).toHaveCSS('opacity', '1');
        await dialog.hover({ position: { x: 8, y: 140 } });
        await page.mouse.wheel(0, -(await dialog.evaluate((el) => el.scrollHeight)));
        await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBe(0);
        await expect(menu).toBeHidden();
        await expect(dialog.locator(':focus')).toBeInViewport();
        expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
        await page.keyboard.press('Enter');
        expect(
          await page.evaluate(() => window.browser.storage.local.get()['saved-page-limit']),
        ).toBeUndefined();
        await page.keyboard.press('Escape');
        if (!(await dialog.isVisible())) await page.locator('#open-settings').click();
        await choose();
        await dialog.evaluate((el) => {
          el.scrollTop -=
            el.getBoundingClientRect().bottom -
            document.querySelector('#saved-limit')!.getBoundingClientRect().top -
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
          await page.evaluate(() => window.browser.storage.local.get()['saved-page-limit']),
        ).toBeUndefined();
        await page.close();
      });
    await t.test('syncs row changes and removal from another extension page', async () => {
      const page = await open();
      const list = page.locator('#saved-list');
      const limit = page.locator('#saved-limit');
      await page.locator('#open-settings').click();
      await page.evaluate(() => window.changeRowLimit(3));
      await expect(list).toHaveCSS('--visible-rows', '3');
      await expect(limit).toHaveAttribute('value', '3');
      await page.evaluate(() => window.changeRowLimit());
      await expect(list).toHaveCSS('--visible-rows', '5');
      await expect(limit).toHaveAttribute('value', '5');
      await page.close();
    });
    await t.test('favicon contrast follows the theme without replacing icons', async () => {
      const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'reduce' });
      await serveBuild(page, engine);
      await initDemo(page, mockUpdates);
      await page.route('**/_favicon/**', (route) => {
        const url = new URL(route.request().url()).searchParams.get('pageUrl');
        const index = demoSites.findIndex((site) => site[2] === url);
        const color = ['white', 'black', 'red'][index];
        if (!color) return route.abort();
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="${color}"/></svg>`,
        });
      });
      await page.goto('http://localhost/newtab.html');
      const icons = page.locator('#open-tabs-list .favicon');
      await expect(icons.nth(0)).toHaveAttribute('data-favicon-tone', 'light-mono');
      await expect(icons.nth(1)).toHaveAttribute('data-favicon-tone', 'dark-mono');
      await expect(icons.nth(2)).toHaveAttribute('data-favicon-tone', 'normal');
      await expect(icons.nth(3)).toHaveAttribute('src', /^data:image\/svg\+xml,/);
      const first = await icons.first().evaluateHandle((icon) => icon);
      const filters = () =>
        icons.evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).filter));
      expect(await filters()).toEqual(['invert(1)', 'none', 'none', 'none']);
      await page.emulateMedia({ colorScheme: 'dark' });
      await expect.poll(filters).toEqual(['none', 'invert(1)', 'none', 'none']);
      expect(await icons.first().evaluate((el, previous) => el === previous, first)).toBe(true);
      await page.close();
    });
    await t.test('the new tab keeps its app and keyed rows across updates', async () => {
      const page = await open();
      expect(await page.evaluate(() => Array.from(document.body.children, (el) => el.id))).toEqual([
        'app',
      ]);
      const app = page.locator('#app');
      await expect(app.locator('#newtab, #notifications, #url-tooltip')).toHaveCount(3);
      const row = app.locator('#open-tabs-list .item-row').nth(1);
      const original = await row.evaluateHandle((el) => el);
      await row.hover();
      const preview = app.locator('#url-tooltip');
      await expect(preview).toBeVisible();
      const title = '<b>New title</b>';
      await page.evaluate((value) => {
        window.dashboard.rows[1].title = value;
        window.updated();
      }, title);
      await expect(row.locator('.item-title')).toHaveText(title);
      await expect(row.locator('b')).toHaveCount(0);
      await expect(preview).toBeHidden();
      expect(await row.evaluate((el, previous) => el === previous, original)).toBe(true);
      await page.close();
    });
    await t.test('tab refresh', async () => {
      const page = await open();
      const buttons = page.locator('#open-tabs-list .close-btn');
      await buttons.first().focus();
      await page.evaluate(() => {
        const rows = window.dashboard.rows;
        rows[1].title = 'Changed';
        rows.unshift(rows.pop()!);
        window.updated();
      });
      await expect(page.locator('#open-tabs-list')).toContainText('Changed');
      await expect(buttons.nth(1)).toBeFocused();
      await page.evaluate(() => {
        window.dashboard.rows.splice(1, 1);
        window.updated();
      });
      await expect(buttons).toHaveCount(3);
      await expect(buttons.nth(1)).toBeFocused();
      await page.evaluate(() => {
        const tabs = window.browser.tabs;
        const { rows } = window.dashboard;
        tabs.query = () =>
          new Promise((resolve) => {
            window.finish = () => resolve(rows.slice(1));
          });
        window.updated();
      });
      await page.waitForFunction(() => !!window.finish);
      await page.locator('#search-input').focus();
      await page.evaluate(() => window.finish());
      await expect(buttons).toHaveCount(2);
      await expect(page.locator('#search-input')).toBeFocused();
      await page.close();
    });
    for (const list of ['top-sites', 'closed-tabs']) {
      await t.test('title updates keep the focused ' + list + ' row usable', async () => {
        const page = await open();
        const items = page.locator('#' + list + '-list .item-row');
        await items.first().focus();
        await page.keyboard.press('Tab');
        await expect(items.nth(1)).toBeFocused();
        const focused = await page.evaluateHandle(() => document.activeElement);
        const expected = await page.evaluate((panel) => {
          const { rows, sites, closed } = window.dashboard;
          // Firefox can report completion of this dashboard just after its first render.
          if (panel === 'closed-tabs') window.dashboardLoaded();
          rows[1].title = 'Renamed';
          window.updated();
          return panel === 'top-sites' ? { url: sites[1].url } : closed[1].tab.sessionId;
        }, list);
        await expect(page.locator('#open-tabs-list')).toContainText('Renamed');
        await page.keyboard.press('Enter');
        expect(await page.evaluate(() => window.calls)).toEqual([expected]);
        expect(await focused.evaluate((row) => row === document.activeElement)).toBe(true);
        expect(await page.evaluate(() => window.dashboard.reads)).toEqual({
          tabs: 2,
          sessions: 1,
          sites: 1,
        });
        await page.close();
      });
    }
    await t.test('active search follows a renamed tab into the closed sessions', async () => {
      const page = await open();
      const input = page.locator('#search-input');
      await input.fill('Renamed');
      const results = page.locator('#search-results-list');
      await expect(results.locator('.empty-state')).toBeVisible();
      await page.evaluate(() => {
        window.dashboard.rows[1].title = 'Renamed';
        window.updated();
      });
      await expect(results.locator('[aria-selected="true"]')).toContainText('Renamed');
      await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-0');
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual([2]);

      // Both panels refresh together. A language change only translates the result.
      await page.evaluate(() => {
        window.browser.history.search = ({ text }) => {
          window.calls.push('history:' + text);
          return [];
        };
        const { rows, closed } = window.dashboard;
        const [tab] = rows.splice(1, 1);
        closed.unshift({ tab: { ...tab, sessionId: 'renamed-session' } });
        window.removed(tab.id);
        window.sessionsChanged();
      });
      const badge = results.locator('[aria-selected="true"] .badge');
      await expect(badge).toHaveText('最近閉じたタブ');
      await page.locator('#open-settings').click();
      await page.locator('#ui-language').click();
      await page.locator('#ui-language-menu [value="en"]').click();
      await page.locator('#close-settings').click();
      await expect(badge).toHaveText('Closed');
      await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-0');
      await input.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual([
        2,
        'history:Renamed',
        'renamed-session',
      ]);
      await page.close();
    });
    await t.test('a renamed tab cannot reappear under its old title as history', async () => {
      const page = await open();
      const input = page.locator('#search-input');
      const results = page.locator('#search-results-list .item-row');
      await page.evaluate(() => {
        window.dashboard.rows[1].title = 'Previous title';
        window.updated();
      });
      await expect(page.locator('#tab-2 .item-title')).toHaveText('Previous title');
      await input.fill('Previous title');
      await expect(results.locator('.badge')).toHaveText('タブ');
      await page.evaluate(() => {
        window.browser.history.search = () =>
          new Promise((resolve) => {
            window.finish = () => resolve([]);
          });
        window.dashboard.rows[1].title = 'New title';
        window.updated();
      });
      await expect(page.locator('#tab-2 .item-title')).toHaveText('New title');
      await page.waitForFunction(() => !!window.finish);
      await expect(results).toHaveCount(0);
      await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual([]);
      await page.evaluate(() => window.finish());
      await expect(results).toHaveCount(0);
      await page.close();
    });
    await t.test(
      'arrows apply to the pending query before Enter, with a single history read',
      async () => {
        const page = await open();
        const input = page.locator('#search-input');
        const start = new Date();
        await page.clock.install({ time: start });
        await page.clock.pauseAt(new Date(start.getTime() + 500));
        await page.evaluate(() => {
          window.browser.history.search = ({ text }) => {
            window.calls.push('history:' + text);
            return [];
          };
        });
        await input.fill('https://');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await page.clock.runFor(100);
        await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-1');
        expect(await page.evaluate(() => window.calls)).toEqual(['history:https://', 2]);

        await input.fill('Spotify');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Enter');
        await page.clock.runFor(100);
        expect(await page.evaluate(() => window.calls)).toEqual([
          'history:https://',
          2,
          'history:Spotify',
          3,
        ]);
        await page.close();
      },
    );
    await t.test(
      'distinguishes pending history from no matches without a delayed navigation',
      async () => {
        const page = await open();
        const input = page.locator('#search-input');
        const results = page.locator('#search-results-list');
        await page.evaluate(() => {
          window.browser.history.search = ({ text }) =>
            new Promise((resolve) => {
              window.finish = () =>
                resolve(
                  text === 'archive-only'
                    ? [{ id: 100, title: text, url: 'https://example.org/archive' }]
                    : [],
                );
            });
        });
        await input.fill('archive-only');
        await expect(results).toHaveAttribute('aria-busy', 'true');
        await expect(results).toHaveText('履歴を検索中…');
        await input.press('Enter');
        await page.evaluate(() => window.finish());
        await expect(results.getByRole('option')).toContainText('archive-only');
        await expect(results).not.toHaveAttribute('aria-busy', 'true');
        expect(await page.evaluate(() => window.calls)).toEqual([]);
        await input.press('Enter');
        expect(await page.evaluate(() => window.calls)).toEqual([
          { url: 'https://example.org/archive' },
        ]);

        await input.fill('missing-only');
        await expect(results).toHaveAttribute('aria-busy', 'true');
        await page.evaluate(() => window.finish());
        await expect(results).toHaveText('一致する項目がありません');
        await page.close();
      },
    );
    await t.test('fast Enter uses the typed query and ignores older history', async () => {
      const page = await open();
      const input = page.locator('#search-input');
      const results = page.locator('#search-results-list .item-row');
      await page.evaluate(() => {
        const search = window.browser.history.search;
        window.browser.history.search = (query) =>
          query.text === 'BBC'
            ? new Promise((resolve) => {
                window.finish = () => resolve([window.dashboard.rows[1]]);
              })
            : search(query);
      });
      await input.fill('BBC');
      await page.waitForFunction(() => !!window.finish);
      await expect(results.first()).toContainText('BBC');
      const start = new Date();
      await page.clock.install({ time: start });
      await page.clock.pauseAt(new Date(start.getTime() + 1000));
      await input.fill('Spotify');
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual([3]);
      await page.evaluate(() => window.finish());
      await page.clock.runFor(100);
      await expect(results).toHaveCount(1);
      await expect(results.first()).toContainText('Spotify');
      await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-0');
      await page.keyboard.press('Escape');
      await expect(input).toHaveValue('');
      await expect(page.locator('#dashboard-grid')).toBeVisible();
      await page.close();
    });
    await t.test('the last visible session stays in view when another tab closes', async () => {
      const page = await open();
      const items = page.locator('#closed-tabs-list .item-row');
      await page.evaluate(() => {
        const { closed, rows } = window.dashboard;
        closed.push({ tab: { ...rows[0], sessionId: 'selected' } });
        window.sessionsChanged();
      });
      await expect(items).toHaveCount(5);
      await items.nth(3).focus();
      await page.keyboard.press('Tab');
      await expect(items.nth(4)).toBeFocused();
      await expect(items.nth(4)).toBeInViewport({ ratio: 0.99 });
      await page.evaluate(() => {
        const { closed, rows } = window.dashboard;
        closed.unshift({ tab: { ...rows[1], sessionId: 'newest' } });
        window.sessionsChanged();
      });
      await expect(items.nth(5)).toBeFocused();
      await expect(items.nth(5)).toBeInViewport({ ratio: 0.99 });
      await items.nth(5).evaluate((row) => {
        for (const composition of [{ isComposing: true }, { keyCode: 229 }]) {
          row.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...composition }),
          );
        }
      });
      expect(await page.evaluate(() => window.calls)).toEqual([]);
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual(['selected']);
      await page.close();
    });
    await t.test('a refresh respects scrolling away from the focused row', async () => {
      const page = await open();
      const list = page.locator('#closed-tabs-list');
      const items = list.locator('.item-row');
      await page.evaluate(() => {
        const { closed, rows } = window.dashboard;
        for (const row of rows) closed.push({ tab: { ...row, sessionId: 'extra-' + row.id } });
        window.sessionsChanged();
      });
      await expect(items).toHaveCount(8);
      await items.first().focus();
      await page.keyboard.press('Tab');
      await expect(items.nth(1)).toBeFocused();
      const scroll = await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      await expect(items.nth(1)).not.toBeInViewport();
      await page.evaluate(() => {
        window.dashboard.closed[7].tab.title = 'Revised';
        window.sessionsChanged();
      });
      await expect(items.last()).toContainText('Revised');
      await expect(items.nth(1)).toBeFocused();
      expect(await list.evaluate((el) => el.scrollTop)).toBe(scroll);
      await page.close();
    });
    await t.test(
      'initial read failures recover and later failures keep the last good list',
      async () => {
        const page = await browser.newPage();
        await serveBuild(page, engine);
        await initDemo(page, ({ api, rows }) => {
          let reads = 0;
          api.tabs.query = () => {
            if (++reads === 1) {
              return new Promise((_, reject) => {
                window.finish = () => reject(new Error('Initial read failure'));
              });
            }
            if (reads === 2) return rows;
            return Promise.reject(new Error('Temporary failure'));
          };
          api.sessions.getRecentlyClosed = () => [];
        });
        await page.goto('http://localhost/newtab.html');
        const openList = page.locator('#open-tabs-list');
        await page.locator('#open-settings').click();
        await page.locator('#ui-language').click();
        await page.locator('#ui-language-menu [value="en"]').click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(openList).toBeEmpty();
        await page.evaluate(() => window.finish());
        await expect(openList).toHaveText('Could not load this list');
        await page.locator('#ui-language').click();
        await page.locator('#ui-language-menu [value="ja"]').click();
        await page.locator('#close-settings').click();
        await expect(openList).toHaveText('一覧を読み込めませんでした');
        await expect(page.locator('#closed-tabs-list')).toHaveText('最近閉じたタブはありません');
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(openList.locator('.item-row')).toHaveCount(4);
        await page.evaluate(() => {
          window.browser.sessions.getRecentlyClosed = () => [
            {
              tab: { id: 1, title: 'Latest session', url: 'https://example.org/', sessionId: 's1' },
            },
          ];
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(page.locator('#closed-tabs-list .item-title')).toHaveText('Latest session');
        await expect(openList.locator('.item-row')).toHaveCount(4);
        await page.close();
      },
    );
    await t.test('a failed read cannot discard a successful tab removal', async () => {
      const page = await open();
      const title = await page.evaluate(() => {
        const { rows, closed } = window.dashboard;
        const tab = rows.shift()!;
        closed.unshift({ tab: { ...tab, sessionId: 'restorable' } });
        window.browser.sessions.getRecentlyClosed = () =>
          new Promise((resolve) => {
            window.finish = () => resolve(closed);
          });
        window.removed(tab.id);
        return tab.title;
      });
      await page.waitForFunction(() => !!window.finish);
      await page.evaluate(() => {
        window.browser.tabs.query = () => {
          window.tabReadFailed = true;
          return Promise.reject(new Error('Temporary tab query failure'));
        };
        window.dashboard.rows[1].title = 'Renamed';
        window.updated();
      });
      await page.waitForFunction(() => window.tabReadFailed);
      await page.evaluate(() => window.finish());
      await expect(page.locator('#closed-tabs-list .item-title').first()).toHaveText(title);
      await expect(page.locator('#tab-1')).toHaveCount(0);
      await page.locator('#search-input').fill(title);
      await expect(page.locator('#search-results-list .badge')).toHaveText('最近閉じたタブ');
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual(['restorable']);
      await page.close();
    });
    await t.test('a batch retains removals and session changes in either order', async () => {
      const page = await open();
      const items = page.locator('#closed-tabs-list .item-row');
      await items.nth(1).focus();
      const expectedSession = await page.evaluate(() => {
        const { rows, closed } = window.dashboard;
        const id = closed[1].tab.sessionId;
        closed.unshift(closed.pop()!);
        rows.pop();
        window.removed(10);
        rows[1].title = 'First update';
        window.updated();
        return id;
      });
      await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(3);
      await expect(items.nth(2)).toBeFocused();
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => window.calls)).toEqual([expectedSession]);
      await page.evaluate(() => {
        const { rows, closed } = window.dashboard;
        rows[1].title = 'Second update';
        window.updated();
        closed.splice(2, 1);
        window.sessionsChanged();
      });
      await expect(items).toHaveCount(3);
      await expect(items.nth(2)).toBeFocused();
      await expect(page.locator('#open-tabs-list')).toContainText('Second update');
      expect(await page.evaluate(() => window.dashboard.reads)).toEqual({
        tabs: 3,
        sessions: 3,
        sites: 1,
      });
      await page.close();
    });
    await t.test('site focus follows the URL on resync and falls back when emptied', async () => {
      const page = await open();
      const items = page.locator('#top-sites-list .item-row');
      await items.nth(1).focus();
      const expectedUrl = await page.evaluate(() => {
        const { sites } = window.dashboard;
        const url = sites[1].url;
        sites.reverse();
        document.dispatchEvent(new Event('visibilitychange'));
        return url;
      });
      await expect(items.nth(2)).toHaveAttribute('aria-description', expectedUrl);
      await expect(items.nth(2)).toBeFocused();
      await page.evaluate(() => {
        window.dashboard.sites.length = 0;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(items).toHaveCount(0);
      await expect(page.locator('#search-input')).toBeFocused();
      await page.close();
    });
    await t.test('a slow session refresh cannot overwrite a newer title', async () => {
      const page = await open();
      await page.evaluate(() => {
        const { sessions } = window.browser;
        sessions.getRecentlyClosed = () =>
          new Promise((resolve) => {
            window.finish = () => resolve(window.dashboard.closed.slice(1));
          });
        window.sessionsChanged();
      });
      await page.waitForFunction(() => !!window.finish);
      await page.evaluate(() => {
        window.dashboard.rows[1].title = 'Newer';
        window.updated();
      });
      await expect(page.locator('#open-tabs-list')).toContainText('Newer');
      await page.evaluate(() => window.finish());
      await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(3);
      await expect(page.locator('#open-tabs-list')).toContainText('Newer');
      await page.close();
    });
    await t.test('folder refresh', async () => {
      const page = await open();

      await page.locator('#heading-2').focus();
      await page.evaluate(async () => {
        const tree = await window.browser.bookmarks.getTree();
        const folder = tree[0].children[0].children.find(
          (node) => node.children && node.id === '2',
        );
        if (!folder) throw new Error('Missing folder');
        folder.title = 'Revised';
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.locator('#heading-2')).toContainText('Revised');
      await expect(page.locator('#heading-2')).toBeFocused();
      await page.close();
    });
    for (const touch of [false, true])
      await t.test('button hit area ' + touch, async () => {
        const size = touch ? 32 : 24;
        const edge = size / 2 - 0.2;
        // Test each edge on the same initial row. Closing it replaces the list and
        // the mock browser can restore it between the next pointerdown and pointerup.
        for (const [dx, dy] of [
          [-edge, 0],
          [edge, 0],
          [0, edge],
          [0, -edge],
        ]) {
          const page = await open('ja', touch, touch ? 360 : 1280, touch ? 640 : 800);
          const box = await boundingBox(page.locator('#open-tabs-list .close-btn').first());
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(size);
          const x = box.x + box.width / 2 + dx;
          const y = box.y + box.height / 2 + dy;
          if (touch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          expect(await page.evaluate(() => window.calls)).toEqual(['close']);
          await page.close();
        }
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
      for (const colorScheme of ['light', 'dark'] as const) {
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
