import { chromium, firefox, expect } from '@playwright/test';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { sites, prepareDemo } from './demo.mjs';

const output = path.resolve('store-assets');
const viewport = { width: 1280, height: 800 };

async function screenshot(page, file) {
  const icons = page.locator('img.favicon[src]:visible');
  await expect(icons.first()).toBeVisible();
  await icons.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
  await page.screenshot({ path: file, animations: 'disabled' });
}

async function capture(browserType, store, build) {
  const browser = await browserType.launch();
  try {
    await Promise.all(
      ['ja', 'en'].map(async (language) => {
        const directory = path.join(output, store, language);
        await mkdir(directory, { recursive: true });
        const context = await browser.newContext({
          viewport,
          locale: language,
          deviceScaleFactor: 1,
          colorScheme: 'dark',
          serviceWorkers: 'block',
        });
        try {
          // Serve only this build. No requests ever reach sample sites or personal profiles.
          await context.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== 'http://localhost') return route.abort();
            if (url.pathname === '/_favicon/') {
              const pageUrl = url.searchParams.get('pageUrl');
              const site = sites.find(([, , address]) => address === pageUrl);
              if (!site) throw new Error('Missing demo favicon for ' + pageUrl);
              const host = new URL(site[2]).hostname;
              return route.fulfill({
                path: path.join('scripts/store-assets/favicons', host + '.png'),
                contentType: 'image/png',
              });
            }
            if (!/^\/(newtab\.html|(?:assets|chunks)\/[\w.-]+)$/.test(url.pathname))
              return route.abort();
            const file = path.join(build, url.pathname.slice(1));
            return route.fulfill({ path: file });
          });
          await context.addInitScript(prepareDemo, { language, sites, folderPreview: true });
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto('http://localhost/newtab.html');
          await expect(page.locator('#open-tabs-list .item-row')).toHaveCount(3);
          await expect(page.locator('#closed-tabs-list .item-row')).toHaveCount(3);
          await expect(page.locator('#top-sites-list .item-row')).toHaveCount(3);
          await expect(page.locator('.category-title')).toHaveCount(3);
          await expect(page.locator('html')).toHaveAttribute('lang', language);
          await page.evaluate(() => document.fonts.ready.then(() => true));
          await page.locator('#search-input').blur();
          await screenshot(page, path.join(directory, '01-dashboard.png'));
          await page.locator('#search-input').fill(language === 'ja' ? '京都' : 'Kyoto');
          await expect(page.locator('#search-results-list [role="option"]')).toHaveCount(4);
          await screenshot(page, path.join(directory, '02-search.png'));
          await page.locator('#search-input').fill('');
          await expect(page.locator('.more-pages')).toHaveCount(2);
          await page.locator('#more-pages-1').click();
          await expect(page.locator('#members-1 .item-row')).toHaveCount(4);
          await page.locator('#link-page-1-3').blur();
          await page.mouse.move(0, 0);
          await page
            .locator('#saved-heading')
            .evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await screenshot(page, path.join(directory, '03-folders.png'));
          if (store === 'chrome' && language === 'en') {
            await mkdir('docs/images', { recursive: true });
            await copyFile(
              path.join(directory, '01-dashboard.png'),
              'docs/images/dashboard-dark.png',
            );
            await copyFile(path.join(directory, '02-search.png'), 'docs/images/search-dark.png');
          }
          const preview = path.join('.output', 'page-limit', store, language);
          await mkdir(preview, { recursive: true });
          await copyFile(path.join(directory, '03-folders.png'), path.join(preview, 'after.png'));
          await page.locator('#more-pages-1').click();
          await page.mouse.move(0, 0);
          await page.locator('#more-pages-1').blur();
          await page.evaluate(() => window.scrollTo(0, 0));
          await screenshot(page, path.join(preview, 'before.png'));
          await page.locator('#open-settings').click();
          await page.locator('#saved-limit').click();
          await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
          await page.mouse.move(0, 0);
          await screenshot(page, path.join(preview, 'settings.png'));
          await page.locator('#saved-limit-menu [value="0"]').click();
          await page.locator('#close-settings').click();
          await expect(page.locator('.category-title[aria-expanded="false"]')).toHaveCount(3);
          await page.mouse.move(0, 0);
          await screenshot(page, path.join(preview, 'collapsed.png'));
          await page.locator('#toggle-1').click();
          await expect(page.locator('.saved-page-link')).toHaveCount(4);
          await page.mouse.move(0, 0);
          await screenshot(page, path.join(preview, 'opened.png'));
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
    const mark = (await readFile('public/icon/128.png')).toString('base64');
    await page.setViewportSize({ width: 440, height: 280 });
    await page.setContent(
      '<style>*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;height:100vh;background:linear-gradient(125deg,#243251,#465d8c)}.tile{width:230px;height:154px;border-radius:18px;background:#f3f6ff;box-shadow:-13px 13px #acbbdb,-26px 26px #7188b2;display:grid;place-items:center;transform:rotate(-6deg)}img{width:110px}</style><div class="tile"><img alt="" src="data:image/png;base64,' +
        mark +
        '"></div>',
    );
    await page.locator('img').evaluate((img) => img.decode());
    await page.screenshot({ path: path.join(chromeDir, 'promo-440x280.png') });
  } finally {
    await browser.close();
  }
}
if (process.argv.includes('--artwork')) await artwork();
else {
  await capture(chromium, 'chrome', '.output/chrome-mv3');
  await capture(firefox, 'firefox', '.output/firefox-mv2');
  console.log('Store images: ' + output);
}
