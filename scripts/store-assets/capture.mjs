import { chromium, firefox, expect } from '@playwright/test';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { prepareDemo } from './demo.mjs';
import { sites, showcase } from './showcase.mjs';

const light = process.argv.includes('--light');
const output = path.resolve(light ? '.output/store-light' : 'store-assets');
const viewport = { width: 1440, height: 900 };

async function screenshot(page, file) {
  const icons = page.locator('img.favicon[src]:visible');
  await expect(icons.first()).toBeVisible();
  await icons.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
  // Wait for layout, scroll shadows and favicon contrast to settle before writing the PNG.
  await expect(page.locator('img.favicon[src]:visible:not([data-favicon-tone])')).toHaveCount(0);
  const frame = () => page.screenshot({ animations: 'disabled' });
  let previous = await frame();
  await expect
    .poll(async () => {
      const next = await frame();
      const stable = previous.equals(next);
      previous = next;
      return stable;
    })
    .toBe(true);
  if (file) await writeFile(file, previous);
  return previous;
}

async function capture(browserType, store, build) {
  // Keep subpixel SVG rasterization consistent across Chromium captures on Windows.
  const browser = await browserType.launch(
    store === 'chrome' ? { args: ['--disable-gpu', '--num-raster-threads=1'] } : {},
  );
  try {
    const scenes = [{ language: 'ja' }, { language: 'en' }];
    if (!light && store === 'chrome') scenes.push({ language: 'en', promo: true });
    await Promise.all(
      scenes.map(async ({ language, promo }) => {
        const directory = path.join(output, store, language);
        await mkdir(directory, { recursive: true });
        const context = await browser.newContext({
          viewport: promo ? { width: 1210, height: 920 } : viewport,
          locale: language,
          deviceScaleFactor: promo ? 2 : 8 / 9,
          colorScheme: light ? 'light' : 'dark',
          serviceWorkers: 'block',
        });
        try {
          // Serve only this build. No requests ever reach sample sites or personal profiles.
          await context.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== 'http://localhost') return route.abort();
            if (url.pathname === '/_favicon/') {
              const pageUrl = url.searchParams.get('pageUrl');
              const site = sites.find(
                ([, , address]) => address === pageUrl || new URL(address).origin + '/' === pageUrl,
              );
              if (!site) throw new Error('Missing demo favicon for ' + pageUrl);
              const host = new URL(site[2]).hostname;
              return route.fulfill({
                path: path.join('scripts/store-assets/favicons', host + '.png'),
                contentType: 'image/png',
              });
            }
            if (!/^\/(newtab\.html|theme\.js|(?:assets|chunks)\/[\w.-]+)$/.test(url.pathname))
              return route.abort();
            const file = path.join(build, url.pathname.slice(1));
            return route.fulfill({ path: file });
          });
          await context.addInitScript(prepareDemo, { language, sites, showcase });
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto('http://localhost/newtab.html');
          await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(10);
          await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(18);
          await expect(page.locator('#top-sites-list .item-row')).toHaveCount(10);
          await expect(page.locator('.category-title')).toHaveCount(3);
          await expect(page.locator('html')).toHaveAttribute('lang', language);
          await page.evaluate(() => document.fonts.ready.then(() => true));
          await page.locator('#search-input').blur();
          await page.locator('#closed-tabs-list').evaluate((list) => {
            list.scrollTop = 100;
          });
          await expect(page.locator('#open-tabs-list .item-row').last()).toBeInViewport({
            ratio: 0.99,
          });
          await expect(page.locator('#closed-tabs-list .item-row').first()).not.toBeInViewport();
          await expect(page.locator('#closed-tabs-list .item-row').last()).not.toBeInViewport();
          const panel = page.locator('.panel:has(#closed-tabs-list)');
          await expect(panel).toHaveCSS('--top-strength', '1');
          await expect(panel).toHaveCSS('--bottom-strength', '1');
          if (promo) {
            const frame = await screenshot(page);
            if (errors.length) throw new Error(errors.join('\n'));
            await capturePromo(browser, frame.toString('base64'));
            return;
          }
          await expect(page.locator('#members-1')).toBeInViewport({ ratio: 0.99 });
          await screenshot(page, path.join(directory, '01-dashboard.png'));
          await page.locator('#search-input').fill(language === 'ja' ? '検索' : 'Search');
          await expect(page.locator('#search-results-list [role="option"]')).toHaveCount(6);
          for (const badge of ['tab', 'closed', 'bm', 'hist']) {
            await expect(
              page.locator('#search-results-list .badge-' + badge).first(),
            ).toBeVisible();
          }
          await screenshot(page, path.join(directory, '02-search.png'));
          await page.locator('#search-input').fill('');
          // A shorter history keeps the folder controls in view on both browsers.
          await page.evaluate(() => {
            const frequent = browser.topSites.get().slice(0, 7);
            browser.topSites.get = () => frequent;
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await expect(page.locator('#top-sites-list .item-row')).toHaveCount(7);
          await page.locator('#open-settings').click();
          await page.locator('#show-urls').check();
          await page.locator('#close-settings').click();
          await page.locator('#members-1').evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await expect(page.locator('#top-1')).toBeVisible();
          await expect(page.locator('#members-1 .item-row')).toHaveCount(4);

          await page.mouse.move(0, 0);
          await expect(page.locator('#members-1')).toBeInViewport({ ratio: 0.99 });
          await expect(page.locator('#open-tabs-count')).toBeInViewport({ ratio: 0.99 });
          await screenshot(page, path.join(directory, '03-folders.png'));
          if (!light && store === 'chrome' && language === 'en') {
            await mkdir('docs/images', { recursive: true });
            await copyFile(
              path.join(directory, '01-dashboard.png'),
              'docs/images/dashboard-dark.png',
            );
            await copyFile(path.join(directory, '02-search.png'), 'docs/images/search-dark.png');
          }
          const preview = path.join(
            '.output',
            light ? 'page-limit-light' : 'page-limit',
            store,
            language,
          );
          await mkdir(preview, { recursive: true });
          await copyFile(path.join(directory, '03-folders.png'), path.join(preview, 'after.png'));
          await page.locator('#top-1').click();
          await page.locator('#members-1').blur();
          await page.mouse.move(0, 0);
          await page.evaluate(() => window.scrollTo(0, 0));
          await screenshot(page, path.join(preview, 'before.png'));
          await page.locator('#open-settings').click();
          await page.locator('#saved-limit').click();
          await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.mouse.move(0, 0);
          await screenshot(page, path.join(preview, 'settings.png'));
          await page.locator('#saved-limit-menu [value="5"]').click();
          await page.locator('#close-settings').click();
          await expect(page.locator('.saved-members')).toHaveCount(3);
          await page
            .locator('#saved-heading')
            .evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await page.mouse.move(0, 0);
          await screenshot(page, path.join(preview, 'five-rows.png'));
          if (errors.length) throw new Error(errors.join('\n'));
        } finally {
          await context.close();
        }
      }),
    );
  } finally {
    await browser.close();
  }
}

async function artwork() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await mkdir('public/icon', { recursive: true });
    await Promise.all(
      [32, 64, 128].map(async (size) => {
        const data = await page.evaluate((pixels) => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = pixels;
          const ctx = canvas.getContext('2d');
          ctx.scale(pixels / 128, pixels / 128);
          ctx.fillStyle = '#273453';
          ctx.beginPath();
          ctx.roundRect(16, 16, 96, 96, 21);
          ctx.fill();
          ctx.fillStyle = '#f1f4ff';
          ctx.beginPath();
          ctx.roundRect(31, 38, 66, 52, 7);
          ctx.fill();
          ctx.fillStyle = '#536fa7';
          ctx.fillRect(31, 51, 66, 4);
          ctx.fillRect(47, 66, 34, 4);
          ctx.fillRect(47, 76, 23, 4);
          return canvas.toDataURL().split(',')[1];
        }, size);
        await writeFile('public/icon/' + size + '.png', Buffer.from(data, 'base64'));
      }),
    );
    const chromeDir = path.join(output, 'chrome'),
      firefoxDir = path.join(output, 'firefox');
    await Promise.all([chromeDir, firefoxDir].map((dir) => mkdir(dir, { recursive: true })));
    await copyFile('public/icon/128.png', path.join(chromeDir, 'icon-128.png'));
    await Promise.all(
      [32, 64].map((size) =>
        copyFile('public/icon/' + size + '.png', path.join(firefoxDir, 'icon-' + size + '.png')),
      ),
    );
  } finally {
    await browser.close();
  }
}

async function capturePromo(browser, dashboard) {
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  try {
    const mark = await readFile('public/icon/128.png', 'base64');
    await page.setContent(`<style>
      body { margin:0; overflow:hidden; background:linear-gradient(120deg,#101a30,#344973); color:#f6f8ff; font-family:"Segoe UI",sans-serif }
      main { position:absolute; left:24px; top:53px }
      main img { width:72px; margin-left:-9px }
      h1 { margin:9px 0; font-size:38px; letter-spacing:-1.5px; line-height:1 }
      aside { position:absolute; top:24px; left:202px; width:280px; height:300px; overflow:hidden; border:1px solid #647597; border-radius:14px; box-shadow:0 12px 32px #02071766 }
      aside img { position:absolute; width:510px; left:-4px; top:-19px }
    </style>
    <main><img src="data:image/png;base64,${mark}"><h1>New Tab<br>Lineup</h1></main>
    <aside><img src="data:image/png;base64,${dashboard}"></aside>`);
    await page.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
    await page.screenshot({ path: path.join(output, 'chrome/promo-440x280.png') });
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.setContent(`<!doctype html><style>
      body { height:640px; margin:0; overflow:hidden; background:radial-gradient(ellipse 76% 120% at 78% 16%,#344973 0%,#1b2846 48%,#0c1323 100%); color:#f6f8ff; font-family:"Segoe UI",sans-serif }
      main { position:absolute; top:105px; left:73px }
      main img { width:128px; display:block; margin-left:-16px }
      h1 { font-size:96px; line-height:.99; word-spacing:5px; letter-spacing:-4px; margin:19px 0 30px; font-weight:700 }
      p { font-size:33px; line-height:1.2; letter-spacing:-.9px; color:#c5d4f0; margin:0 }
      aside { position:absolute; left:498px; top:36px; width:1280px; height:800px; overflow:hidden; border:1px solid #647597; border-radius:26px; box-shadow:0 30px 80px #02071799,0 0 0 7px #bacfff13 }
      aside img { position:absolute; width:1210px; top:-47px; left:-10px }
    </style>
    <main><img src="data:image/png;base64,${mark}"><h1>New Tab<br>Lineup</h1><p>Your tabs, organized.</p></main>
    <aside><img src="data:image/png;base64,${dashboard}"></aside>`);
    await page.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
    await page.screenshot({ path: 'docs/images/social-preview.png' });
  } finally {
    await page.close();
  }
}
if (process.argv.includes('--artwork')) await artwork();
else {
  await capture(chromium, 'chrome', '.output/chrome-mv3');
  await capture(firefox, 'firefox', '.output/firefox-mv2');
  console.log('Store images: ' + output);
}
