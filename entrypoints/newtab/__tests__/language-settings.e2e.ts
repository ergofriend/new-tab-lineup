// Run with node --test after building Chrome and Firefox.
import path from 'node:path';
import test from 'node:test';
import { expect } from '@playwright/test';
import { prepareDemo, sites, type Demo } from '../../../scripts/store-assets/demo.ts';
import type { Language } from '../../../shared/i18n/index.ts';
import { boundingBox, buildName, engines, launch, serveBuild } from './e2e-engines.ts';

function configureBrowser({ api, entries }: Demo) {
  const locale = new URL(location.href).searchParams.get('locale');
  if (locale) api.i18n = { getUILanguage: () => locale };
  api.sessions.getRecentlyClosed = () =>
    entries.map((tab) => ({ tab: { ...tab, sessionId: String(tab.id) } }));
}

for (const engine of engines) {
  const build = buildName(engine);
  void test(
    engine.name() + ' detects UI language, preserves choices and hides only the open tabs card',
    async () => {
      const browser = await launch(engine);
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        await serveBuild(page, engine);
        await page.addInitScript({
          content: `
        const key='clean-new-tab:language';
        const previous=localStorage.getItem(key);
        const demo=(${prepareDemo.toString()})({language:previous??'ja',sites:${JSON.stringify(sites)}});
        if(previous===null) localStorage.removeItem(key);
        (${configureBrowser.toString()})(demo);
      `,
        });
        const capture = async (name: string) => {
          if (process.env.DASHBOARD_IMAGES)
            await page.screenshot({
              path: path.join(process.env.DASHBOARD_IMAGES, build + '-' + name + '.png'),
              animations: 'disabled',
            });
        };
        const gear = page.locator('#open-settings');
        const panel = page.locator('#open-tabs-panel');
        const show = page.locator('#show-open-tabs');
        const scroll = page.locator('#card-scroll');
        const savedLanguage = () =>
          page.evaluate(() => localStorage.getItem('clean-new-tab:language'));
        async function checkPageLanguage(expected: Language) {
          await expect(page.locator('html')).toHaveAttribute('lang', expected);
          await expect(page).toHaveTitle(expected === 'ja' ? '新しいタブ' : 'New Tab');
          await expect(gear).toHaveAttribute('aria-label', expected === 'ja' ? '設定' : 'Settings');
          await expect(page.locator('#search-input')).toHaveAttribute(
            'aria-label',
            expected === 'ja'
              ? 'タブ、ブックマーク、履歴を検索'
              : 'Search tabs, bookmarks, and history',
          );
        }
        async function open(locale: string, expected: Language) {
          await page.goto('http://localhost/newtab.html?locale=' + locale);
          await checkPageLanguage(expected);
          await gear.click();
          await expect(page.locator('#ui-language')).toHaveAttribute('value', expected);
          await expect(page.locator('#ui-language-menu button')).toHaveText(['English', '日本語']);
          await expect(show).toHaveAccessibleName(
            expected === 'ja' ? '開いているタブを表示' : 'Show open tabs',
          );
          await expect(page.locator('#show-urls')).toHaveAccessibleName(
            expected === 'ja' ? 'URLを表示' : 'Show URLs',
          );
        }
        await open('en-US', 'en');
        await open('fr-FR', 'en');
        await open('', 'en');
        await open('ja', 'ja');
        await open('ja-JP', 'ja');
        expect(await savedLanguage()).toBeNull();
        await expect(show).toBeChecked();
        await capture('settings-ja');
        const language = page.locator('#ui-language');
        const menu = page.locator('#ui-language-menu');
        async function checkLanguageMenu(locale: Language) {
          async function checkLayout(colorScheme: 'light' | 'dark', width: number, height: number) {
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await page.setViewportSize({ width, height });
            await language.press('Enter');
            await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await expect(menu).toBeInViewport({ ratio: 1 });
            const box = await boundingBox(language);
            const popup = await boundingBox(menu);
            const arrow = await boundingBox(language.locator('svg'));
            expect(popup.x).toBeCloseTo(box.x, 0);
            expect(popup.width).toBeCloseTo(box.width, 0);
            expect(box.x + box.width - arrow.x - arrow.width).toBeCloseTo(15, 0);
            const layout = await page.locator('#settings-dialog').evaluate((dialog) => {
              const rect = (selector: string) =>
                dialog.querySelector(selector)!.getBoundingClientRect();
              const fields = [...dialog.querySelectorAll('.setting-choice, .switch-option')];
              return {
                width: dialog.getBoundingClientRect().width,
                overflow: dialog.scrollWidth - dialog.clientWidth,
                scroll: dialog.scrollHeight - dialog.clientHeight,
                explanation: rect('#scroll-help').width,
                gap: rect('#theme-label').top - rect('#ui-language').bottom,
                fieldGap: rect('#theme').top - rect('#ui-language').bottom,
                helpGap: rect('#rows-help').top - rect('#saved-limit').bottom,
                usable: fields.every(
                  (el) =>
                    el.getBoundingClientRect().height >= 44 && el.scrollWidth <= el.clientWidth,
                ),
              };
            });
            expect(layout.overflow).toBe(0);
            expect(layout.usable).toBe(true);
            expect(layout.helpGap).toBeCloseTo(8, 0);
            if (width >= 1280) {
              expect(layout.width).toBeCloseTo(576, 0);
              expect(layout.explanation).toBeCloseTo(528, 0);
              expect(layout.fieldGap).toBeCloseTo(12, 0);
              expect(box.width).toBeCloseTo(248, 0);
              expect(layout.scroll).toBe(0);
            } else if (width <= 470) {
              expect(layout.gap).toBeCloseTo(12, 0);
              expect(box.width).toBeCloseTo(layout.explanation, 0);
            }
            await capture('language-' + locale + '-' + colorScheme + '-' + width);
            await page.keyboard.press('Escape');
            await expect(language).toBeFocused();
            await expect(menu).toBeHidden();
          }
          await checkLayout('light', 1280, 720);
          await checkLayout('light', 471, 640);
          await checkLayout('light', 320, 480);
          await checkLayout('dark', 1280, 720);
          await checkLayout('dark', 320, 480);
          await page.setViewportSize({ width: 1280, height: 800 });
          await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
          await language.press('Space');
          await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(page.locator('#theme')).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(show).toBeFocused();
          await language.press('ArrowUp');
          await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(page.locator('#close-settings')).toBeFocused();
        }
        await checkLanguageMenu('ja');
        expect(await savedLanguage()).toBeNull();
        await page.locator('#ui-language').click();
        await page.getByRole('menuitemradio', { name: '日本語' }).click();
        expect(await savedLanguage()).toBe('ja');
        await open('fr-FR', 'ja');
        await page.locator('#ui-language').press('ArrowDown');
        await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
        await page.keyboard.press('Home');
        await page.keyboard.press('Enter');
        expect(await savedLanguage()).toBe('en');
        await checkPageLanguage('en');
        if (engine.name() === 'firefox') {
          await expect(page.locator('#bookmark-shortcut')).toHaveText(
            'Manage bookmarks · Ctrl + Shift + O',
          );
        }
        await open('ja-JP', 'en');
        await checkLanguageMenu('en');
        await show.press('Space');
        await expect(panel).toBeHidden();
        await expect(scroll).toBeChecked();
        await capture('settings-en');
        await page.keyboard.press('Escape');
        await expect(gear).toBeFocused();
        const cards = page.locator('#dashboard-grid > .panel:visible');
        async function checkColumns(viewportWidth: number) {
          await page.setViewportSize({ width: viewportWidth, height: 800 });
          await expect(cards).toHaveCount(2);
          const [a, b] = await cards.evaluateAll((els) =>
            els.map((el) => {
              const { x, width, right, top, bottom } = el.getBoundingClientRect();
              return { x, width, right, top, bottom };
            }),
          );
          const grid = await boundingBox(page.locator('#dashboard-grid'));
          expect(a.width).toBeCloseTo(b.width, 1);
          expect(a.x).toBeCloseTo(grid.x, 1);
          expect(b.right).toBeCloseTo(grid.x + grid.width, 1);
          if (viewportWidth >= 701) expect(a.top).toBeCloseTo(b.top, 1);
          else expect(b.top).toBeGreaterThan(a.bottom);
        }
        await checkColumns(1280);
        const clipped = () =>
          page.locator('#closed-tabs-list').evaluate((el) => el.scrollHeight > el.clientHeight);
        expect(await clipped()).toBe(true);
        await page.reload();
        await expect(panel).toBeHidden();
        await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(4);
        await page.locator('#search-input').fill('Spotify');
        await expect(page.locator('#search-results-list .badge-tab')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
        await gear.click();
        await expect(show).not.toBeChecked();
        await page.locator('#ui-language').press('ArrowDown');
        await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
        await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(12);
        await expect(panel).toBeHidden();
        await capture('off-ja');
        await checkColumns(820);
        await checkColumns(320);
        await checkColumns(1280);
        await gear.click();
        await scroll.uncheck();
        await page.keyboard.press('Escape');
        expect(await clipped()).toBe(false);
        await page.reload();
        await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(12);
        await expect(panel).toBeHidden();
        expect(await clipped()).toBe(false);
        await gear.click();
        await show.check();
        await page.keyboard.press('Escape');
        await expect(cards).toHaveCount(3);
        await page.reload();
        await expect(panel).toBeVisible();
        await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(4);
      } finally {
        await browser.close();
      }
    },
  );
}
