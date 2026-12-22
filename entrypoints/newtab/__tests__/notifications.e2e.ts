import test from 'node:test';
import { expect, type Page } from '@playwright/test';
import {
  boundingBox,
  buildSecurity,
  engines,
  initDemo,
  launch,
  serveBuild,
} from './e2e-engines.ts';
import type { Demo, DemoWindow } from '../../../scripts/store-assets/demo.ts';

declare const window: DemoWindow & {
  violations: string[];
  copied: string[];
  opened: string[];
  denyCopy: boolean;
  delayCopy: boolean;
  finishCopy?: () => void;
  releaseFirstFile: () => void;
};

function seed({ api, tree }: Demo) {
  const bar = tree[0].children[0];
  const files = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    title: 'Local ' + id,
    url: 'file:///' + id + '.txt',
  }));
  const plain = { id: 'plain', title: '<b>Example</b>', url: 'data:text/plain,example' };
  bar.children = [
    files[0],
    { id: 'internal', title: 'Settings', url: 'chrome://settings/' },
    plain,
    { id: 'docs', title: '資料', children: [...files, plain] },
    {
      id: 'normal',
      title: 'Sites',
      children: [{ id: 'ok', title: 'Site', url: 'https://example.org' }],
    },
  ];
  window.violations = [];
  document.addEventListener('securitypolicyviolation', (event) =>
    window.violations.push(event.violatedDirective),
  );
  window.copied = [];
  window.opened = [];
  api.tabs.create = api.tabs.update = (target) => {
    if (typeof target === 'number') return;
    window.opened.push(target.url);
    if (target.url.startsWith('file:')) throw new Error('File access denied');
  };
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      async writeText(text: string) {
        const denied = window.denyCopy;
        if (window.delayCopy)
          await new Promise<void>((resolve) => {
            window.finishCopy = resolve;
          });
        if (denied) throw new Error('Clipboard access denied');
        window.copied.push(text);
      },
    },
  });
}

const chunk = '**/chunks/notifications-*.js';

for (const engine of engines) {
  void test(engine.name() + ' Sonner notifications', async (t) => {
    const browser = await launch(engine);
    t.after(() => browser.close());
    async function run(check: (page: Page) => Promise<void>) {
      const page = await browser.newPage({
        locale: 'ja',
        reducedMotion: 'reduce',
        viewport: { width: 860, height: 640 },
      });
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await serveBuild(page, engine);
      await initDemo(page, seed);
      try {
        await page.goto('http://localhost/newtab.html');
        await expect(page.locator('#link-page-a')).toBeVisible();
        await check(page);
        expect(errors).toEqual([]);
        expect(await page.evaluate(() => window.violations)).toEqual([]);
      } finally {
        await page.close();
      }
    }

    await t.test(
      'ships only local scripts and needs no host or clipboard permissions',
      async () => {
        const { csp, permissions, hosts } = await buildSecurity(engine);
        expect(hosts).toEqual([]);
        const expected = ['tabs', 'storage', 'bookmarks', 'history', 'sessions', 'topSites'];
        if (engine.name() === 'chromium') expected.push('favicon');
        expect(new Set(permissions)).toEqual(new Set(expected));
        expect(csp.split('; ')).toEqual(
          expect.arrayContaining([
            "default-src 'none'",
            "script-src 'self'",
            "object-src 'none'",
            "connect-src 'none'",
            "img-src 'self' data:",
          ]),
        );
        expect(csp).not.toContain("'unsafe-inline'");
        expect(csp).not.toContain("'unsafe-eval'");
      },
    );

    await t.test(
      'keeps links inert for unsupported schemes and routes file modifiers through the extension',
      () =>
        run(async (page) => {
          const blocked = page.locator('#link-page-plain, .bm-pill[aria-disabled=true]');
          await expect(blocked).toHaveCount(2);
          await expect(blocked.locator('b')).toHaveCount(0);
          expect(
            await blocked.evaluateAll((els) => els.every((el) => !el.hasAttribute('href'))),
          ).toBe(true);
          const file = page.locator('.bm-pill').first();
          await file.click({ modifiers: ['Shift'] });
          await file.click({ modifiers: ['Alt'] });
          await expect(page.locator('.toast-url')).toHaveText('file:///a.txt');
          expect(await page.evaluate(() => window.opened)).toEqual([
            'file:///a.txt',
            'file:///a.txt',
          ]);
          const internal = page.locator('.bm-pill').nth(1);
          expect(
            await internal.evaluate((el) =>
              el.dispatchEvent(new MouseEvent('click', { shiftKey: true, cancelable: true })),
            ),
          ).toBe(true);
          const search = page.locator('#search-input');
          await search.fill('example');
          await expect(page.locator('#search-results-list .item-title')).toHaveText(['Site']);
          await search.press('Enter');
          await expect
            .poll(() => page.evaluate(() => window.opened.at(-1)))
            .toBe('https://example.org');
        }),
    );

    await t.test('loads once on demand and honors dismissals during a delayed import', () =>
      run(async (page) => {
        const release = Promise.withResolvers<void>();
        let loads = 0;
        await page.route(chunk, async (route) => {
          loads++;
          await release.promise;
          await route.fallback();
        });
        await page.locator('#link-page-a').click();
        try {
          await expect.poll(() => loads).toBe(1);
          await page.locator('#link-page-b').click();
          await page.keyboard.press('Escape');
        } finally {
          release.resolve();
        }
        await expect(page.locator('.toast-url')).toHaveText('file:///a.txt');
        await page.locator('#link-page-a').click();
        await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
        expect(loads).toBe(1);
        await page.locator('#link-page-ok').click();
        await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
      }),
    );

    await t.test('preserves arrow navigation in the manual copy field during search', () =>
      run(async (page) => {
        await page.evaluate(() => {
          window.denyCopy = true;
        });
        await page.locator('#open-all-docs').click();
        await page.locator('.toast-message').first().hover();
        await page.locator('.toast-action-btn').press('Enter');
        const source = page.locator('.toast-copy-source');
        await expect(source).toBeVisible();
        const input = page.locator('#search-input');
        await input.fill('https://');
        await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-0');
        await source.focus();
        await source.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 0));
        await page.keyboard.press('ArrowDown');
        await expect(source).toBeFocused();
        expect(
          await source.evaluate((field: HTMLTextAreaElement) => field.selectionStart),
        ).toBeGreaterThan(0);
        await expect(input).toHaveAttribute('aria-activedescendant', 'search-option-0');
      }),
    );

    await t.test(
      'reports denial, keeps the latest copy result, and updates language in place',
      () =>
        run(async (page) => {
          await page.locator('#link-page-a').click();
          const copy = page.locator('.toast-action-btn');
          await expect(copy).toHaveAccessibleName('file:///a.txt をコピー');
          expect(await page.evaluate(() => window.copied)).toEqual([]);
          await page.evaluate(() => {
            window.denyCopy = true;
          });
          await copy.click();
          await expect(copy).toHaveText('コピー失敗');
          const source = page.getByRole('textbox', { name: '手動コピー用のURL' });
          await expect(source).toHaveValue('file:///a.txt');
          await expect(source).not.toBeEditable();
          await copy.press('Shift+Tab');
          await expect(source).toBeFocused();
          expect(
            await source.evaluate((el: HTMLTextAreaElement) =>
              el.value.slice(el.selectionStart, el.selectionEnd),
            ),
          ).toBe('file:///a.txt');
          // The denied request completes after a successful retry.
          await page.evaluate(() => {
            window.delayCopy = true;
          });
          await copy.click();
          await page.evaluate(() => {
            window.delayCopy = false;
            window.denyCopy = false;
          });
          await copy.click();
          await expect(copy).toHaveText('コピー済み');
          await expect(source).toHaveCount(0);
          expect(await page.evaluate(() => window.copied)).toEqual(['file:///a.txt']);
          await page.evaluate(() => window.finishCopy!());
          await page.locator('#open-settings').click();
          await page.locator('#ui-language').click();
          await page.locator('#ui-language-menu [value=en]').click();
          await page.locator('#close-settings').click();
          await expect(copy).toHaveText('Copied');
          await expect(page.locator('.toast-message')).toHaveText(
            'Browser restrictions prevent opening file:// links',
          );
          await expect(page.locator('.toast-close-btn')).toHaveAccessibleName(
            'Dismiss notification',
          );
          await page.locator('.toast-close-btn').click();
          await expect(page.locator('.toast')).toHaveCount(0);
        }),
    );

    await t.test(
      'copies blocked files in order without opening inert entries or dismissing the bulk summary',
      () =>
        run(async (page) => {
          // Resolve the first file last. The clipboard should still follow bookmark order.
          await page.evaluate(() => {
            const { tabs } = window.browser;
            const create = tabs.create!.bind(tabs);
            const first = Promise.withResolvers<void>();
            window.releaseFirstFile = first.resolve;
            tabs.create = async (target) => {
              if (target.url === 'file:///a.txt') await first.promise;
              return create(target);
            };
          });
          await page.locator('#open-all-docs').click();
          await expect.poll(() => page.evaluate(() => window.opened.length)).toBe(3);
          await page.evaluate(() => window.releaseFirstFile());
          const notice = page.locator('.toast-url');
          await expect(notice).toHaveText('file:///a.txt (ほか3件)');
          await expect(page.locator('.toast-message').first()).toContainText('失敗 4件');
          await page.locator('.toast-message').first().hover();
          const copy = page.locator('.toast-action-btn');
          await page.evaluate(() => {
            window.denyCopy = true;
          });
          await copy.press('Enter');
          const urls = 'file:///a.txt\nfile:///b.txt\nfile:///c.txt\nfile:///d.txt';
          await expect(page.locator('.toast-copy-source')).toHaveValue(urls);
          expect(await page.evaluate(() => window.copied)).toEqual([]);
          await page.evaluate(() => {
            window.denyCopy = false;
          });
          await copy.press('Enter');
          await expect.poll(() => page.evaluate(() => window.copied)).toEqual([urls]);
          expect(await page.evaluate(() => window.opened)).toHaveLength(4);
          await page.locator('#link-page-ok').click();
          await expect(notice).toHaveCount(0);
          await expect(page.locator('.toast-message')).toContainText('失敗 4件');
        }),
    );

    await t.test(
      'keeps the newest three and dismisses by swipe without reviving the evicted URL',
      () =>
        run(async (page) => {
          await page.locator('#link-page-a').click();
          await expect(page.locator('.toast-url')).toBeVisible();
          await page.locator('#link-page-b').click();
          await page.locator('#link-page-c').click();
          await page.locator('#link-page-d').click();
          const urls = page.locator('.toast[data-removed=false] .toast-url');
          await expect(urls).toHaveText(['file:///d.txt', 'file:///c.txt', 'file:///b.txt']);
          const title = page.locator('.toast-message').first();
          await title.hover();
          const box = await boundingBox(title);
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x, y + 48, { steps: 6 });
          await page.mouse.up();
          await expect(urls).toHaveText(['file:///c.txt', 'file:///b.txt']);
          await page.keyboard.press('Escape');
          await expect(urls).toHaveText(['file:///b.txt']);
        }),
    );

    await t.test('applies the packaged stylesheet under the extension policy on a narrow tab', () =>
      run(async (page) => {
        await page.setViewportSize({ width: 360, height: 600 });
        await page.locator('#link-page-a').click();
        const list = page.locator('[data-sonner-toaster]');
        await expect(list).toHaveCSS('position', 'fixed');
        await expect(page.locator('.toast-action-btn')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.toast-close-btn')).toBeInViewport({ ratio: 1 });
      }),
    );

    await t.test('pauses when hidden and resumes after a cancelled pointer', () =>
      run(async (page) => {
        await page.clock.install();
        await page.locator('#link-page-a').click();
        const message = page.locator('.toast-message');
        const toast = page.locator('.toast');
        await expect(toast).toHaveAttribute('data-mounted', 'true');
        const hide = (hidden: boolean) =>
          page.evaluate((value) => {
            Object.defineProperty(document, 'hidden', { configurable: true, value });
            document.dispatchEvent(new Event('visibilitychange'));
          }, hidden);
        await hide(true);
        await page.clock.runFor(7000);
        await expect(message).toBeVisible();
        await hide(false);
        await message.hover();
        await page.clock.runFor(7000);
        await expect(message).toBeVisible();
        await page.mouse.down();
        await expect(toast).toHaveAttribute('data-swiping', 'true');
        await message.dispatchEvent('pointercancel', { pointerId: 1 });
        await expect(toast).toHaveAttribute('data-swiping', 'false');
        await page.clock.runFor(7000);
        await expect(toast).toHaveCount(0);
        await page.mouse.up();
      }),
    );

    await t.test('keeps the copy action available while a keyboard user is focused on it', () =>
      run(async (page) => {
        await page.clock.install();
        await page.locator('#link-page-a').click();
        const copy = page.locator('.toast-action-btn');
        await copy.focus();
        await page.clock.runFor(7000);
        await expect(copy).toBeFocused();
        await copy.press('Enter');
        await expect(copy).toHaveText('コピー済み');
        await page.clock.runFor(3000);
        await expect(copy).toBeFocused();
        await page.locator('#search-input').focus();
        await page.clock.runFor(3000);
        await expect(copy).toHaveCount(0);
      }),
    );

    await t.test('resumes the stack after a focused close button is removed', () =>
      run(async (page) => {
        await page.clock.install();
        await page.locator('#link-page-a').click();
        await page.locator('#link-page-b').click();
        await expect(page.locator('.toast-url')).toHaveText(['file:///b.txt', 'file:///a.txt']);
        const close = page.locator('.toast-close-btn').first();
        await close.focus();
        await page.clock.runFor(7000);
        await expect(close).toBeFocused();
        await close.press('Enter');
        await page.clock.runFor(900);
        await expect(page.locator('.toast-url')).toHaveText(['file:///a.txt']);
        await page.clock.runFor(7000);
        await expect(page.locator('.toast')).toHaveCount(0);
      }),
    );

    await t.test('ignores a late clipboard response after dismissal', () =>
      run(async (page) => {
        await page.evaluate(() => {
          window.delayCopy = true;
        });
        await page.locator('#link-page-a').click();
        await page.locator('.toast-action-btn').click();
        await page.keyboard.press('Escape');
        await expect(page.locator('.toast')).toHaveCount(0);
        await page.evaluate(() => window.finishCopy?.());
        await expect.poll(() => page.evaluate(() => window.copied.length)).toBe(1);
        await expect(page.locator('.toast')).toHaveCount(0);
      }),
    );

    await t.test(
      'keeps copy and dismissal available when an update removes the notification chunk',
      () =>
        run(async (page) => {
          await page.route(chunk, (route) => route.abort());
          await page.locator('#link-page-a').click();
          const fallback = page.locator('.notice-fallback');
          await expect(fallback).toContainText('file:///a.txt');
          await fallback.locator('.toast-action-btn').click();
          await expect(fallback).toContainText('コピー済み');
          await fallback.getByRole('button', { name: '閉じる' }).click();
          await expect(page.locator('.toast-url')).toHaveCount(0);
        }),
    );
  });
}
