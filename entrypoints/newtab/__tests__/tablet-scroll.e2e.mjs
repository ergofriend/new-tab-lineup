// Run with node --test after building both targets.
import test from 'node:test';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { engines } from './e2e-engines.mjs';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

function configureSessions() {
  const api = globalThis.browser;
  const entries = api.history.search({ text: '' });
  const count = location.search === '?short' ? 5 : 25;
  api.sessions.getRecentlyClosed = () =>
    Array.from({ length: count }, (_, i) => ({
      tab: {
        ...entries[i % entries.length],
        title: i + 1 + ' · ' + entries[i % entries.length].title,
        sessionId: String(i + 1),
      },
    }));
}

function measureList(list) {
  list.scrollTop = list.scrollHeight;
  const last = list.lastElementChild.getBoundingClientRect();
  const box = list.getBoundingClientRect();
  return {
    scrolled: list.scrollTop > 0,
    atEnd: Math.abs(box.bottom - last.bottom) <= 1 && last.top >= box.top,
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
}

async function swipeUp(page, box) {
  const session = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const send = (type, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x, y }],
    });
  await send('touchStart', box.y + box.height - 12);
  await send('touchMove', box.y + box.height / 2);
  await send('touchMove', box.y + 12);
  await send('touchEnd');
  await session.detach();
}

for (const engine of engines) {
  const build = engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
  test(engine.name() + ' respects card scrolling across tablet breakpoints', async () => {
    const browser = await engine.launch(
      engine === chromium && process.env.CHROME_CHANNEL
        ? { channel: process.env.CHROME_CHANNEL }
        : {},
    );
    try {
      const page = await browser.newPage({
        hasTouch: true,
        viewport: { width: 820, height: 1100 },
        reducedMotion: 'reduce',
      });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost' || url.pathname.startsWith('/_favicon'))
          return route.abort();
        return route.fulfill({ path: path.join('.output', build, url.pathname.slice(1)) });
      });
      await page.addInitScript({
        content: `(${prepareDemo.toString()})(${JSON.stringify({ language: 'ja', sites })});(${configureSessions.toString()})();`,
      });
      const url = 'http://localhost/newtab.html';
      await page.goto(url);
      const list = page.locator('#closed-tabs-list');
      await expect(list.locator('.item-row')).toHaveCount(25);
      const capture = async (name) => {
        if (process.env.DASHBOARD_IMAGES)
          await page.screenshot({
            path: path.join(process.env.DASHBOARD_IMAGES, build + '-tablet-' + name + '.png'),
            fullPage: name === 'expanded',
          });
      };
      async function toggle(id) {
        await page.locator('#open-settings').tap();
        await page.locator(id).tap();
        await page.locator('#close-settings').tap();
      }
      async function checkWidths(scrolled) {
        async function check(width) {
          await page.setViewportSize({ width, height: 1100 });
          expect(await list.evaluate(measureList), 'width ' + width).toEqual({
            scrolled,
            atEnd: true,
            horizontalOverflow: false,
          });
        }
        await check(1280);
        await check(1040);
        await check(1039);
        await check(701);
        await check(700);
        await check(360);
        await check(820);
      }
      async function checkMode(open) {
        await expect(page.locator('#open-tabs-panel')).toBeVisible({ visible: open });
        await list.evaluate((el) => {
          el.scrollTop = 0;
        });
        const box = await list.boundingBox();
        const pageTop = await page.evaluate(() => window.scrollY);
        if (engine === chromium) await swipeUp(page, box);
        else {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.wheel(0, 160);
        }
        await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await page.evaluate(() => window.scrollY)).toBe(pageTop);
        await checkWidths(true);
        await expect(list.locator('.item-row').last()).toBeInViewport({ ratio: 1 });
        await capture(open ? 'tabs' : 'no-tabs');
        await toggle('#card-scroll');
        await checkWidths(false);
        if (open) await capture('expanded');
        await toggle('#card-scroll');
      }
      await checkMode(true);
      await toggle('#show-open-tabs');
      await checkMode(false);
      await page.goto(url + '?short');
      await expect(list.locator('.item-row')).toHaveCount(5);
      await checkWidths(false);
      await toggle('#show-open-tabs');
      await checkWidths(false);
      await capture('short');
    } finally {
      await browser.close();
    }
  });
}
