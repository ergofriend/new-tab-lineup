/* oxlint-disable no-await-in-loop -- Focus and viewport changes share one page. */
import test from 'node:test';
import path from 'node:path';
import { chromium, expect, type Browser, type Locator, type Page } from '@playwright/test';
import {
  boundingBox,
  engines,
  initDemo,
  launch,
  openFolderLinks,
  serveBuild,
} from './e2e-engines.ts';
import { selectInDialog } from './e2e-settings.ts';
import {
  sites,
  type Demo,
  type DemoBookmark,
  type DemoFolder,
  type DemoSite,
  type DemoWindow,
} from '../../../scripts/store-assets/demo.ts';

declare const window: DemoWindow & {
  tree: Demo['tree'];
  opened: string[];
  initialTheme?: string;
  refreshTree(): void;
  finishFirst(): void;
};

async function requiredAttribute(locator: Locator, name: string) {
  const value = await locator.getAttribute(name);
  if (value === null) throw new Error('Missing ' + name + ' on ' + locator);
  return value;
}

function clipped(el: Element) {
  return el.scrollWidth > el.clientWidth;
}

function seed({ api, tree }: Demo) {
  // Exercise existing profiles with automatic dashboard height and free scrolling.
  localStorage.setItem('clean-new-tab:card-scroll', 'true');
  const bar = tree[0].children[0];
  const [trip, reading, media] = bar.children.filter((node): node is DemoFolder => !!node.children);
  const [map, station, wiki] = trip.children;
  trip.children = [
    map,
    {
      id: 'transport',
      title: '交通とアクセス',
      children: [station, { id: 'bus', title: '市バス', children: [] }],
    },
    wiki,
  ];
  const long: DemoBookmark[] = Array.from({ length: 75 }, (_, i) => ({
    id: 'p' + i,
    title: 'Page ' + i,
    url: 'https://example.org/' + i,
  }));
  long.push({ id: 'end', title: 'End', children: [] });
  tree[0].children.push({
    id: 'other',
    title: 'その他のブックマーク',
    children: [
      { id: 'many', title: '資料', children: long },
      { id: 'empty', title: 'あとで読む', children: [] },
      { id: 'refs', title: '参考リンク', children: [{ ...reading.children[0], id: 'ref' }] },
    ],
  });
  media.children.unshift({ id: 'separator', type: 'separator', title: '' });
  window.tree = tree;
  api.bookmarks.onChanged = {
    addListener(fn) {
      window.refreshTree = fn;
    },
  };
  window.opened = [];
  api.tabs.create = api.tabs.update = (target) => {
    if (typeof target !== 'number') window.opened.push(target.url);
  };
  localStorage.setItem('clean-new-tab:saved-category:private', 'untouched');
}

async function expectSelection(page: Page, id: string, value: string, label: string) {
  if (id === 'saved-limit' || id === 'folder-scroll') {
    const selected = page.locator('#' + id + ' input:checked');
    await expect(selected).toHaveValue(value);
    await expect(selected).toHaveAccessibleName(label);
    return;
  }
  await expect(page.locator('#' + id)).toHaveJSProperty('value', value);
  await expect(page.locator('#' + id + '-value')).toHaveText(label);
  await expect(page.locator('#' + id + '-menu [aria-checked=true]')).toHaveAttribute(
    'value',
    value,
  );
}

async function failPreferenceWrites(page: Page) {
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
    window.browser.storage.local.set = async () => {
      throw new Error('Storage full');
    };
  });
  await page.locator('#open-settings').click();
}

async function swipeError(page: Page) {
  await failPreferenceWrites(page);
  await selectInDialog(page, 'theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-dialog')).toBeHidden();
  const toast = page.locator('.toast');
  await toast.locator('.toast-message').hover();
  const box = await boundingBox(toast.locator('.toast-message'));
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 12, { steps: 4 });
  await expect(toast).toHaveAttribute('data-swiping', 'true');
  return toast;
}

for (const engine of engines) {
  const chrome = engine === chromium;
  const name = chrome ? 'chrome' : 'firefox';
  // Share the process, but keep storage, permissions and clocks isolated per test.
  let browser: Browser | undefined;
  test.after(async () => browser?.close());

  async function withDemo(run: (page: Page) => Promise<void>, hasTouch = false, demoSites = sites) {
    if (!browser?.isConnected()) {
      browser = await launch(engine);
      console.log(name, browser.version());
    }
    await using context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: 'ja',
      colorScheme: 'light',
      hasTouch,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    context.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await serveBuild(context, engine, { favicons: true });
    await initDemo(context, seed, { sites: demoSites });
    await page.goto('http://localhost/newtab.html');
    await run(page);
    expect(errors).toEqual([]);
  }

  for (const selection of [
    ['theme', 'dark'],
    ['ui-language', 'en'],
    ['saved-limit', '3'],
    ['folder-scroll', 'snap'],
  ] as const) {
    void test(name + ' keeps the applied ' + selection[0] + ' when saving fails', () =>
      withDemo(async (page) => {
        await failPreferenceWrites(page);
        await selectInDialog(page, ...selection);
        await expect(page.locator('.toast-message')).toHaveText('表示設定を保存できませんでした');
        await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
        await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
        expect(
          await page.evaluate(() => [
            localStorage.getItem('clean-new-tab:theme'),
            localStorage.getItem('clean-new-tab:language'),
          ]),
        ).toEqual([null, 'ja']);
        await expectSelection(page, 'theme', 'system', 'システムに合わせる');
        await expectSelection(page, 'ui-language', 'ja', '日本語');
        await expectSelection(page, 'saved-limit', '5', '5行');
        await expectSelection(page, 'folder-scroll', 'normal', 'スナップなし');
        await expect(page.locator('#saved-list')).toHaveCSS('--visible-rows', '5');
      }),
    );
  }

  void test(name + ' keeps committed rows when a refresh overlaps a write', () =>
    withDemo(async (page) => {
      await page.evaluate(() => {
        const local = window.browser.storage.local;
        const stored: Record<string, unknown> = {};
        local.get = () => {
          if (stored['saved-page-limit'] === 10) throw new Error('Failed to reread rows');
          return { ...stored };
        };
        local.set = (data) => {
          document.dispatchEvent(new Event('visibilitychange'));
          Object.assign(stored, data);
        };
      });
      await page.locator('#open-settings').click();
      await selectInDialog(page, 'saved-limit', '3');
      await expectSelection(page, 'saved-limit', '3', '3行');
      await selectInDialog(page, 'saved-limit', '10');
      await expectSelection(page, 'saved-limit', '10', '10行');
      await expect(page.locator('#saved-list')).toHaveCSS('--visible-rows', '10');
    }),
  );

  for (const [next, fail] of [
    ['5', false],
    ['10', true],
  ] as const) {
    void test(
      name + ' saves the last row choice 5 → 3 → ' + next + (fail ? ' after a late failure' : ''),
      () =>
        withDemo(async (page) => {
          await page.evaluate((rejectFirst) => {
            const local = window.browser.storage.local;
            local.set = async (data) => {
              if (data['saved-page-limit'] === 3) {
                await new Promise<void>((resolve) => {
                  window.finishFirst = resolve;
                });
                if (rejectFirst) throw new Error('Storage full');
              }
              local.get = () => data;
            };
          }, fail);
          await page.locator('#open-settings').click();
          await selectInDialog(page, 'saved-limit', '3');
          await selectInDialog(page, 'saved-limit', next);
          await selectInDialog(page, 'theme', 'dark');
          await page.evaluate(() => window.finishFirst());
          if (fail)
            await expect(page.locator('.toast-message')).toHaveText(
              '表示設定を保存できませんでした',
            );
          await expect
            .poll(() => page.evaluate(() => window.browser.storage.local.get()['saved-page-limit']))
            .toBe(Number(next));
          await expectSelection(page, 'saved-limit', next, next + '行');
          await expect(page.locator('#saved-list')).toHaveCSS('--visible-rows', next);
          await expectSelection(page, 'theme', 'dark', 'ダーク');
        }),
    );
  }

  void test(name + ' pauses a cancelled toast swipe until pointer release', () =>
    withDemo(async (page) => {
      await page.clock.install();
      const toast = await swipeError(page);
      await page.keyboard.press('Escape');
      await expect(toast).toHaveAttribute('data-swiping', 'false');
      await page.mouse.move(10, 10);
      // Run animation frames so Preact can commit the pause and the resumed timer.
      await page.clock.runFor(7000);
      expect(await toast.getAttribute('data-removed')).toBe('false');
      await page.mouse.up();
      await page.clock.runFor(7000);
      await expect(toast).toHaveCount(0);
    }),
  );

  void test(name + ' cancels a toast swipe before dismissing or leaving a child folder', () =>
    withDemo(async (page) => {
      const child = page.locator('#child-transport');
      const toast = await swipeError(page);
      await child.press('Enter');
      const close = page.locator('.expanded-close');
      await expect(close).toBeFocused();
      await close.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
      await expect(toast).toHaveAttribute('data-swiping', 'true');
      await page.keyboard.press('Escape');
      await expect(toast).toHaveAttribute('data-removed', 'false');
      await expect(toast).toHaveAttribute('data-swiping', 'false');
      await page.mouse.up();
      await expect(close).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(child).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(toast).toHaveCount(0);
      await expect(child).toBeFocused();
    }),
  );

  void test(
    name + ' updates an open confirmation when another tab changes or clears language',
    () =>
      withDemo(async (page) => {
        const other = await page.context().newPage();
        await other.goto(page.url());
        await other.evaluate(() => {
          window.browser.i18n = { getUILanguage: () => 'ja-JP' };
          window.tree[0].children[1].children[0].title = '';
          window.refreshTree();
        });
        await expect(other.locator('#heading-many')).toContainText('名前のないフォルダー');
        await openFolderLinks(other, 'many');
        const dialog = other.locator('#bulk-dialog');
        await expect(dialog).toBeVisible();
        await page.locator('#open-settings').click();
        await selectInDialog(page, 'ui-language', 'en');
        await expect(other.locator('html')).toHaveAttribute('lang', 'en');
        await expect(other).toHaveTitle('New Tab');
        await expect(dialog).toHaveAccessibleName('Open links in new tabs?');
        await expect(dialog).toHaveAccessibleDescription(/Only links 1–50 of 75 .*Unnamed folder/);
        await expect(other.locator('#confirm-bulk')).toHaveText('Open 50 links');
        await page.evaluate(() => localStorage.removeItem('clean-new-tab:language'));
        await expect(other.locator('html')).toHaveAttribute('lang', 'ja');
        await expect(other).toHaveTitle('新しいタブ');
        await expect(dialog).toHaveAccessibleDescription(/名前のないフォルダー.*全75件/);
        await expect(other.locator('#confirm-bulk')).toHaveText('50件を開く');
        await other.locator('#cancel-bulk').click();
        expect(await other.evaluate(() => window.opened)).toEqual([]);
      }),
  );

  void test(name + ' applies theme before startup, across tabs and on system changes', () =>
    withDemo(async (page) => {
      const root = page.locator('html');
      const theme = page.locator('#theme');
      const menu = page.locator('#theme-menu');
      await expect(root).toHaveCSS('color-scheme', 'light');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 243)');
      await expect(page.locator('#open-tabs-panel')).toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)',
      );
      await page.locator('#open-settings').click();
      await expect(theme).toHaveText('システムに合わせる');
      await theme.press('ArrowDown');
      await expect(menu.locator('[value=system]')).toBeFocused();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await expect(theme).toBeFocused();
      await expect(theme).toHaveText('ダーク');
      await expect(root).toHaveCSS('color-scheme', 'dark');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(9, 9, 11)');
      await expect(page.locator('#open-tabs-panel')).toHaveCSS(
        'background-color',
        'rgb(17, 17, 20)',
      );
      await page.reload();
      await expect(root).toHaveCSS('color-scheme', 'dark');
      const other = await page.context().newPage();
      await other.addInitScript(() => {
        document.addEventListener('readystatechange', () => {
          if (document.readyState === 'interactive')
            window.initialTheme = document.documentElement.dataset.theme;
        });
      });
      await other.goto(page.url());
      expect(await other.evaluate(() => window.initialTheme)).toBe('dark');
      await other.emulateMedia({ colorScheme: 'dark' });
      await page.bringToFront();
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.setViewportSize({ width: 320, height: 540 });
      await page.locator('#open-settings').click();
      await theme.click();
      await expect(menu.locator('[value=dark]')).toBeFocused();
      const box = await boundingBox(menu);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(root).toHaveCSS('color-scheme', 'light');
      await expect(other.locator('html')).toHaveCSS('color-scheme', 'light');
      await page.reload();
      await expect(root).toHaveCSS('color-scheme', 'light');
      await page.locator('#open-settings').click();
      await selectInDialog(page, 'ui-language', 'en');
      await expect(theme).toHaveAccessibleName('Theme Light');
      await theme.click();
      await menu.locator('[value=system]').click();
      await expect(theme).toHaveText('Use system setting');
      await expect(root).toHaveCSS('color-scheme', 'dark');
      await page.emulateMedia({ colorScheme: 'light' });
      await expect(root).toHaveCSS('color-scheme', 'light');
      await expect(other.locator('html')).toHaveCSS('color-scheme', 'dark');
      await page.locator('#close-settings').click();
      const bar = page.locator('.bm-pill').first();
      await bar.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await bar.hover();
      const tip = page.locator('#url-tooltip');
      await expect(tip).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(tip).toContainText(await requiredAttribute(bar, 'href'));
      const anchor = await boundingBox(bar);
      expect((await boundingBox(tip)).y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
      await page.emulateMedia({ colorScheme: 'dark' });
      await expect(tip).toHaveCSS('background-color', 'rgb(39, 39, 44)');
    }),
  );

  void test(name + ' leaves a dismissed preview and menu closed after a slow first import', () =>
    withDemo(async (page) => {
      const tip = page.locator('#url-tooltip');
      const chunk = '**/chunks/floating-*.js';
      const gate = Promise.withResolvers<void>();
      await page.route(chunk, async (route) => {
        await gate.promise;
        await route.fallback();
      });
      const loading = page.waitForRequest(chunk);
      try {
        await page.locator('#open-tabs-list .item-row').first().focus();
        await loading;
        await page.keyboard.press('Escape');
        await expect(tip).toBeHidden();
        await page.locator('#open-settings').click();
        await page.locator('#ui-language').press('ArrowDown');
        await expect(page.locator('#ui-language')).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Tab');
        await expect(page.locator('#close-settings')).toBeFocused();
      } finally {
        gate.resolve();
      }
      // Wait for the same module and its pending import callbacks to finish.
      await page.evaluate(
        async (url) => {
          await import(url);
        },
        (await loading).url(),
      );
      await expect(tip).toBeHidden();
      await expect(tip).toHaveText('');
      await expect(page.locator('#close-settings')).toBeFocused();
      await expect(page.locator('#ui-language-menu')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(page.locator('#settings-dialog')).toBeHidden();
      await page.locator('#open-tabs-list .item-row').nth(1).focus();
      await expect(tip).toBeVisible();
    }),
  );

  void test(name + ' keeps settings usable when the positioning module is unavailable', () =>
    withDemo(async (page) => {
      await page.route('**/chunks/floating-*.js', (route) => route.abort());
      await page.locator('#open-settings').click();
      await page.locator('#theme').press('ArrowDown');
      const selected = page.locator('#theme-menu [aria-checked=true]');
      await expect(selected).toBeFocused();
      await expect(selected).toBeInViewport();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await expectSelection(page, 'theme', 'dark', 'ダーク');
      await page.keyboard.press('Escape');
      await expect(page.locator('#settings-dialog')).toBeHidden();
      await page.locator('#open-tabs-list .item-row').first().focus();
      await expect(page.locator('#url-tooltip')).toBeInViewport();
    }),
  );

  void test(name + ' shares the URL hover delay and cancels stale previews', () =>
    withDemo(async (page) => {
      const tip = page.locator('#url-tooltip');
      const bar = page.locator('.bm-pill').first();
      const row = page.locator('#open-tabs-list .item-row').first();
      await expect(bar).toBeVisible();
      const point = async (target: Locator) => {
        const box = await boundingBox(target);
        await page.mouse.move(box.x + 12, box.y + box.height / 2);
      };
      const start = new Date('2026-01-01T00:00:00Z');
      await page.clock.install({ time: start });
      await page.clock.pauseAt(new Date(start.getTime() + 1000));
      await point(bar);
      await page.clock.runFor(499);
      await expect(tip).toBeHidden();
      await page.clock.runFor(1);
      await expect(tip).toContainText(await requiredAttribute(bar, 'href'));
      await expect(tip).toHaveCSS('pointer-events', 'none');
      await page.mouse.move(1, 1);
      await expect(tip).toBeHidden();
      await page.clock.runFor(299);
      await point(row);
      await expect(tip).toContainText(await requiredAttribute(row, 'aria-description'));
      await point(row.locator('.close-btn'));
      await expect(tip).toBeHidden();
      await page.clock.runFor(301);
      await point(bar);
      await page.clock.runFor(300);
      await expect(tip).toBeHidden();
      await page.mouse.move(1, 1);
      await page.clock.runFor(501);
      await expect(tip).toBeHidden();
      await point(row);
      await page.clock.runFor(500);
      await expect(tip).toBeVisible();
      await row.evaluate((el) => el.remove());
      await expect(tip).toBeHidden();
      await page.clock.resume();
    }),
  );

  void test(name + ' keeps the header quiet and the menu focus ring concentric with the card', () =>
    withDemo(async (page) => {
      const title = page.locator('#heading-1');
      const actions = page.locator('#actions-1');
      await title.locator('.category-name').hover();
      await expect(page.locator('#path-1')).toBeVisible();
      await expect(title).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await title.hover({ position: { x: 5, y: 18 } });
      await expect(page.locator('#path-1')).toBeHidden();
      await title.press('Tab');
      await expect(actions).toBeFocused();
      await expect(actions).toHaveCSS('outline-style', 'solid');
      const corners = await actions.evaluate((button) => {
        const card = button.closest('.saved-folder')!;
        const outer = card.getBoundingClientRect();
        const inner = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          size: [inner.width, inner.height],
          top: inner.top - outer.top,
          right: outer.right - inner.right,
          inset:
            parseFloat(getComputedStyle(card).borderTopRightRadius) -
            parseFloat(style.borderTopRightRadius),
          outset: parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth),
        };
      });
      expect(corners).toEqual({ size: [44, 44], top: 4, right: 4, inset: 4, outset: 0 });
      await page.keyboard.press('Shift+Tab');
      await expect(title).toHaveCSS('outline-style', 'solid');
      await expect(title).toHaveCSS('border-radius', '8px');
      await expect(title).toHaveCSS('height', '44px');
      await expect(page.locator('#path-1')).toBeVisible();
      await expect(page.locator('#path-1')).toHaveText('ブックマーク バー / 京都の週末旅行');
      await title.press('Enter');
      await expect(page.locator('#heading-expanded')).toHaveText('京都の週末旅行');
      await page.keyboard.press('Escape');
      await expect(title).toBeFocused();
    }),
  );

  void test(name + ' returns focus to the menu trigger when Escape closes a focused action', () =>
    withDemo(async (page) => {
      for (const id of ['1', 'expanded']) {
        if (id === 'expanded') await page.locator('#child-transport').click();
        const trigger = page.locator('#actions-' + id);
        await trigger.click();
        await page.keyboard.press('Tab');
        const action = page.locator('#open-all-' + id);
        await expect(action).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(action).toBeHidden();
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveCSS('outline-style', 'solid');
      }
      await page.keyboard.press('Escape');
      await expect(page.locator('#child-transport')).toBeFocused();
    }),
  );

  void test(name + ' opens empty card space but leaves links, drags and menu clicks alone', () =>
    withDemo(async (page) => {
      const view = page.locator('#expanded-folder');
      const list = page.locator('#members-1');
      const space = { position: { x: 24, y: 166 } };
      await list.scrollIntoViewIfNeeded();
      const box = await boundingBox(list);
      await page.mouse.move(box.x + 90, box.y + 166);
      await page.mouse.down();
      await page.mouse.move(box.x + 142, box.y + 166);
      await page.mouse.up();
      await list.click({ ...space, modifiers: ['Control'] });
      await expect(view).toHaveCount(0);
      await list
        .locator('a')
        .first()
        .click({ modifiers: ['Control'] });
      await expect.poll(() => page.evaluate(() => window.opened.length)).toBe(1);
      await expect(view).toHaveCount(0);
      await page.locator('#actions-1').click();
      await expect(page.locator('#open-all-1')).toBeVisible();
      await list.click(space);
      await expect(page.locator('#open-all-1')).toBeHidden();
      await expect(view).toHaveCount(0);
      await list.click(space);
      await expect(view).toHaveAccessibleName('京都の週末旅行');
      await page.keyboard.press('Escape');
      await expect(page.locator('#heading-1')).toBeFocused();
      await page.locator('#members-empty .saved-members-empty').click();
      await expect(view).toHaveAccessibleName('あとで読む');
      await page.keyboard.press('Escape');
      await page.locator('[data-folder-id="1"]').click({ position: { x: 3, y: 82 } });
      await expect(view).toHaveAccessibleName('京都の週末旅行');
      await page.keyboard.press('Escape');
      await page.locator('#members-many').click({ position: { x: 32, y: 2 } });
      await expect(view).toHaveAccessibleName('資料');
    }),
  );

  void test(
    name + ' keeps the dialog, search, menu and close button still during folder transitions',
    () =>
      withDemo(async (page) => {
        await page.locator('#heading-many').press('Enter');
        const view = page.locator('#expanded-folder');
        const list = page.locator('#members-expanded');
        const search = page.locator('#folder-search');
        const child = page.locator('#expanded-child-end');
        const parent = page.locator('#back-expanded');
        const controls = [
          view,
          search,
          page.locator('#actions-expanded'),
          view.locator('.expanded-close'),
        ];
        const layout = () => Promise.all(controls.map(boundingBox));
        const initial = await layout();
        const moving = () => list.evaluate((el) => el.getAnimations().length > 0);
        // Inspect an intermediate frame before even a short transition can finish.
        await view.evaluate((el) => {
          new MutationObserver(() => {
            for (const animation of el.getAnimations({ subtree: true })) {
              if (animation instanceof CSSTransition) continue;
              animation.pause();
              animation.currentTime = 50;
            }
          }).observe(el, { childList: true });
        });
        await search.fill('End');
        await child.click();
        await expect(parent).toBeFocused();
        await expect(list).toHaveCSS('background-image', 'none');
        expect(await moving()).toBe(false);
        expect(await layout()).toEqual(initial);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await parent.press('Enter');
        await expect(child).toBeFocused();
        expect(await moving()).toBe(false);

        await child.click();
        await expect(parent).toBeFocused();
        expect(await moving()).toBe(true);
        expect(await layout()).toEqual(initial);
        await parent.click();
        await expect(child).toBeFocused();
        await expect(search).toHaveValue('End');
        expect(await moving()).toBe(true);
        expect(await layout()).toEqual(initial);
        await child.press('Enter');
        await expect(parent).toBeFocused();
        expect(await moving()).toBe(false);
      }),
  );

  void test(name + ' shows a moving divider only between pages of an expanded folder', () =>
    withDemo(async (page) => {
      await page.locator('#heading-many').press('Enter');
      const list = page.locator('#members-expanded');
      const row = (index: number) => page.locator('#expanded-link-page-p' + index);
      const first = await boundingBox(row(0));
      expect((await boundingBox(row(2))).x).toBe(first.x);
      expect((await boundingBox(row(10))).y).toBe(first.y);
      const boundary = list.locator('[data-page-start]').nth(1);
      await expect(list).toHaveCSS('scroll-snap-type', 'none');
      expect(
        await list
          .locator('[data-page-start]')
          .first()
          .evaluate((el) => getComputedStyle(el, '::before').content),
      ).toBe('none');
      const start = await boundingBox(boundary);
      const height = await list.evaluate((el) => el.clientHeight);
      expect(start.y - first.y).toBe(height);
      const rule = await boundary.evaluate((el) => {
        const line = getComputedStyle(el, '::before');
        return { width: parseFloat(line.width), height: line.height, image: line.backgroundImage };
      });
      expect(rule.width).toBeCloseTo(start.width * 3, 0);
      expect(rule.height).toBe('1px');
      const border = await page
        .locator('.expanded-header')
        .evaluate((el) => getComputedStyle(el).borderBottomColor);
      expect(rule.image).toContain(border);
      await list.evaluate((el) => (el.scrollTop = el.clientHeight / 2));
      const { x, y, width } = await boundingBox(boundary);
      expect(y).toBe(start.y - height / 2);
      // Sample the first column gap. The vertical line must stop on both sides of the rule.
      const clip = { x: Math.round(x + width) - 8, y: Math.round(y) - 14, width: 16, height: 27 };
      const png = await page.screenshot({ clip });
      const samples = await page.evaluate(
        async (bytes) => {
          const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          // Compare a single channel of the neutral lines in either theme.
          return Array.from({ length: image.height }, (_row, offset) => {
            const pixels = ctx.getImageData(0, offset, image.width, 1).data;
            const red = pixels.filter((_, i) => i % 4 === 0);
            return { color: red[0], contrast: Math.max(...red) - Math.min(...red) };
          });
        },
        [...png],
      );
      const surface = samples[0].color;
      const strokes = samples
        .map(({ color, contrast }) => {
          if (contrast) return '|';
          return color === surface ? ' ' : '-';
        })
        .join('');
      const gap = ' '.repeat(10);
      expect(strokes).toContain(`|${gap}-${gap}|`);
      const ruleContrast = Math.abs(samples[strokes.indexOf('-')].color - surface);
      expect(samples[0].contrast).toBeGreaterThan(0);
      expect(samples[0].contrast).toBeLessThan(ruleContrast);
      await expect(row(9)).toBeInViewport();
      await expect(row(30)).toBeInViewport();
      await page.locator('#folder-search').fill('example.org/6');
      await expect(list.locator('[data-page-start]')).toHaveCount(1);
      await expect(list.locator('.item-row')).toHaveCount(11);
      await page.locator('#folder-search').fill('missing');
      await expect(list.locator('[data-page-start]')).toHaveCount(0);
    }),
  );

  void test(name + ' switches between normal scrolling and page snapping across tabs', () =>
    withDemo(async (page) => {
      const list = page.locator('#members-expanded');
      const pager = page.getByRole('navigation', { name: 'ページ切り替え' });
      const dots = pager.getByRole('button');
      const top = () => list.evaluate((el) => el.scrollTop);
      await page.locator('#heading-many').press('Enter');
      const height = await list.evaluate((el) => el.clientHeight);
      await using other = await page.context().newPage();
      await other.goto('http://localhost/newtab.html');
      await other.locator('#open-settings').click();
      await expectSelection(other, 'folder-scroll', 'normal', 'スナップなし');
      await selectInDialog(other, 'folder-scroll', 'snap');
      await expect(list).toHaveAttribute('data-snap', '');
      await expect(dots).toHaveCount(3);
      await expect(dots.first()).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#members-many')).toHaveCSS('scroll-snap-type', 'none');
      await list.hover();
      await page.mouse.wheel(0, 100);
      await expect.poll(top).toBe(height);
      await expect(page.locator('#expanded-link-page-p30')).toBeInViewport({ ratio: 0.98 });
      await page.keyboard.press('PageDown');
      await expect.poll(top).toBe(2 * height);
      await expect(dots.last()).toHaveAttribute('aria-current', 'page');
      await page.keyboard.press('PageUp');
      await expect.poll(top).toBe(height);
      await page.keyboard.press('Tab');
      await expect(page.locator('#expanded-link-page-p30')).toBeFocused();
      await page.keyboard.press('PageDown');
      await expect.poll(top).toBe(2 * height);
      await page.locator('#expanded-child-end').press('Enter');
      await expect(pager).toHaveCount(0);
      await page.keyboard.press('ArrowLeft');
      await expect(page.locator('#expanded-child-end')).toBeFocused();
      await expect.poll(top).toBe(2 * height);
      await page.reload();
      await page.locator('#heading-many').press('Enter');
      await expect(list).toHaveAttribute('data-snap', '');
      await dots.last().click();
      await expect.poll(top).toBe(2 * height);
      await dots.first().click();
      await expect.poll(top).toBe(0);
      await page.locator('#expanded-link-page-p29').press('Tab');
      await expect(page.locator('#expanded-link-page-p30')).toBeFocused();
      await expect.poll(top).toBe(height);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(top).toBe(0);
      await selectInDialog(other, 'folder-scroll', 'normal');
      await expect(list).not.toHaveAttribute('data-snap', '');
      await expect(dots.first()).toHaveAttribute('aria-current', 'page');
      await expect(list).toHaveJSProperty('scrollTop', 0);
      await list.hover();
      await page.mouse.wheel(0, 100);
      await expect.poll(top).toBeGreaterThan(0);
      expect(await top()).toBeLessThan(height);
    }),
  );

  void test(name + ' dismisses the nested URL preview together with the expanded view', () =>
    withDemo(async (page) => {
      const child = page.locator('#child-transport');
      await child.press('Enter');
      const link = page.locator('#members-expanded a').first();
      await page.locator('#members-expanded').press('Tab');
      await expect(link).toBeFocused();
      const tip = page.locator('#url-tooltip');
      await expect(tip).toContainText(await requiredAttribute(link, 'aria-description'));
      await page.keyboard.press('Escape');
      await expect(tip).toBeHidden();
      await expect(child).toBeFocused();
    }),
  );

  void test(name + ' wraps long URL text at the viewport edge and dismisses on scroll', () =>
    withDemo(async (page) => {
      await page.setViewportSize({ width: 320, height: 480 });
      const tip = page.locator('#url-tooltip');
      const link = page.locator('#members-many a').first();
      const long = 'https://example.invalid/?test=<b>value</b>&x=' + 'a'.repeat(260);
      await link.evaluate((el, url) => el.setAttribute('aria-description', url), long);
      await link.scrollIntoViewIfNeeded();
      await link.hover();
      await expect(tip).toHaveText(long);
      await expect(tip.locator('b')).toHaveCount(0);
      await expect(tip).toBeInViewport({ ratio: 1 });
      expect(await tip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.locator('#members-many').evaluate((list) => (list.scrollTop = 90));
      await expect(tip).toBeHidden();
    }),
  );

  void test(name + ' touch does not open a mouse preview', () =>
    withDemo(async (page) => {
      const row = page.locator('#open-tabs-list .item-row').first();
      await row.evaluate((el) =>
        el.addEventListener('click', (event) => event.stopImmediatePropagation(), {
          capture: true,
        }),
      );
      await page.clock.install();
      await row.tap();
      await page.clock.fastForward(550);
      await expect(page.locator('#url-tooltip')).toBeHidden();
    }, true),
  );

  const previewSites = sites.map<DemoSite>((_, i) => {
    const origin = 'https://example.invalid/' + i;
    return i % 3 === 0
      ? ['詳細', 'Details', origin + '/weekly-report'.repeat(7) + '?full=1#summary']
      : ['省略される長いタイトル'.repeat(8), 'Long title', origin];
  });

  void test(name + ' previews only clipped visible URL lines on hover', () =>
    withDemo(
      async (page) => {
        const tip = page.locator('#url-tooltip');
        await page.locator('#open-settings').click();
        await page.locator('#show-urls').check();
        await page.locator('#close-settings').click();
        await page.clock.install();
        const checkRow = async (row: Locator, overflow: boolean) => {
          await row.hover();
          // Cross the 500 ms preview delay even when no tooltip should appear.
          await page.clock.fastForward(550);
          const address = await requiredAttribute(row, 'aria-description');
          await expect(row).toHaveAccessibleDescription(address);
          expect(await row.locator('.item-url').evaluate(clipped)).toBe(overflow);
          if (overflow) {
            await expect(tip).toContainText(address);
          } else {
            expect(await row.locator('.item-title').evaluate(clipped)).toBe(true);
            await expect(row.locator('.item-url')).not.toContainText('https://');
            await expect(tip).toBeHidden();
          }
        };
        for (const list of ['#open-tabs-list', '#closed-tabs-list', '#top-sites-list']) {
          const rows = page.locator(list + ' .item-row');
          await checkRow(rows.nth(1), false);
          await checkRow(rows.first(), true);
        }
        await checkRow(page.locator('#members-2 a').first(), false);
        await checkRow(page.locator('#members-1 a').first(), true);
        await page.locator('#child-transport').click();
        await checkRow(page.locator('#members-expanded a').first(), true);
        await page.keyboard.press('Escape');
        const bar = page.locator('.bm-pill').first();
        await bar.hover();
        await expect(tip).toContainText(await requiredAttribute(bar, 'href'));
        const row = page.locator('#open-tabs-list .item-row').nth(1);
        await row.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await expect(row).toBeFocused();
        await expect(tip).toContainText(await requiredAttribute(row, 'aria-description'));
      },
      false,
      previewSites,
    ),
  );

  void test(name + ' invalidates URL previews on resize, settings and row changes', () =>
    withDemo(
      async (page) => {
        const tip = page.locator('#url-tooltip');
        const rows = page.locator('#open-tabs-list .item-row');
        const short = rows.nth(1);
        const long = rows.first();
        const toggle = () =>
          page.locator('#show-urls').evaluate((el: HTMLInputElement) => el.click());
        await page.clock.install();
        await short.hover();
        await toggle();
        await page.clock.fastForward(550);
        await expect(tip).toBeHidden();
        await long.hover();
        await page.setViewportSize({ width: 690, height: 1000 });
        await long.hover();
        await page.clock.fastForward(550);
        await expect(tip).toBeHidden();
        await page.setViewportSize({ width: 1440, height: 1000 });
        await long.hover();
        await expect(tip).toContainText(await requiredAttribute(long, 'aria-description'));
        await page.setViewportSize({ width: 690, height: 1000 });
        await expect(tip).toBeHidden();
        // The card can change size without a window resize.
        const line = long.locator('.item-url');
        await line.evaluate((el) => (el.style.maxWidth = '120px'));
        await page.mouse.move(1, 1);
        await long.hover();
        await expect(tip).toContainText(await requiredAttribute(long, 'aria-description'));
        await line.evaluate((el) => el.style.removeProperty('max-width'));
        await expect(tip).toBeHidden();
        await toggle();
        await short.hover();
        await expect(tip).toContainText(await requiredAttribute(short, 'aria-description'));
        await toggle();
        await expect(tip).toBeHidden();
        await page.mouse.move(1, 1);
        await page.clock.fastForward(350);
        await page.setViewportSize({ width: 1440, height: 1000 });
        await long.hover();
        await long.evaluate((el) => el.replaceWith(el.cloneNode(true)));
        await page.clock.fastForward(550);
        await expect(tip).toBeHidden();
      },
      false,
      previewSites,
    ),
  );

  void test(name + ' preserves tab focus when the settings close event arrives', () =>
    withDemo(async (page) => {
      const row = page.locator('#open-tabs-list .item-row').first();
      await page.locator('#open-settings').click();
      await row.evaluate(async (tab) => {
        const dialog = document.querySelector('#settings-dialog')!;
        const closed = new Promise<void>((resolve) => {
          dialog.addEventListener('close', () => resolve(), { once: true });
        });
        document.getElementById('close-settings')!.click();
        tab.focus();
        await closed;
      });
      await expect(row).toBeFocused();
    }),
  );

  void test(name + ' shares URL visibility across lists and nested folders', () =>
    withDemo(async (page) => {
      const toggle = page.locator('#show-urls');
      const setUrls = async (enabled: boolean) => {
        await page.locator('#open-settings').click();
        await expect(toggle).toHaveAccessibleName('URLを表示');
        await toggle.setChecked(enabled);
        await expect(page.locator('#members-1 .item-url').first()).toBeVisible({
          visible: enabled,
        });
        await page.locator('#close-settings').click();
        await expect(page.locator('#open-settings')).toBeFocused();
      };
      const check = async (enabled: boolean) => {
        await expect(toggle).toBeChecked({ checked: enabled });
        for (const selector of [
          '#open-tabs-list .item-row',
          '#closed-tabs-list .item-row',
          '#top-sites-list .item-row',
          '#members-1 .saved-page-link',
        ]) {
          const row = page.locator(selector).first();
          const url = row.locator('.item-url');
          await expect(url).toBeVisible({ visible: enabled });
          const address = await requiredAttribute(row, 'aria-description');
          expect(address).toMatch(/^https?:/);
          expect(await row.getAttribute('title')).toBeNull();
          await row.focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          await expect(row).toBeFocused();
          await expect(page.locator('#url-tooltip')).toBeVisible();
          await expect(page.locator('#url-tooltip')).toContainText(address);
          await expect(row).toHaveAccessibleDescription(address);
          expect((await boundingBox(row)).height).toBeCloseTo(enabled ? 50 : 38, 2);
        }
        await expect(page.locator('#members-1 .child-folder').first()).toHaveCSS(
          'height',
          enabled ? '50px' : '38px',
        );
        await page.locator('#child-transport').click();
        const nested = page.locator('#members-expanded .saved-page-link').first();
        await expect(nested.locator('.item-url')).toBeVisible({ visible: enabled });
        await expect(nested).toHaveCSS('height', enabled ? '50px' : '38px');
        await page.keyboard.press('Escape');
      };
      await check(false);
      await setUrls(true);
      await check(true);
      await page.reload();
      await check(true);
      await page.setViewportSize({ width: 320, height: 650 });
      await page.emulateMedia({ colorScheme: 'dark' });
      // Let the pending resize dismiss the old tooltip before focusing the next row.
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await check(true);
      await setUrls(false);
      await page.reload();
      await check(false);
      await page.locator('#search-input').fill('京都駅');
      await expect(page.locator('#search-results-list .item-url').first()).toBeVisible();
    }),
  );

  void test(name + ' returns to the original card if sync moves the expanded subfolder', () =>
    withDemo(async (page) => {
      await page.locator('#child-transport').click();
      await expect(page.locator('#heading-expanded')).toHaveText('交通とアクセス');
      await page.evaluate(() => {
        const [trip, reading] = window.tree[0].children[0].children.filter(
          (node): node is DemoFolder => !!node.children,
        );
        const [transport] = trip.children.splice(1, 1);
        reading.children.unshift(transport);
        window.refreshTree();
      });
      await expect(page.locator('#members-2 #child-transport')).toHaveCount(1);
      await expect(page.locator('#heading-expanded')).toHaveText('京都の週末旅行');
      await page.keyboard.press('Escape');
      await expect(page.locator('#heading-1')).toBeFocused();
    }),
  );

  void test(name + ' opens a child directly and preserves the card grid while navigating', () =>
    withDemo(async (page) => {
      await page.locator('#open-settings').click();
      await page.locator('#show-urls').check();
      await page.locator('#close-settings').click();
      const cards = page.locator('.saved-folder');
      await expect(cards).toHaveCount(6);
      await expect(page.locator('#bookmarks-bar a')).toHaveCount(4);
      await expect(page.locator('#members-3 li')).toHaveCount(3);
      await expect(page.locator('#add-category, .page-actions, .set-actions')).toHaveCount(0);
      await expect(
        page.locator('.category-title[aria-expanded], .more-pages, .expand-icon, .expand-folder'),
      ).toHaveCount(0);
      const child = page.locator('#child-transport');
      for (const width of [360, 700, 701, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        const columns = await cards.first().evaluate((card) => {
          const { left, width: cardWidth } = card.getBoundingClientRect();
          const x = (selector: string, center = false) => {
            const rect = card.querySelector(selector)!.getBoundingClientRect();
            return rect.left - left + (center ? rect.width / 2 : 0);
          };
          return {
            icons: [
              x('.category-title .folder-icon', true),
              x('.favicon', true),
              x('.child-folder .folder-icon', true),
              cardWidth - x('.folder-options-trigger svg', true),
            ],
            text: [
              x('.category-title .category-name'),
              x('.item-title'),
              x('.item-url'),
              x('.child-folder .category-name'),
            ],
          };
        });
        for (const center of columns.icons) expect(center).toBeCloseTo(26, 1);
        for (const start of columns.text) expect(start).toBeCloseTo(42, 1);
      }
      await expect(child).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(child.locator('.folder-chevron')).toBeVisible();
      await child.press('Tab');
      await expect(page.locator('#members-1 a').last()).toBeFocused();
      await expect(page.locator('#heading-1')).toContainText('京都の週末旅行');
      const boxes = () =>
        cards.evaluateAll((items) =>
          items.map((item) => {
            const { x, y, width, height } = item.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
      const before = await boxes();
      expect(new Set(before.slice(0, 3).map((b) => b[0])).size).toBe(3);
      const capture = async (step: string) => {
        if (!process.env.BOOKMARK_SHOTS) return;
        await page.mouse.move(1, 1);
        await page.screenshot({
          path: path.join(process.env.BOOKMARK_SHOTS, name + '-' + step + '.png'),
          fullPage: true,
        });
      };
      await capture('before');
      await child.click({ position: { x: 4, y: 20 } });
      await expect(page.locator('.expanded-close')).toBeFocused();
      await expect(page.locator('#heading-expanded')).toHaveText('交通とアクセス');
      await expect(page.locator('#heading-1')).toContainText('京都の週末旅行');
      expect(await boxes()).toEqual(before);
      await capture('after');
      await openFolderLinks(page, 'expanded');
      expect(await page.evaluate(() => window.opened)).toEqual([sites[3][2]]);
      const bus = page.locator('#expanded-child-bus');
      await expect(bus).toHaveAccessibleName('市バス');
      await bus.press('Enter');
      await expect(page.locator('#heading-expanded')).toHaveText('市バス');
      await expect(page.locator('#members-expanded .saved-members-empty')).toBeVisible();
      const trail = page.getByRole('navigation', { name: 'フォルダーの場所' });
      await expect(trail.getByRole('button')).toHaveText(['京都の週末旅行', '交通とアクセス']);
      await trail.getByRole('button', { name: '交通とアクセス' }).click();
      await expect(bus).toBeFocused();
      await bus.press('Space');
      await page.locator('#actions-expanded').press('Enter');
      await expect(page.locator('#open-all-expanded')).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.locator('#actions-expanded')).toBeFocused();
      await expect(page.locator('#members-expanded .saved-members-empty')).toBeVisible();
      expect(await boxes()).toEqual(before);
      await page.keyboard.press('ArrowLeft');
      await expect(bus).toBeFocused();
      await page.locator('#back-expanded').press('Enter');
      await expect(page.locator('#expanded-child-transport')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(child).toBeFocused();

      const end = page.locator('#child-end');
      const many = page.locator('#members-many');
      await many.scrollIntoViewIfNeeded();
      await many.press('End');
      await expect(end).toBeInViewport({ ratio: 0.98 });
      await end.focus();
      const scroll = () => many.evaluate((el) => el.scrollTop);
      const previous = await scroll();
      expect(previous).toBeGreaterThan(0);
      await end.press('Enter');
      await expect(page.locator('#heading-expanded')).toHaveText('End');
      await page.keyboard.press('Escape');
      await expect(end).toBeFocused();
      expect(await scroll()).toBe(previous);
      await child.press('Enter');
      await page.evaluate(() => {
        const bar = window.tree[0].children[0];
        bar.children.reverse();
        bar.children.find((n) => n.id === '1' && n.children)!.title = '週末';
        window.refreshTree();
      });
      await expect(cards.first()).toHaveAttribute('data-folder-id', '3');
      await expect(page.locator('#back-expanded')).toHaveText('週末');
      await expect(page.locator('#heading-expanded')).toHaveText('交通とアクセス');
      await expect(page.locator('.expanded-close')).toBeFocused();
      await page.evaluate(() => {
        window.tree[0].children[0].children
          .find((n) => n.id === '1' && n.children)!
          .children!.splice(1, 1);
        window.refreshTree();
      });
      await expect(page.locator('#heading-expanded')).toHaveText('週末');
      await page.keyboard.press('Escape');
      await expect(page.locator('#heading-1')).toBeFocused();
      expect(
        await page.evaluate(() => localStorage.getItem('clean-new-tab:saved-category:private')),
      ).toBe('untouched');
      if (chrome) {
        await page.locator('#manage-bookmarks').click();
        expect(await page.evaluate(() => window.opened.at(-1))).toBe('chrome://bookmarks/');
      } else {
        await expect(page.locator('#bookmark-shortcut')).toContainText('Ctrl + Shift + O');
        await expect(page.locator('#manage-bookmarks')).toBeHidden();
      }
      await page.reload();
      await child.press('Enter');
      await page.reload();
      await expect(child).toBeVisible();
      await page.setViewportSize({ width: 320, height: 720 });
      await child.press('Enter');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await page.locator('#search-input').fill('京都駅');
      await expect(page.locator('#search-results-list')).toContainText('京都駅');
      await page.locator('#search-input').fill('');
      await page.evaluate(() => {
        window.tree[0].children = [];
        window.refreshTree();
      });
      await expect(page.locator('.saved-empty-title')).toContainText('ありません');
      await page.evaluate(() => {
        window.browser.bookmarks.getTree = () => Promise.reject(new Error('unavailable'));
        window.refreshTree();
      });
      await expect(page.locator('.saved-empty-title')).toContainText('読み込めません');
    }),
  );
}
