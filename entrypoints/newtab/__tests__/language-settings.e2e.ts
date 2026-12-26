// Run with node --test after building Chrome and Firefox.
import path from 'node:path';
import test from 'node:test';
import { expect } from '@playwright/test';
import { prepareDemo, sites, type Demo } from '../../../scripts/store-assets/demo.ts';
import type { Language } from '../../../shared/i18n/index.ts';
import {
  boundingBox,
  buildName,
  engines,
  initDemo,
  serveBuild,
  sharedBrowser,
} from './e2e-engines.ts';
import { selectByKeyboard, selectInDialog } from './e2e-settings.ts';

function configureBrowser({ api, entries }: Demo) {
  const locale = new URL(location.href).searchParams.get('locale');
  if (locale) api.i18n = { getUILanguage: () => locale };
  api.sessions.getRecentlyClosed = () =>
    entries.map((tab) => ({ tab: { ...tab, sessionId: String(tab.id) } }));
}

function settingsPalette(dialog: Element) {
  // Sample the resolved sRGB channels, regardless of how the browser serializes color-mix().
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  const style = (selector: string, pseudo?: string) =>
    getComputedStyle(dialog.querySelector(selector)!, pseudo);
  return {
    panel: rgb(getComputedStyle(dialog).backgroundColor),
    general: rgb(style('#settings-general').backgroundColor),
    track: rgb(style('.segments', '::before').backgroundColor),
    card: rgb(style('.style-card:not(:has(:checked))').backgroundColor),
    heading: rgb(style('.settings-group h3').color),
    divider: rgb(style('#settings-general').borderTopColor),
    label: rgb(style('.segments label:not(:has(:checked))').color),
  };
}

for (const engine of engines) {
  const build = buildName(engine);
  const getBrowser = sharedBrowser(engine);
  void test(
    engine.name() + ' detects UI language, preserves choices and hides only the open tabs card',
    async () => {
      const browser = await getBrowser();
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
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
        const rows = page.locator('#dashboard-rows');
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
          const headings = page.locator('#settings-dialog h3');
          await expect(headings).toHaveText(
            expected === 'ja'
              ? ['タブとサイト', 'ブックマーク', '共通']
              : ['Tabs and sites', 'Bookmarks', 'General'],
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
          await expect(page.locator('#display-style')).toHaveAccessibleName(
            expected === 'ja' ? '表示スタイル' : 'Display style',
          );
          await expect(page.locator('#style-compact')).toBeChecked();
          await expect(page.locator('#style-compact')).toHaveAccessibleName(
            expected === 'ja' ? 'コンパクト' : 'Compact',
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
          const settingsDialog = page.locator('#settings-dialog');
          const general = settingsDialog.getByRole('group', {
            name: locale === 'ja' ? '共通' : 'General',
          });
          await expect(general.getByRole('switch')).toHaveAccessibleName(
            locale === 'ja' ? 'URLを表示' : 'Show URLs',
          );
          await expect(rows).toHaveAccessibleName(
            locale === 'ja' ? /^表示行数 / : /^Rows to show /,
          );
          async function checkLayout(colorScheme: 'light' | 'dark', width: number, height: number) {
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
            await page.setViewportSize({ width, height });
            await language.press('Enter');
            await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
            await expect(menu).toBeInViewport({ ratio: 1 });
            const box = await boundingBox(language);
            const popup = await boundingBox(menu);
            const arrow = await boundingBox(language.locator('.setting-arrows'));
            expect(popup.x).toBeCloseTo(box.x, 0);
            expect(popup.width).toBeCloseTo(box.width, 0);
            expect(box.x + box.width - arrow.x - arrow.width).toBeCloseTo(10, 0);
            const layout = await settingsDialog.evaluate((dialog) => {
              const rect = (selector: string) =>
                dialog.querySelector(selector)!.getBoundingClientRect();
              const common = dialog.querySelector('#settings-general')!;
              const fields = [
                ...dialog.querySelectorAll(
                  '.setting-choice, .switch-option, .style-card, .segments label',
                ),
              ].filter((el) => el.checkVisibility());
              return {
                width: dialog.getBoundingClientRect().width,
                overflow: dialog.scrollWidth - dialog.clientWidth,
                scroll: dialog.scrollHeight - dialog.clientHeight,
                cards: [...dialog.querySelectorAll('.style-card')].map(
                  (card) => card.getBoundingClientRect().top,
                ),
                groups: [...dialog.querySelectorAll('[role="group"]')].map((group) =>
                  [
                    ...group.querySelectorAll(
                      '[role="radiogroup"], .setting-choice, .switch-option input',
                    ),
                  ].map((field) => field.id),
                ),
                fullWidth: Math.abs(common.getBoundingClientRect().width - dialog.clientWidth) < 1,
                fieldGap: rect('#ui-language').top - rect('#theme').bottom,
                choices: [...dialog.querySelectorAll('.setting-choice')].map((el) => {
                  const bounds = el.getBoundingClientRect();
                  return { x: bounds.x, width: bounds.width };
                }),
                usable: fields.every(
                  (el) =>
                    el.getBoundingClientRect().height >= 44 && el.scrollWidth <= el.clientWidth,
                ),
              };
            });
            expect(layout.overflow).toBe(0);
            expect(layout.usable).toBe(true);
            expect(layout.cards).toHaveLength(3);
            expect(new Set(layout.cards).size).toBe(1);
            expect(layout.groups).toEqual([
              ['dashboard-rows', 'show-open-tabs'],
              ['saved-limit', 'folder-scroll'],
              ['show-urls', 'theme', 'ui-language'],
            ]);
            const palette = await settingsDialog.evaluate(settingsPalette);
            // The cool grays should never pick up a red cast, even with color rounding.
            for (const [name, { r, g, b }] of Object.entries(palette)) {
              expect(Math.abs(r - g), name).toBeLessThanOrEqual(1);
              expect(Math.max(r, g), name).toBeLessThanOrEqual(b + 1);
            }
            expect(palette.general.g).toBeGreaterThan(palette.track.g);
            expect(palette.general.g).toBeLessThan(palette.panel.g);
            expect(layout.fullWidth).toBe(true);
            expect(layout.fieldGap).toBeCloseTo(0, 0);
            if (height >= 640) expect(layout.scroll).toBe(0);
            else await expect(language).toBeInViewport();
            expect(layout.width).toBeLessThanOrEqual(Math.min(512, width - 32));
            expect(layout.width).toBeGreaterThanOrEqual(Math.min(512, width - 56));
            expect(layout.choices).toHaveLength(3);
            for (const choice of layout.choices) {
              expect(choice.x).toBeCloseTo(box.x, 0);
              expect(choice.width).toBeCloseTo(box.width, 0);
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
          await expect(page.locator('#close-settings')).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(language).toBeFocused();
          await page.keyboard.press('ArrowUp');
          await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(page.locator('#theme')).toBeFocused();
        }
        await checkLanguageMenu('ja');
        expect(await savedLanguage()).toBeNull();
        await page.locator('#ui-language').click();
        await page.getByRole('menuitemradio', { name: '日本語' }).click();
        expect(await savedLanguage()).toBe('ja');
        await open('fr-FR', 'ja');
        await selectByKeyboard(language, 'Home');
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
        await expect(rows).toHaveAttribute('value', '5');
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
        await selectByKeyboard(language, 'End');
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
        await selectInDialog(page, 'dashboard-rows', 'all');
        await expect(page.locator('#show-urls')).toHaveAccessibleName('URLを表示');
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
        await page.close();
      }
    },
  );

  void test(engine.name() + ' applies presets and edits the visible layout in place', async () => {
    const browser = await getBrowser();
    await using page = await browser.newPage({ colorScheme: 'dark' });
    await serveBuild(page, engine);
    await initDemo(page, ({ api, entries }) => {
      api.topSites.get = () => entries.slice(0, 9);
    });
    await page.goto('http://localhost/newtab.html');
    const dialog = page.locator('#settings-dialog');
    const styles = page.getByRole('radiogroup', { name: '表示スタイル' });
    const folder = page.locator('#saved-list');
    const dashboard = page.locator('#dashboard-grid');
    const limit = page.locator('#saved-limit input:checked');
    const scroll = page.locator('#folder-scroll input:checked');
    const urls = page.locator('#show-urls');
    const rows = page.locator('#dashboard-rows');
    const checkLayout = async (style: string, count: number, scrolling: string, mode: string) => {
      await expect(styles.getByRole('radio', { checked: true })).toHaveValue(style);
      await expect(limit).toHaveValue(String(count));
      await expect(scroll).toHaveValue(scrolling);
      await expect(rows).toHaveAttribute('value', mode);
      await expect(folder).toHaveCSS('--visible-rows', String(count));
    };
    await expect(dashboard).toHaveCSS('--dashboard-rows', '5');
    await page.locator('#heading-1').click();
    await expect(page.locator('.expanded-members')).toHaveAttribute('data-snap', '');
    await page.keyboard.press('Escape');
    await page.locator('#open-settings').click();
    await expect(styles.getByRole('radio')).toHaveCount(3);
    await checkLayout('compact', 3, 'snap', '5');
    await expect(dialog.getByRole('status')).toHaveText(
      'コンパクト、タブとサイトは最大5行、フォルダーは3行、スナップあり、URL非表示',
    );
    const custom = page.locator('#style-custom');
    await expect(custom).toBeDisabled();
    await urls.check();
    await checkLayout('compact', 3, 'snap', '5');
    await expect(dialog.getByRole('status')).toContainText('URL表示');
    await expect(dialog).toHaveCSS('opacity', '1');
    const size = await dialog.evaluate((el) => [el.clientWidth, el.clientHeight]);
    await page.locator('#style-compact').press('ArrowRight');
    await expect(page.locator('#style-relaxed')).toBeFocused();
    await checkLayout('relaxed', 5, 'normal', 'auto');
    await expect(dashboard).toHaveCSS('--dashboard-rows', '9');
    await page.locator('#close-settings').click();
    await page.locator('#heading-1').click();
    await expect(page.locator('.expanded-members')).toBeVisible();
    await expect(page.locator('.expanded-members')).not.toHaveAttribute('data-snap');
    await page.keyboard.press('Escape');
    await page.reload();
    await page.locator('#open-settings').click();
    await checkLayout('relaxed', 5, 'normal', 'auto');
    await expect(urls).toBeChecked();
    await expect(custom).toBeDisabled();
    await page.locator('#style-relaxed').click();
    await page.keyboard.press('Tab');
    await expect(rows).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#show-open-tabs')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(limit).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await checkLayout('custom', 10, 'normal', 'auto');
    await expect(limit).toBeFocused();
    await expect(custom).toBeEnabled();
    await urls.uncheck();
    await checkLayout('custom', 10, 'normal', 'auto');
    await urls.check();
    expect(await dialog.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual(size);
    await page.locator('#style-compact').click();
    await checkLayout('compact', 3, 'snap', '5');
    await expect(urls).toBeChecked();
    await page.reload();
    await page.locator('#open-settings').click();
    await custom.click();
    await checkLayout('custom', 10, 'normal', 'auto');
    await expect(urls).toBeChecked();

    await selectInDialog(page, 'saved-limit', 5);
    await checkLayout('relaxed', 5, 'normal', 'auto');
    await custom.click();
    await checkLayout('custom', 10, 'normal', 'auto');

    // An edit from Compact must not pull in the other values from the saved custom layout.
    await page.locator('#style-compact').click();
    await selectInDialog(page, 'folder-scroll', 'normal');
    await checkLayout('custom', 3, 'normal', '5');
    await expect(urls).toBeChecked();
    await selectInDialog(page, 'folder-scroll', 'snap');
    await checkLayout('compact', 3, 'snap', '5');
    await page.setViewportSize({ width: 320, height: 360 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#style-relaxed').click();
    await expect(styles).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.style-card').first()).toHaveCSS('transition-duration', '0s');
    expect(
      await page
        .locator('.segments')
        .first()
        .evaluate((el) => getComputedStyle(el, '::after').transitionDuration),
    ).toBe('0s');
    await urls.uncheck();
    await checkLayout('relaxed', 5, 'normal', 'auto');
    await expect(urls).not.toBeChecked();
  });

  void test(
    engine.name() + ' restores personal settings after a preset change in another tab',
    async () => {
      const browser = await getBrowser();
      await using context = await browser.newContext({ reducedMotion: 'reduce' });
      await serveBuild(context, engine);
      await initDemo(
        context,
        () => {
          if (localStorage.getItem('clean-new-tab:card-scroll') !== null) return;
          localStorage.setItem('clean-new-tab:card-scroll', 'false');
          localStorage.setItem('clean-new-tab:saved-page-limit', '10');
          localStorage.setItem('clean-new-tab:show-urls', 'true');
          localStorage.setItem('clean-new-tab:folder-scroll', 'normal');
          localStorage.setItem('clean-new-tab:show-open-tabs', 'false');
          localStorage.setItem('clean-new-tab:theme', 'dark');
        },
        { language: 'en' },
      );
      const page = await context.newPage();
      await page.goto('http://localhost/newtab.html');
      await page.locator('#open-settings').click();
      await expect(page.locator('#style-custom')).toBeChecked();
      const dialog = page.locator('#settings-dialog');
      const height = (await boundingBox(dialog)).height;
      await expect(page.locator('#show-urls')).toHaveAccessibleName('Show URLs');
      await expect(page.locator('#dashboard-rows')).toHaveAttribute('value', 'all');
      await expect(page.locator('#saved-limit input:checked')).toHaveValue('10');
      await selectInDialog(page, 'dashboard-rows', '5');
      await selectInDialog(page, 'folder-scroll', 'snap');
      await page.locator('#dashboard-rows').click();
      await expect(page.getByRole('menu')).toBeVisible();

      const other = await context.newPage();
      await other.goto(page.url());
      await other.locator('#open-settings').click();
      await other.locator('#style-compact').click();
      await expect(page.locator('#style-compact')).toBeChecked();
      expect((await boundingBox(dialog)).height).toBe(height);
      await expect(page.locator('#saved-list')).toHaveCSS('--visible-rows', '3');
      await expect(page.locator('html')).toHaveClass(/show-urls/);
      await other.locator('#show-urls').uncheck();
      await expect(page.locator('html')).not.toHaveClass(/show-urls/);
      await expect(page.locator('#style-compact')).toBeChecked();
      await expect(page.locator('#open-tabs-panel')).toBeHidden();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
      await other.locator('#style-custom').click();
      await expect(page.locator('#saved-list')).toHaveCSS('--visible-rows', '10');
      await expect(page.locator('#show-urls')).not.toBeChecked();
      await other.locator('#show-urls').check();
      await expect(page.locator('html')).toHaveClass(/show-urls/);
      await expect(page.locator('#style-custom')).toBeChecked();
      await page.reload();
      await page.locator('#open-settings').click();
      await expect(page.locator('#dashboard-rows')).toHaveAttribute('value', '5');
      await expect(page.locator('#folder-scroll input:checked')).toHaveValue('snap');
      await expect(page.locator('#saved-limit input:checked')).toHaveValue('10');
      await expect(page.locator('#show-urls')).toBeChecked();

      // Match Compact by editing an older profile, then retrieve its previous row count.
      await selectInDialog(page, 'saved-limit', 3);
      await expect(other.locator('#style-compact')).toBeChecked();
      await other.locator('#style-custom').click();
      await expect(page.locator('#style-custom')).toBeChecked();
      await expect(page.locator('#saved-limit input:checked')).toHaveValue('10');
      await expect(page.locator('#show-urls')).toBeChecked();
    },
  );
}
