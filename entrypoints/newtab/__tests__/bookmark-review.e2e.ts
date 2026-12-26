/* oxlint-disable no-await-in-loop -- Sequential browser interactions share a page. */
import test from 'node:test';
import path from 'node:path';
import { chromium, expect, type Locator, type Page } from '@playwright/test';
import {
  boundingBox,
  engines,
  initDemo,
  launch,
  openFolderLinks,
  serveBuild,
  textContrast,
} from './e2e-engines.ts';
import { changeSetting } from './e2e-settings.ts';
import type {
  Demo,
  DemoBookmark,
  DemoFolder,
  DemoWindow,
} from '../../../scripts/store-assets/demo.ts';

interface Fixture {
  root: DemoFolder;
  store: Record<string, unknown>;
  fail: boolean;
  calls: string[];
  pending: number;
  peak: number;
  reads: number;
  storageReads: number;
  refresh(): void;
  failedURL?: string;
  deleteFails?: boolean;
}

declare const window: DemoWindow & {
  firstBatch: number;
  fixture: Fixture;
  other: HTMLElement | null;
  finishBatch: () => void;
  releaseReads: (() => void)[];
};

function holdBookmarkReads() {
  const { bookmarks } = window.browser;
  const snapshot = bookmarks.getTree;
  window.releaseReads = [];
  bookmarks.getTree = () => {
    const tree = snapshot();
    return new Promise((resolve) => {
      window.releaseReads.push(() => resolve(tree));
    });
  };
}

/* oxlint-disable unicorn/consistent-function-scoping -- Serialized by addInitScript. */
function seed({ api }: Demo) {
  const params = new URLSearchParams(location.search);
  const n = Number(params.get('n'));
  const link = (i: number) => ({
    id: 'l' + i,
    title: '資料 ' + i,
    url: 'https://example.org/' + i,
  });
  const folder = (id: string, title: string, children: DemoBookmark[] = []): DemoFolder => ({
    id,
    title,
    children,
  });
  const name = '関西地区共同研究プロジェクト・冬季現地視察の参考資料と議事録・';
  const child = folder('child', name + '京都', [link(5000)]);
  const root = folder('a', '調査資料', [...Array.from({ length: n }, (_, i) => link(i)), child]);
  const roots = [
    root,
    ...Array.from({ length: 5 }, (_, i) => folder('card' + i, '参考資料 ' + i, [link(i + 6000)])),
  ];
  if (params.has('grid')) {
    roots.length = 4;
    roots[1].children = [
      link(101),
      link(102),
      link(103),
      link(104),
      folder(
        'nested',
        '深い階層',
        Array.from({ length: 30 }, (_, i) => link(200 + i)),
      ),
      link(105),
      link(106),
    ];
    roots[2].children = [];
  }
  if (params.has('english')) localStorage.setItem('clean-new-tab:language', 'en');
  if (params.has('floating')) {
    child.children = Array.from({ length: 16 }, (_, i) => link(700 + i));
  }
  if (params.has('breadcrumbs')) {
    child.title = '資料 京都';
    const routes = folder('routes', '路線図', [
      folder('bus', '市バス'),
      ...Array.from({ length: 20 }, (_, i) => link(7200 + i)),
    ]);
    child.children = [folder('maps', '地図', [routes])];
  }
  if (params.has('names')) {
    root.title = '   ';
    root.children = [
      folder('white', '　 '),
      folder('blank', ''),
      child,
      folder('osaka', name + '大阪'),
    ];
  }
  const tree = [{ id: 'root', title: '', children: [folder('1', 'バー', [link(7000), ...roots])] }];
  const store: Record<string, unknown> = { unrelated: 'private' };
  const old = { id: 'old', name: '旧資料', created: 1, tabs: [link(999)] };
  if (params.has('legacy') && !sessionStorage.seeded) {
    sessionStorage.seeded = 'yes';
    store['saved-category:old'] = old;
    store['saved-folder-order'] = ['old'];
    localStorage.setItem(
      'clean-new-tab:saved-category:old',
      JSON.stringify({
        ...old,
        tabs: [link(42), { url: 'javascript:alert(1)', title: 'テキスト' }],
      }),
    );
    localStorage.setItem('clean-new-tab:saved-category:invalid', '{');
  }
  // Each navigation seeds a fresh layout. Preset edits can carry a complete snapshot.
  localStorage.removeItem('clean-new-tab:display-style');
  localStorage.removeItem('clean-new-tab:show-urls');
  localStorage.removeItem('clean-new-tab:saved-page-limit');
  const limit = params.get('limit');
  if (limit !== null) localStorage.setItem('clean-new-tab:saved-page-limit', limit);
  const batches = new MutationObserver(() => {
    const list = document.querySelector('#members-a');
    if (!list?.childElementCount) return;
    window.firstBatch = list.childElementCount;
    batches.disconnect();
  });
  batches.observe(document, { childList: true, subtree: true });
  const state: Fixture = {
    root,
    store,
    fail: params.has('failure'),
    calls: [],
    pending: 0,
    peak: 0,
    reads: 0,
    storageReads: 0,
    refresh() {
      throw new Error('Bookmark listener not registered');
    },
  };
  window.fixture = state;
  api.bookmarks.getTree = async () => {
    state.reads++;
    if (state.fail) throw Error('unavailable');
    return structuredClone(tree);
  };
  api.bookmarks.onChanged = {
    addListener(fn) {
      state.refresh = fn;
    },
  };
  if (params.has('legacy')) {
    if (sessionStorage.store) Object.assign(store, JSON.parse(sessionStorage.store));
    sessionStorage.store = JSON.stringify(store);
  }
  api.storage.local.remove = async (key) => {
    if (state.deleteFails) throw Error('denied');
    delete store[key];
    sessionStorage.store = JSON.stringify(store);
  };
  api.storage.local.get = () => {
    state.storageReads++;
    return structuredClone(store);
  };
  api.storage.local.set = (values) => {
    Object.assign(store, values);
  };
  api.tabs.create = async ({ url }) => {
    state.calls.push(url);
    state.peak = Math.max(state.peak, ++state.pending);
    await new Promise((resolve) => setTimeout(resolve, 15));
    state.pending--;
    if (url === state.failedURL) throw Error('bad link');
  };
}
for (const engine of engines) {
  const chrome = engine === chromium;
  const name = chrome ? 'chrome' : 'firefox';
  void test(name + ' bookmark review', async (t) => {
    const browser = await launch(engine, { ignoreDefaultArgs: ['--hide-scrollbars'] });
    try {
      const open = async (touch = false) => {
        const p = await browser.newPage({
          hasTouch: touch,
          locale: 'ja',
          viewport: { width: 1440, height: 850 },
          reducedMotion: 'reduce',
          serviceWorkers: 'block',
        });
        p.setDefaultTimeout(5000);
        await serveBuild(p, engine, {
          allow: /^\/(newtab\.html|theme\.js|(chunks|assets)\/[\w.-]+)$/,
        });
        await initDemo(p, seed);
        return p;
      };
      const page = await open();
      const go = async (params: string, width = 1440, height = 850, p = page) => {
        await p.setViewportSize({ width, height });
        await p.goto('http://localhost/newtab.html?' + params);
        await p.locator('.saved-folder,.saved-empty-title').first().waitFor();
      };
      const capture = async (p: Page, id: string) => {
        if (process.env.BOOKMARK_SHOTS)
          await p.screenshot({
            path: path.join(process.env.BOOKMARK_SHOTS, name + '-' + id + '.png'),
            animations: 'disabled',
          });
      };
      const refresh = async () => {
        const count = await page.evaluate(() => {
          window.fixture.refresh();
          return window.fixture.reads;
        });
        await page.waitForFunction((previous) => window.fixture.reads > previous, count);
      };
      const child = page.locator('#child-child');

      const actions = page.locator('#actions-a');
      const bulk = page.locator('#open-all-a');
      const checkBulk = async (enabled: boolean, target = page) => {
        await target.locator('#actions-a').click();
        await expect(target.locator('#open-all-a')).toHaveAttribute(
          'aria-disabled',
          String(!enabled),
        );
        await target.keyboard.press('Escape');
      };
      const dialog = page.locator('#bulk-dialog');
      const calls = () => page.evaluate(() => window.fixture.calls);
      const scroll = () => page.locator('#members-a').evaluate((el) => el.scrollTop);
      const boxes = () =>
        page.locator('.saved-folder').evaluateAll((nodes) =>
          nodes.map((el) => {
            const r = el.getBoundingClientRect();
            return [r.x, r.y + scrollY, r.width, r.height].map(
              (value) => Math.round(value * 100) / 100,
            );
          }),
        );
      await t.test(
        'floating return button respects row threshold, hidden hit testing and last row actions',
        async () => {
          await using touch = await open(true);
          await go('n=4&limit=5', 1366, 768, touch);
          await expect(touch.locator('#child-child')).toHaveAttribute('aria-haspopup', 'dialog');
          await expect(touch.locator('#child-child .folder-chevron')).toBeVisible();
          for (const selector of [
            '.dashboard-grid .item-row',
            '#members-a .saved-page-link',
            '#members-a .child-folder',
            '.dashboard-grid .close-btn',
          ]) {
            const box = await boundingBox(touch.locator(selector).first());
            expect(box.height).toBeCloseTo(44, 2);
            expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
          }
          expect(
            await touch.locator('#members-a').evaluate((el) => el.scrollHeight - el.clientHeight),
          ).toBe(0);
          for (const { rows, width, p } of [
            { rows: 3, width: 320, p: touch },
            { rows: 5, width: 1440, p: page },
            { rows: 10, width: 360, p: page },
          ]) {
            await go(
              'floating&n=19&limit=' + rows + (rows === 10 ? '&english' : ''),
              width,
              930,
              p,
            );
            const list = p.locator('#members-a');
            const top = p.locator('#top-a');
            const last = p.locator('#child-child');
            const label = last.locator('.folder-label');
            const titleWidth = (await boundingBox(label)).width;
            await expect(p.locator('.saved-row .folder-top')).toHaveCount(0);
            await expect(top).toBeHidden();
            await list.focus();
            await list.evaluate((el) =>
              el.closest('.saved-folder')!.scrollIntoView({ block: 'center' }),
            );
            await list.press('Shift+Tab');
            await expect(p.locator('#actions-a')).toBeFocused();
            await p.keyboard.press('Tab');
            await expect(list).toBeFocused();
            const placement = () =>
              top.evaluate((el) => {
                const viewport = el.nextElementSibling;
                if (!viewport) throw new Error('Missing folder list');
                const b = el.getBoundingClientRect(),
                  r = viewport.getBoundingClientRect();
                const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
                return {
                  x: b.x,
                  y: b.y,
                  w: b.width,
                  h: b.height,
                  inside: viewport.contains(hit),
                  clear: b.right <= r.left + viewport.clientWidth + 0.5,
                  bottom: Math.round(r.bottom - b.bottom),
                  right: Math.round(r.right - b.right),
                  circle: parseFloat(getComputedStyle(el, '::before').width),
                  motion: getComputedStyle(el).transitionDuration,
                };
              });
            const before = await placement();
            expect(before.inside).toBe(true);
            await list.evaluate((el) => {
              el.scrollTop = 24;
            });
            await expect(list).toHaveClass(/scrolling/);
            await expect(top).toBeHidden();
            await list.evaluate((el) => {
              el.scrollTop = 52;
            });
            await expect(top).toBeVisible();
            await expect(top).toHaveAccessibleName(rows === 10 ? 'Back to top' : '先頭に戻る');
            const shown = await placement();
            expect(shown).toMatchObject({
              x: before.x,
              y: before.y,
              w: 44,
              h: 44,
              inside: false,
              clear: true,
              bottom: 3,
              right: 14,
              circle: 34,
              motion: '0s',
            });
            await list.press('Shift+Tab');
            await expect(top).toBeFocused();
            await list.evaluate((el) => {
              el.scrollTop = 0;
            });
            await expect(list).toBeFocused();
            await expect(top).toBeHidden();
            await list.press('End');
            await expect(top).toBeVisible();
            await expect(last).toBeInViewport({ ratio: 0.99 });
            const chevron = await boundingBox(last.locator('.folder-chevron'));
            expect(chevron.x + chevron.width).toBeLessThanOrEqual((await boundingBox(top)).x);
            const title = await boundingBox(label);
            expect(title.width).toBeCloseTo(titleWidth, 1);
            expect(title.x + title.width).toBeLessThan(chevron.x);
            const parentScroll = await list.evaluate((el) => el.scrollTop);
            if (p === touch) await last.tap();
            else await last.locator('.folder-chevron').click();
            await expect(p.locator('#expanded-link-page-l700')).toBeVisible();
            await expect(p.locator('#expanded-folder')).toHaveCSS('transition-duration', '0s');
            await p.locator('#expanded-link-page-l715').click({ modifiers: ['Control'] });
            await expect
              .poll(() => p.evaluate(() => window.fixture.calls))
              .toEqual(['https://example.org/715']);
            await p.keyboard.press('Escape');
            await expect(last).toBeFocused();
            expect(await list.evaluate((el) => el.scrollTop)).toBe(parentScroll);
            await expect(top).toBeVisible();
            const end = list.locator('a').last();
            await expect(end).toBeInViewport({ ratio: 0.99 });
            const text = await boundingBox(end.locator('.item-main'));
            expect(text.x + text.width).toBeLessThan((await boundingBox(top)).x);
            await end.click({ modifiers: ['Control'] });
            await expect
              .poll(() => p.evaluate(() => window.fixture.calls))
              .toEqual(['https://example.org/715', 'https://example.org/18']);
            const y = await p.evaluate(() => scrollY);
            if (p === touch) await top.tap();
            else await top.press('Space');
            await expect(top).toBeHidden();
            await expect(list).toBeFocused();
            expect(await p.evaluate(() => scrollY)).toBe(y);
            await expect(p.locator('#expanded-folder')).toHaveCount(0);
            expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
          }
        },
      );
      await t.test('Home wins over a pending scrollbar drag', async () => {
        await go('n=20');
        const list = page.locator('#members-a');
        await list.focus();
        await list.evaluate((el) => {
          el.scrollTop = 120;
          el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
          );
          // Chromium can still deliver the last movement from the previous drag.
          el.scrollTop += 40;
        });
        await expect.poll(scroll).toBe(0);
      });
      await t.test(
        'normal motion releases the top button immediately and expands only on pointer input',
        async () => {
          await using p = await open();
          await p.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
          await go('floating&n=20', 1440, 1000, p);
          const list = p.locator('#members-a');
          const top = p.locator('#top-a');
          await list.press('End');
          await expect(top).toBeVisible();
          await expect(top).toHaveCSS('opacity', '1');
          expect(await top.evaluate((el) => getComputedStyle(el).transitionDuration)).toContain(
            '0.15s',
          );
          expect(
            await top.evaluate((el: HTMLElement) => {
              el.click();
              return [el.inert, getComputedStyle(el).pointerEvents, document.activeElement?.id];
            }),
          ).toEqual([true, 'none', 'members-a']);
          await expect(top).toBeHidden();
          const heading = p.locator('#heading-a');
          const view = p.locator('#expanded-folder');
          await heading.click();
          await expect(view).toHaveCSS('transition-property', 'transform');
          const overview = p.locator('#newtab');
          await expect(overview).toHaveCSS('filter', 'blur(3px)');
          await expect(p.locator('.folder-overlay')).toHaveCSS('backdrop-filter', 'none');
          await p.keyboard.press('Escape');
          await expect(overview).toHaveCSS('filter', 'none');
          await heading.press('Enter');
          await expect(view).toHaveCSS('transition-duration', '0s');
        },
      );
      await t.test(
        'fixed rows and independent scrolling while a nested folder is open',
        async () => {
          for (const width of [360, 1440]) {
            await go('grid&n=20&limit=5', width, 900);
            const original = await boxes();
            expect(original.length).toBe(4);
            expect(new Set(original.map((r) => r[3])).size).toBe(1);
            expect(new Set(original.map((r) => r[0])).size).toBe(width === 1440 ? 3 : 1);
            expect(original[3][0]).toBe(original[0][0]);
            expect(original[3][1]).toBeGreaterThan(original[0][1]);
            const list = page.locator('#members-card0');
            const top = page.locator('#top-card0');
            const other = page.locator('#members-a');
            const header = page.locator('#heading-card0');
            const childRow = page.locator('#child-nested');
            await expect(header.locator('.count')).toHaveText('7 件');
            await expect(page.locator('#page-count-card1')).toHaveText('0 件');
            await expect(page.locator('#page-count-card2')).toHaveText('1 件');
            expect((await boundingBox(childRow)).height).toBeCloseTo(
              (await boundingBox(list.locator('a').first())).height,
              2,
            );
            await expect(top).toBeHidden();
            await list.focus();
            await list.evaluate((el) =>
              el.closest('.saved-folder')!.scrollIntoView({ block: 'center' }),
            );
            await other.evaluate((el) => {
              el.scrollTop = 162;
            });
            await expect(page.locator('#top-a')).toBeVisible();
            await expect(top).toBeHidden();
            const dimensions = () =>
              header.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetLeft, el.offsetTop]);
            const before = await dimensions();
            await list.evaluate((el) => {
              el.scrollTop = 54;
            });
            await expect(top).toBeVisible();
            expect(await dimensions()).toEqual(before);
            const windowY = await page.evaluate(() => window.scrollY);
            await childRow.press('Enter');
            await expect(page.locator('#heading-expanded')).toHaveText('深い階層');
            const expanded = page.locator('#members-expanded');
            await expanded.press('End');
            await expect(expanded.locator('a').last()).toBeInViewport();
            await expect(page.locator('#back-expanded')).toBeVisible();
            await expect(header).toContainText('参考資料 0');
            await page.keyboard.press('Escape');
            expect(await page.evaluate(() => window.scrollY)).toBe(windowY);
            expect(await other.evaluate((el) => el.scrollTop)).toBe(162);
            await expect(childRow).toBeFocused();
            expect(await list.evaluate((el) => el.scrollTop)).toBe(54);
            await expect(top).toBeVisible();
            const beforeClick = await page.evaluate(() => window.scrollY);
            await top.click();
            expect(await page.evaluate(() => window.scrollY)).toBe(beforeClick);
            await expect(list).toBeFocused();
            await expect(top).toBeHidden();
            expect(await dimensions()).toEqual(before);
            expect(await boxes()).toEqual(original);
            await expect(page.locator('#top-a')).toBeVisible();
          }
        },
      );
      await t.test(
        '1. long and short cards keep their dimensions and return to the visible origin',
        async () => {
          for (const width of [360, 700, 701, 1440]) {
            await go('n=40', width, 700);

            await child.focus();
            await expect(child).toBeInViewport({ ratio: 0.98 });
            const top = await scroll();
            expect(top).toBeGreaterThan(0);
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
                ),
            );
            const before = await boxes();
            if (width === 360) await capture(page, 'narrow-before');
            await child.press('Enter');
            await expect(page.locator('#back-expanded')).toBeInViewport({ ratio: 0.98 });
            await expect(page.locator('#expanded-link-page-l5000')).toBeInViewport({ ratio: 0.98 });
            if (width === 360) await capture(page, 'narrow-after');
            expect(await boxes()).toEqual(before);
            await page.keyboard.press('Escape');
            await expect(child).toBeFocused();
            await expect(child).toBeInViewport({ ratio: 0.98 });
            expect(await scroll()).toBeCloseTo(top, 0);
          }
          await go('n=0');
          const before = await boxes();
          await child.click();
          await expect(page.locator('#expanded-link-page-l5000')).toBeVisible();
          expect(await boxes()).toEqual(before);
        },
      );
      await t.test(
        'resync keeps the search focused when an expanded subfolder disappears',
        async () => {
          await go('n=4');
          await child.click();
          await expect(page.locator('.expanded-close')).toBeFocused();
          const input = page.locator('#folder-search');
          await input.focus();
          await page.evaluate(() => {
            window.fixture.root.children.pop();
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await expect(page.locator('#heading-expanded')).toHaveText('調査資料');
          await expect(page.locator('#back-expanded')).toHaveCount(0);
          await expect(page.locator('#members-a li')).toHaveCount(4);
          await expect(input).toBeFocused();
        },
      );
      await t.test(
        'only the latest bookmark read can unlock bulk opening after removals',
        async () => {
          await go('n=3');
          await actions.click();
          await expect(bulk).toBeEnabled();
          await bulk.focus();
          await page.evaluate(holdBookmarkReads);
          await page.evaluate(() => {
            window.fixture.root.children.shift();
            window.fixture.refresh();
            // Trigger a click before Preact has painted the disabled state.
            document.getElementById('open-all-a')!.click();
          });
          await page.waitForFunction(() => window.releaseReads.length === 1);
          await expect(bulk).toBeDisabled();
          await expect(bulk).toBeFocused();
          await page.keyboard.press('Enter');
          expect(await calls()).toEqual([]);
          await page.evaluate(() => {
            window.fixture.root.children.shift();
            window.fixture.refresh();
          });
          await page.waitForFunction(() => window.releaseReads.length === 2);
          await page.evaluate(() => window.releaseReads[0]());
          await expect(bulk).toBeDisabled();
          await expect(page.locator('#page-count-a')).toHaveText('4 件');
          await page.evaluate(() => window.releaseReads[1]());
          await expect(bulk).toBeEnabled();
          await expect(bulk).toBeFocused();
          await expect(page.locator('#page-count-a')).toHaveText('2 件');
          await bulk.click();
          expect(await calls()).toEqual(['https://example.org/2']);
        },
      );
      await t.test(
        'resync cancels a confirmation only when its selected links change',
        async () => {
          await go('floating&n=4');
          await child.click();
          await openFolderLinks(page, 'expanded');
          await expect(dialog).toBeVisible();
          await page.evaluate(() => {
            window.fixture.root.title = 'Updated';
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await expect(page.locator('#path-a')).toContainText('Updated');
          await expect(dialog).toBeVisible();
          await page.evaluate(() => {
            const nested = window.fixture.root.children.find((node) => node.children);
            if (!nested?.children) throw Error('Missing child');
            nested.children[0].url = 'https://example.org/changed';
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await expect(dialog).toHaveCount(0);
          await expect(page.locator('#actions-expanded')).toBeFocused();
          await page.keyboard.press('Escape');
          await checkBulk(true);
          expect(await calls()).toHaveLength(0);
        },
      );
      await t.test(
        '2. confirmation, bounded batches, cancellation, stale jobs and partial failures',
        async () => {
          // Keep virtual time local to completed batches. Cancellation still uses real timers.
          await using batchPage = await open();
          const batchButton = batchPage.locator('#open-all-a');
          const confirmation = batchPage.locator('#bulk-dialog');
          const opened = () => batchPage.evaluate(() => window.fixture.calls);
          await batchPage.clock.install();
          for (const n of [9, 10, 50, 51, 1284]) {
            await go('n=' + n, 1440, 850, batchPage);
            await batchPage.locator('#actions-a').click();
            await batchButton.evaluate((el: HTMLButtonElement) => {
              el.click();
              el.click();
            });
            if (n >= 10) {
              await expect(confirmation).toBeVisible();
              await expect(batchPage.locator('#cancel-bulk')).toBeFocused();
              expect(await opened()).toHaveLength(0);
              await expect(confirmation).toContainText('調査資料');
              await expect(confirmation).toContainText(String(n));
              if (n > 50) await expect(confirmation).toContainText('1〜50');
              if (n === 1284) await capture(batchPage, 'confirm');
              await batchPage.keyboard.press('Enter');
              await expect(confirmation).toBeHidden();
              expect(await opened()).toHaveLength(0);
              await openFolderLinks(batchPage, 'a');
              await batchPage.locator('#confirm-bulk').click();
            } else await expect(confirmation).toBeHidden();
            // Ten groups at most, with a 15 ms API delay and 80 ms between groups.
            await batchPage.clock.runFor(1000);
            await checkBulk(true, batchPage);
            expect(await opened()).toEqual(
              Array.from({ length: Math.min(n, 50) }, (_, i) => 'https://example.org/' + i),
            );
            expect(await batchPage.evaluate(() => window.fixture.peak)).toBeLessThanOrEqual(5);
          }
          await go('n=51');
          await openFolderLinks(page, 'a');
          await refresh();
          await expect(dialog).toBeHidden();
          expect(await calls()).toHaveLength(0);
          await openFolderLinks(page, 'a');
          await page.locator('#confirm-bulk').click();
          await page.locator('#stop-bulk').click();
          await checkBulk(true);
          expect((await calls()).length).toBeLessThan(50);
          const beforeDismiss = await calls();
          await openFolderLinks(page, 'a');
          await expect(page.locator('#cancel-bulk')).toBeFocused();
          // A drag out of the dialog must not count as a click on its backdrop.
          await page.locator('#bulk-description').hover();
          await page.mouse.down();
          await page.mouse.move(2, 2);
          await page.mouse.up();
          await expect(dialog).toBeVisible();
          await page.mouse.click(2, 2);
          await expect(dialog).toBeHidden();
          await checkBulk(true);
          expect(await calls()).toEqual(beforeDismiss);
          await go('n=50');
          await openFolderLinks(page, 'a');
          await page.locator('#confirm-bulk').click();
          await actions.click();
          await expect(bulk).toBeDisabled();
          await page.evaluate(() => {
            document.getElementById('members-a')!.scrollTop = 90;
            document.getElementById('open-all-a')!.click();
            window.fixture.refresh();
          });
          await expect(bulk).toBeEnabled();
          expect((await calls()).length).toBeLessThan(50);
          await go('n=9');
          await page.evaluate(() => {
            window.fixture.failedURL = 'https://example.org/3';
          });
          await openFolderLinks(page, 'a');
          await expect(page.locator('.toast-message').first()).toContainText('失敗 1件');
        },
      );
      await t.test(
        'translates bulk progress and results without stopping the next batch',
        async () => {
          await go('n=6&english');
          await page.evaluate(() => {
            const first = Promise.withResolvers<void>();
            window.finishBatch = first.resolve;
            window.browser.tabs.create = ({ url }) => {
              window.fixture.calls.push(url);
              return first.promise;
            };
          });
          await openFolderLinks(page, 'a');
          const progress = page.locator('#bulk-count');
          await expect(progress).toHaveText('Opening links · 0 / 6');
          expect(await calls()).toHaveLength(5);
          await changeSetting(page, 'ui-language', 'ja');
          await expect(progress).toHaveText('リンクを開いています · 0 / 6');
          await page.evaluate(() => window.finishBatch());
          await checkBulk(true);
          expect(await calls()).toHaveLength(6);
          const summary = page.locator('.toast-message').first();
          await expect(summary).toHaveText('6件のタブを開きました');
          await changeSetting(page, 'ui-language', 'en');
          await expect(summary).toHaveText('Opened 6 tabs');
          await openFolderLinks(page, 'card1');
          await expect(summary).toHaveText('Opened 1 tab');
        },
      );
      await t.test('3. reordered focus stays visible and external focus is respected', async () => {
        await go('n=40');

        await child.focus();
        await page.evaluate(() => {
          const a = window.fixture.root.children;
          a.unshift(a.pop()!);
        });
        await refresh();
        await expect(child).toBeFocused();
        await expect(child).toBeInViewport({ ratio: 0.98 });
        expect(await scroll()).toBeLessThan(10);
        await page.locator('#open-settings').focus();
        await refresh();
        await expect(page.locator('#open-settings')).toBeFocused();
      });
      await t.test(
        '4. blank and whitespace-only names have localized accessible names',
        async () => {
          await go('names');
          await expect(page.locator('#heading-a')).toHaveAccessibleName('名前のないフォルダー');
          await expect(page.locator('#child-white')).toHaveAccessibleName('名前のないフォルダー');
          await changeSetting(page, 'ui-language', 'en');
          await expect(page.locator('#child-white')).toHaveAccessibleName('Unnamed folder');
          await expect(page.locator('#child-white')).toHaveAttribute('aria-haspopup', 'dialog');
          await page.locator('#child-white').press('Space');
          await expect(page.locator('#expanded-folder')).toHaveAccessibleName('Unnamed folder');
          await expect(page.locator('#path-a')).toContainText('Unnamed folder');
        },
      );
      await t.test(
        '5. touch users can distinguish suffixes and inspect the full path',
        async () => {
          await using p = await open(true);
          await go('names&limit=5', 320, 760, p);
          await expect(p.locator('#child-osaka .folder-suffix')).toContainText('大阪');
          await p.tap('#child-child');
          await capture(p, 'touch');
          expect(
            await p.locator('#heading-expanded').evaluate((el) => el.clientWidth),
          ).toBeGreaterThan(50);
          await p.tap('#actions-expanded');
          await expect(p.locator('#folder-options-expanded p')).toContainText(
            'バー / 名前のないフォルダー / 関西',
          );
          await expect(p.locator('#folder-options-expanded p')).toContainText('京都');
          await capture(p, 'path');
          await p.tap('#actions-expanded');
          await p.tap('.expanded-close');
          await expect(p.locator('#child-child')).toBeFocused();
          await p.locator('#members-a').tap({ position: { x: 24, y: 210 } });
          await expect(p.locator('#expanded-folder')).toHaveAccessibleName('名前のないフォルダー');
          await p.tap('.expanded-close');
          await expect(p.locator('#heading-a')).toBeFocused();
        },
      );
      await t.test(
        '6. large folders keep a bounded window, focus and search across refreshes',
        async () => {
          await go('n=1284');
          const list = page.locator('#members-a');
          const rows = list.locator('li');
          const first = page.locator('#link-page-l0');
          await expect(rows.first()).toHaveAttribute('aria-setsize', '1285');
          await expect(list).not.toHaveAttribute('aria-busy', 'true');
          expect(await page.evaluate(() => window.firstBatch)).toBeLessThanOrEqual(20);
          await expect(page.locator('#link-page-l1234')).toHaveCount(0);
          const input = page.locator('#search-input');
          await input.fill('資料 1234');
          await expect(page.locator('#search-results-list .item-title').first()).toHaveText(
            '資料 1234',
          );
          await input.press('Escape');
          await first.focus();
          await page.evaluate(() => {
            document.getElementById('members-a')!.scrollTop = 24000;
            window.other = document.getElementById('heading-card0');
            window.fixture.root.title = '更新';
          });
          await expect(page.locator('#link-page-l600')).toBeInViewport({ ratio: 0.98 });
          await refresh();
          await expect(page.locator('#heading-a')).toContainText('更新');
          await expect(first).toBeFocused();
          expect(await scroll()).toBe(24000);
          expect(await rows.count()).toBeLessThan(25);
          expect(
            await page.evaluate(() => window.other === document.getElementById('heading-card0')),
          ).toBe(true);
          await page.keyboard.press('Tab');
          await expect(page.locator('#link-page-l1')).toBeFocused();
          await expect(page.locator('#link-page-l1')).toBeInViewport({ ratio: 0.98 });
          await page.locator('#heading-card0').press('Shift+Tab');
          await expect(child).toBeFocused();
          await child.press('Enter');
          await expect(page.locator('#expanded-link-page-l5000')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(child).toBeFocused();
          await expect(child).toBeInViewport({ ratio: 0.98 });
          await child.press('Shift+Tab');
          await expect(page.locator('#link-page-l1283')).toBeFocused();
        },
      );
      await t.test('three fixed columns have faint dividers unless empty', async () => {
        await go('n=14', 1600, 1000);
        const heading = page.locator('#heading-a');
        const view = page.locator('#expanded-folder');
        const grid = page.locator('#members-expanded');
        const search = page.locator('#folder-search');
        for (const urls of [false, true]) {
          if (urls) {
            await page.locator('#open-settings').click();
            await page.locator('#show-urls').check();
            await page.locator('#close-settings').click();
          }
          await heading.click();
          const bounds = await boundingBox(view);
          expect(bounds.width).toBe(768);
          expect(bounds.height).toBe(488);
          await expect(grid).toHaveAttribute('data-columns', '3');
          const row = grid.locator('.item-row').first();
          const original = page.locator('#members-a .item-row').first();
          const height = (await boundingBox(original)).height;
          expect((await boundingBox(row)).height).toBe(height);
          const step =
            height + (await grid.evaluate((el) => parseFloat(getComputedStyle(el).rowGap)));
          expect((await boundingBox(grid)).height % step).toBe(0);
          await expect(row.locator('.item-url')).toBeVisible({ visible: urls });
          const dividers = await grid.evaluate((el) => getComputedStyle(el).backgroundImage);
          expect(dividers.match(/linear-gradient/g)).toHaveLength(2);
          const field = await boundingBox(search);
          await search.fill('京都');
          await expect(grid.locator('.item-row')).toHaveCount(1);
          await expect(grid).toHaveCSS('background-image', dividers);
          expect(await boundingBox(view)).toEqual(bounds);
          await search.fill('missing');
          expect(await boundingBox(search)).toEqual(field);
          expect(await boundingBox(view)).toEqual(bounds);
          await expect(grid.locator('.saved-members-empty')).toBeInViewport();
          await expect(grid).toHaveCSS('background-image', 'none');
          await search.fill('');
          expect(await boundingBox(view)).toEqual(bounds);
          await page.locator('#expanded-child-child').click();
          await expect(grid.locator('.item-row')).toHaveCount(1);
          await expect(grid).toHaveAttribute('data-columns', '3');
          await expect(grid).toHaveCSS('background-image', dividers);
          expect(await boundingBox(view)).toEqual(bounds);
          await page.mouse.click(5, 5);
          await expect(heading).toBeFocused();
        }
      });
      await t.test(
        'normal scrolling keeps a full last page and tracks the nearest dot',
        async () => {
          await using p = await open();
          await go('n=63&limit=5', 1440, 800, p);
          await p.locator('#heading-a').click();
          const view = await boundingBox(p.locator('#expanded-folder'));
          const list = p.locator('#members-expanded');
          const pager = p.getByRole('navigation', { name: 'ページ切り替え' });
          const dots = pager.getByRole('button');
          await expect(dots).toHaveCount(3);
          expect((await boundingBox(pager)).y).toBeGreaterThan(view.y + view.height);
          const height = await list.evaluate((el) => el.clientHeight);
          await expect(list).toHaveJSProperty('scrollHeight', 3 * height);
          await dots.last().click();
          await expect(list).toHaveJSProperty('scrollTop', 2 * height);
          await expect(dots.last()).toHaveAttribute('aria-current', 'page');
          await expect(p.locator('#expanded-link-page-l60')).toBeInViewport({ ratio: 0.98 });
          await expect(p.locator('#expanded-link-page-l59')).not.toBeInViewport();
          await list.press('Tab');
          await expect(p.locator('#expanded-link-page-l60')).toBeFocused();
          await expect(list).toHaveJSProperty('scrollTop', 2 * height);
          await list.evaluate((el) => (el.scrollTop = el.clientHeight * 1.25));
          await expect(dots.nth(1)).toHaveAttribute('aria-current', 'page');
          await expect(list).toHaveJSProperty('scrollTop', 1.25 * height);
          await dots.nth(1).press('Enter');
          await expect(list).toHaveJSProperty('scrollTop', height);
          await p.locator('#folder-search').fill('京都');
          await expect(pager).toHaveCount(0);
          expect(await boundingBox(p.locator('#expanded-folder'))).toEqual(view);
          await p.locator('#folder-search').clear();
          await expect(dots.first()).toHaveAttribute('aria-current', 'page');
        },
      );
      await t.test('six or more pages use previous and next buttons', async () => {
        await using p = await open();
        await go('n=150&english', 1440, 800, p);
        await p.locator('#heading-a').click();
        const pager = p.getByRole('navigation', { name: 'Folder pages' });
        const previous = pager.getByRole('button', { name: 'Previous page' });
        const next = pager.getByRole('button', { name: 'Next page' });
        await expect(previous).toBeDisabled();
        await next.click();
        await expect(pager.getByRole('status')).toHaveText('Page 2 of 6');
        await p.locator('#members-expanded').press('End');
        await expect(next).toBeDisabled();
        await previous.press('Enter');
        await expect(pager.getByRole('status')).toHaveText('Page 5 of 6');
        await p.locator('#folder-search').fill('example.org');
        await expect(pager.getByRole('button')).toHaveCount(5);
        await expect(pager.getByRole('button', { name: 'Page 1 of 5' })).toHaveAttribute(
          'aria-current',
          'page',
        );
      });
      await t.test('snapped virtual pages keep keyboard focus in view after a jump', async () => {
        await using p = await open();
        await go('n=1284', 1440, 800, p);
        await changeSetting(p, 'folder-scroll', 'snap');
        await p.locator('#heading-a').press('Enter');
        const list = p.locator('#members-expanded');
        await list.press('End');
        await expect(p.locator('#expanded-child-child')).toBeInViewport();
        // A scrollbar drag can land on a page that has no mounted rows yet.
        await list.evaluate((el) => (el.scrollTop = 20 * el.clientHeight));
        const first = p.locator('#expanded-link-page-l600');
        await expect(first).toBeInViewport({ ratio: 0.98 });
        expect(await list.locator('li').count()).toBeLessThan(90);
        await p.keyboard.press('Tab');
        await expect(first).toBeFocused();
        const last = p.locator('#expanded-link-page-l629');
        await last.focus();
        await p.setViewportSize({ width: 754, height: 667 });
        await expect(list).toHaveAttribute('data-columns', '2');
        await expect(last).toBeFocused();
        await expect(last).toBeInViewport({ ratio: 0.98 });
        await p.locator('#folder-search').fill('example.org/12');
        await expect(list).toHaveJSProperty('scrollTop', 0);
      });
      await t.test(
        'changing URL visibility and snapping together keeps the bookmark in view',
        async () => {
          await using context = await browser.newContext({ reducedMotion: 'reduce' });
          await serveBuild(context, engine);
          const p = await context.newPage();
          await initDemo(p, seed);
          await go('n=1284', 1320, 675, p);
          const other = await context.newPage();
          await initDemo(other, () => {});
          await other.goto('http://localhost/newtab.html');
          await other.locator('#open-settings').click();
          await other.locator('#style-relaxed').click();
          await other.locator('#show-urls').click();
          await expect(p.locator('html')).toHaveClass(/show-urls/);
          await p.locator('#heading-a').click();
          const grid = p.locator('#members-expanded');
          // With URLs visible, each page has seven rows in three columns.
          await grid.evaluate((el) => (el.scrollTop = 28 * el.clientHeight));
          const anchor = p.locator('#expanded-link-page-l588');
          await expect(anchor).toBeInViewport({ ratio: 0.98 });
          await other.evaluate(() => {
            document.querySelector<HTMLInputElement>('#show-urls')!.click();
            document.querySelector<HTMLInputElement>('#style-compact')!.click();
          });
          await expect(p.locator('html')).not.toHaveClass(/show-urls/);
          await expect(grid).toHaveAttribute('data-snap', '');
          await expect(anchor).toBeInViewport({ ratio: 0.98 });
        },
      );
      await t.test('changing URL visibility keeps the virtual row in place', async () => {
        await go('n=1284&limit=5', 1320, 675);
        await page.locator('#heading-a').click();
        const anchor = page.locator('#expanded-link-page-l600');
        const grid = page.locator('#members-expanded');
        const toggleUrls = (show: boolean) =>
          page.evaluate((enabled) => {
            const key = 'clean-new-tab:show-urls';
            localStorage.setItem(key, String(enabled));
            window.dispatchEvent(new StorageEvent('storage', { key }));
          }, show);
        await toggleUrls(false);
        await grid.evaluate((el) => {
          // Exercise the virtualizer when the row size changes without a list resize.
          el.style.height = '240px';
          el.scrollTop = 200 * 40;
        });
        await expect(anchor).toBeInViewport({ ratio: 0.98 });
        await toggleUrls(true);
        await expect(anchor.locator('.item-url')).toBeInViewport({ ratio: 0.98 });
        await grid.press('End');
        const last = page.locator('#expanded-child-child');
        await expect(last).toBeInViewport({ ratio: 0.98 });
        await toggleUrls(false);
        await expect(last).toBeInViewport({ ratio: 0.98 });
      });
      await t.test(
        'expanded bulk opening follows the local filter and keeps confirmation inside the view',
        async () => {
          await go('n=134');
          await page.locator('#heading-a').click();
          const options = page.locator('#actions-expanded');
          const openLinks = page.locator('#open-all-expanded');
          const query = page.locator('#folder-search');
          await query.fill('資料 EXAMPLE.ORG/12');
          await options.press('Enter');
          await page.keyboard.press('Tab');
          await expect(openLinks).toBeFocused();
          await expect(openLinks).toHaveText('検索結果のリンクを開く（11件）');
          await openLinks.press('Enter');
          await expect(dialog).toContainText('検索に一致したリンク11件');
          await page.evaluate(() => {
            window.fixture.root.title = '更新後';
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await expect(page.locator('#heading-expanded')).toHaveText('更新後');
          await expect(page.locator('#cancel-bulk')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(options).toBeFocused();
          await expect(query).toHaveValue('資料 EXAMPLE.ORG/12');
          expect(await calls()).toHaveLength(0);
          await query.fill('資料 EXAMPLE.ORG/133');
          await openFolderLinks(page, 'expanded');
          await expect.poll(calls).toEqual(['https://example.org/133']);
          await query.fill('京都');
          await options.click();
          await expect(openLinks).toBeDisabled();
          await page.keyboard.press('Escape');
          await page.locator('#expanded-child-child').click();
          await openFolderLinks(page, 'expanded');
          await expect.poll(calls).toEqual(['https://example.org/133', 'https://example.org/5000']);
        },
      );
      await t.test(
        'expanded folders virtualize whole rows and restore both scroll positions',
        async () => {
          await go('n=1284&limit=5', 1440, 800);
          const heading = page.locator('#heading-a');
          const grid = page.locator('#members-expanded');
          await page.locator('#members-a').evaluate((el) => {
            el.scrollTop = 2400;
          });
          await heading.focus();
          const y = await page.evaluate(() => scrollY);
          const cards = await boundingBox(page.locator('#saved-list'));
          await heading.press('Enter');
          const view = page.locator('#expanded-folder');
          const bounds = await boundingBox(view);
          expect(bounds.height).toBe(488);
          expect(bounds.width).toBe(768);
          expect(bounds.x + bounds.width / 2).toBeCloseTo(cards.x + cards.width / 2);
          const overview = page.getByRole('button', { name: '一覧に戻る' });
          await expect(overview).toBeFocused();
          await expect(page.locator('#newtab')).toHaveJSProperty('inert', true);
          await expect(page.getByRole('main')).toHaveCount(1);
          await expect(page.getByRole('dialog', { name: '調査資料', exact: true })).toBeVisible();
          await expect(grid.locator('li').first()).toHaveAttribute('aria-setsize', '1285');
          await expect(page.locator('#expanded-link-page-l29')).toBeInViewport({ ratio: 0.98 });
          await expect(page.locator('#expanded-link-page-l30')).not.toBeInViewport();
          // Resize before the browser delivers the pending scroll event.
          const gap = await grid.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
            el.style.height = el.clientHeight - el.firstElementChild!.clientHeight + 'px';
            window.dispatchEvent(new Event('resize'));
            const remaining = el.scrollHeight - el.clientHeight - el.scrollTop;
            el.style.removeProperty('height');
            window.dispatchEvent(new Event('resize'));
            return remaining;
          });
          expect(gap).toBe(0);
          await grid.evaluate((el) => {
            el.scrollTop =
              200 * (el.firstElementChild!.clientHeight + parseFloat(getComputedStyle(el).rowGap));
          });
          const checkReflow = async (anchor: Locator) => {
            for (const [width, height, columns] of [
              [1440, 800, 3],
              [900, 800, 3],
              [800, 800, 2],
              [320, 800, 1],
              [568, 320, 1],
              [1440, 800, 3],
            ]) {
              await page.setViewportSize({ width, height });
              await expect
                .poll(() =>
                  grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
                )
                .toBe(columns);
              await expect(anchor).toBeInViewport({ ratio: 0.98 });
              expect(await grid.locator('li').count()).toBeLessThan(90);
              for (const region of [grid, view])
                expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
            }
          };
          await checkReflow(page.locator('#expanded-link-page-l600'));
          await grid.press('End');
          const last = page.locator('#expanded-child-child');
          // Stacking the search field reduces the list height before the resize event.
          await checkReflow(last);
          const offset = await grid.evaluate((el) => el.scrollTop);
          await last.press('Enter');
          await expect(page.locator('#back-expanded')).toBeFocused();
          expect(await boundingBox(view)).toEqual(bounds);
          await page.keyboard.press('ArrowLeft');
          await expect(last).toBeFocused();
          expect(await grid.evaluate((el) => el.scrollTop)).toBe(offset);
          await last.press('Shift+Tab');
          await expect(page.locator('#expanded-link-page-l1283')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(heading).toBeFocused();
          expect(await scroll()).toBe(2400);
          expect(await page.evaluate(() => scrollY)).toBe(y);
        },
      );
      await t.test(
        'breadcrumbs restore the chosen ancestor and Escape dismisses the path menu first',
        async () => {
          await go('breadcrumbs&n=1284');
          await page.locator('#heading-a').click();
          const trail = page.getByRole('navigation', { name: 'フォルダーの場所' });
          const current = trail.getByRole('heading');
          const root = trail.getByRole('button', { name: '調査資料' });
          const more = trail.getByRole('button', { name: 'フォルダーの場所を表示' });
          const grid = page.locator('#members-expanded');
          const input = page.locator('#folder-search');
          const last = page.locator('#expanded-child-child');
          await expect(current).toHaveAttribute('aria-current', 'page');
          await expect(trail.getByRole('button')).toHaveCount(0);
          await input.fill('資料');
          await grid.press('End');
          await expect(last).toBeInViewport({ ratio: 0.98 });
          const offset = await grid.evaluate((el) => el.scrollTop);
          await last.press('Enter');
          await input.fill('地図');
          const maps = page.locator('#expanded-child-maps');
          await maps.press('Enter');
          await page.locator('#expanded-child-routes').press('Enter');
          await expect(trail.getByRole('button')).toHaveText(['調査資料', '資料 京都', '地図']);
          await page.locator('#expanded-child-bus').press('Enter');
          await expect(current).toHaveText('市バス');
          await page.setViewportSize({ width: 320, height: 640 });
          await expect(root).toBeInViewport();
          await expect(current).toBeInViewport();
          await expect(trail.getByRole('button', { name: '路線図' })).toBeInViewport();
          const kyoto = trail.getByRole('button', { name: '資料 京都' });
          await more.press('Enter');
          await page.keyboard.press('Tab');
          await expect(kyoto).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(kyoto).toBeHidden();
          await expect(more).toBeFocused();
          await more.click();
          await kyoto.click();
          await expect(current).toHaveText('資料 京都');
          await expect(input).toHaveValue('地図');
          await expect(maps).toBeFocused();
          await page.setViewportSize({ width: 1440, height: 850 });
          await maps.press('Enter');
          await root.click();
          await expect(input).toHaveValue('資料');
          await expect(last).toBeFocused();
          expect(await grid.evaluate((el) => el.scrollTop)).toBe(offset);
        },
      );
      await t.test(
        'folder search stays local, respects IME and disabled URLs, and follows sync',
        async () => {
          await go('english&n=1284');
          await page.locator('#heading-a').click();
          await page.keyboard.press('/');
          const input = page.getByRole('searchbox', { name: 'Search this folder' });
          const view = page.locator('#expanded-folder');
          const grid = page.locator('#members-expanded');
          await expect(input).toBeFocused();
          await input.fill('資料 EXAMPLE.ORG/1234');
          await expect(view.locator('.count')).toHaveText('1 item');
          await expect(grid.locator('.item-title')).toHaveText('資料 1234');
          await grid.locator('a').click({ modifiers: ['Control'] });
          await expect.poll(calls).toEqual(['https://example.org/1234']);
          await page.keyboard.press('Control+k');
          await expect(input).toBeFocused();
          await input.evaluate((el: HTMLInputElement) => {
            el.value = '資料 1233';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
            );
          });
          await expect
            .poll(calls)
            .toEqual(['https://example.org/1234', 'https://example.org/1233']);
          await input.fill('5000');
          await expect(grid).toHaveText('No matches');
          await input.fill('京都');
          for (const key of ['Escape', 'Enter'])
            await input.dispatchEvent('keydown', { key, isComposing: true });
          await expect(input).toHaveValue('京都');
          await input.press('Enter');
          await expect(grid.locator('.item-title')).toHaveText('資料 5000');
          await view
            .getByRole('navigation', { name: 'Folder path' })
            .getByRole('button', { name: '調査資料' })
            .click();
          await expect(input).toHaveValue('京都');
          await expect(page.locator('#expanded-child-child')).toBeFocused();
          await page.evaluate(() => {
            window.fixture.root.children = [
              { id: 'off', title: '京都', url: 'javascript:alert(1)' },
            ];
          });
          await refresh();
          await expect(grid.locator('a')).toHaveAttribute('aria-disabled', 'true');
          await expect(grid.locator('a')).not.toHaveAttribute('href');
          await grid.locator('a').click({ button: 'middle', force: true });
          await input.press('Control+Enter');
          await view.getByRole('button', { name: 'Back to overview' }).click();
          await expect(page.locator('#heading-a')).toBeFocused();
          await expect(page.locator('#search-input')).toHaveValue('');
          expect(await calls()).toHaveLength(2);
        },
      );
      await t.test('virtual folders restore the last child for each legacy row limit', async () => {
        const list = page.locator('#members-a');
        for (const limit of ['0', '%22all%22']) {
          await go('n=1284&limit=' + limit);
          await expect(page.locator('#saved-limit input:checked')).toHaveValue(
            limit === '0' ? '5' : '10',
          );
          await list.scrollIntoViewIfNeeded();
          await list.press('End');
          await expect(child).toBeInViewport({ ratio: 0.98 });
          await expect(list.locator('li').last()).toHaveAttribute('aria-posinset', '1285');
          const previous = await scroll();
          await child.press('Enter');
          await expect(page.locator('.expanded-close')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(child).toBeFocused();
          await expect(child).toBeInViewport({ ratio: 0.98 });
          expect(await scroll()).toBeCloseTo(previous, 0);
          expect(await list.locator('li').count()).toBeLessThan(25);
        }
      });
      await t.test(
        'short lists skip the virtualizer and a missing chunk leaves all links accessible',
        async () => {
          await using p = await open();
          const requests: string[] = [];
          await p.route('**/chunks/virtual-rows-*.js', (route) => {
            requests.push(route.request().url());
            return route.abort();
          });
          const rows = p.locator('#members-a li');
          await go('n=47', 1366, 780, p);
          await expect(rows).toHaveCount(48);
          expect(requests).toHaveLength(0);
          await go('n=48', 1366, 780, p);
          await expect(rows).toHaveCount(49);
          expect(requests).toHaveLength(1);
          await p.locator('#members-a').press('End');
          await expect(p.locator('#child-child')).toBeInViewport({ ratio: 0.98 });
        },
      );
      await t.test('the virtual window follows URL, touch and row height settings', async () => {
        await using p = await open(true);
        await go('n=300', 720, 860, p);
        const list = p.locator('#members-a');
        const height = () => list.evaluate((el) => el.scrollHeight);
        await expect.poll(height).toBe(301 * 46 + 3);
        await p.locator('#open-settings').click();
        await p.locator('#show-urls').check();
        await p.locator('#close-settings').click();
        await changeSetting(p, 'saved-limit', 3);
        await expect.poll(height).toBe(301 * 52 + 3);
        await list.scrollIntoViewIfNeeded();
        await list.evaluate((el) => {
          el.scrollTop = 200 * 52;
        });
        await expect(p.locator('#link-page-l200')).toBeInViewport({ ratio: 0.98 });
        await list.press('End');
        await expect(p.locator('#child-child')).toBeInViewport({ ratio: 0.98 });
        await list.press('Home');
        await expect(p.locator('#link-page-l0')).toBeInViewport({ ratio: 0.98 });
      });
      await t.test(
        '7. failed refresh warns, prevents stale bulk opening and can recover',
        async () => {
          await go('n=40');
          await page.evaluate(() => {
            window.fixture.fail = true;
          });
          await refresh();
          await expect(page.locator('#bookmark-warning')).toBeVisible();
          await checkBulk(false);
          await expect(page.locator('#page-count-a')).toHaveText('41 件');
          await capture(page, 'warning');
          await page.evaluate(() => {
            window.fixture.fail = false;
            window.fixture.root.title = '復帰';
          });
          await page.evaluate(holdBookmarkReads);
          await page.click('#retry-bookmarks');
          await page.waitForFunction(() => window.releaseReads.length === 1);
          await expect(page.locator('#bookmark-warning')).toBeVisible();
          await expect(page.locator('#retry-bookmarks')).toBeDisabled();
          await checkBulk(false);
          await page.evaluate(() => window.releaseReads[0]());
          await expect(page.locator('#bookmark-warning')).toBeHidden();
          await expect(page.locator('#heading-a')).toContainText('復帰');
          await checkBulk(true);
          await go('failure&n=1');
          await expect(page.locator('.saved-empty-title')).toContainText('読み込めません');
          await page.evaluate(() => {
            window.fixture.fail = false;
          });
          await page.click('#retry-bookmarks');
          await checkBulk(true);
        },
      );

      await t.test(
        '8. view, cancel, retry and permanently remove only the selected source',
        async () => {
          await go('n=1');
          const section = page.locator('#legacy-notice');
          await expect(section).toBeHidden();
          await page.emulateMedia({ colorScheme: 'dark' });
          await go('legacy');
          const rows = page.locator('#legacy-list details');
          await expect(rows).toHaveCount(3);
          await section.locator(':scope > summary').click();
          const first = rows.first();
          await first.locator('summary').click();
          await expect(first.locator('a')).toHaveText('https://example.org/999');
          await first.locator('button').click();
          await expect(page.locator('#cancel-legacy')).toBeFocused();
          await expect(page.locator('#legacy-description')).toContainText('旧資料');
          await expect(page.locator('#legacy-description')).toContainText('拡張機能');
          const confirm = page.locator('#confirm-legacy');
          await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
          await confirm.hover();
          await confirm.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
          expect(await confirm.evaluate(textContrast)).toBeGreaterThanOrEqual(4.5);
          await page.keyboard.press('Enter');
          await expect(rows).toHaveCount(3);
          await page.evaluate(() => {
            window.fixture.deleteFails = true;
          });
          await first.locator('button').click();
          await page.click('#confirm-legacy');
          await expect(page.locator('.toast-message').first()).toContainText('削除できません');
          // The error toast can cover the retry target until its six-second timeout.
          await page.locator('.toast-close-btn').first().press('Enter');
          await expect(page.locator('.toast-message')).toHaveCount(0);
          await expect(rows).toHaveCount(3);
          await page.evaluate(() => {
            window.fixture.deleteFails = false;
          });
          await first.locator('button').click();
          await page.click('#confirm-legacy');
          await expect(rows).toHaveCount(2);
          await page.reload();
          await expect(rows).toHaveCount(2);
          await section.locator(':scope > summary').click();
          const web = rows.filter({ hasText: '旧資料' });
          await web.locator('summary').click();
          await expect(web.locator('a')).toHaveCount(1);
          const reads = await page.evaluate(() => window.fixture.storageReads);
          await expect(web.locator('a')).toHaveText('https://example.org/42');
          await page.setViewportSize({ width: 360, height: 740 });
          await changeSetting(page, 'ui-language', 'en');
          await expect(web.locator('button')).toContainText('Delete this folder');
          expect(await page.evaluate(() => window.fixture.storageReads)).toBe(reads);
          await web.locator('button').click();
          await expect(page.locator('#legacy-description')).toContainText('Local storage');
          await expect(page.locator('#cancel-legacy')).toBeFocused();
          await page.keyboard.press('Escape');
          await changeSetting(page, 'ui-language', 'ja');
          await expect(rows).toHaveCount(2);
          await web.locator('button').click();
          await page.click('#confirm-legacy');
          await expect(rows).toHaveCount(1);
          await first.locator('summary').click();
          await expect(first).toContainText('読み取れない');
          await first.locator('button').click();
          await expect(page.locator('#legacy-description')).toContainText('読み取れない');
          // Closing the next dialog must not reuse the previous "delete" return value.
          await page.mouse.click(2, 2);
          await expect(page.locator('#legacy-dialog')).toBeHidden();
          await expect(rows).toHaveCount(1);
          await first.locator('button').click();
          await page.click('#confirm-legacy');
          await expect(section).toBeHidden();
          await page.reload();
          await expect(section).toBeHidden();
          expect(await page.evaluate(() => window.fixture.store)).toEqual({
            unrelated: 'private',
            'saved-folder-order': ['old'],
          });
          await expect(page.locator('#heading-a')).toBeVisible();
        },
      );
    } finally {
      await browser.close();
    }
  });
}
