import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after } from 'node:test';
import {
  chromium,
  firefox,
  type Browser,
  type BrowserContext,
  type BrowserType,
  type LaunchOptions,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  prepareDemo,
  sites,
  type Demo,
  type DemoOptions,
} from '../../../scripts/store-assets/demo.ts';

const selected = process.env.E2E_BROWSER;
export const engines = [chromium, firefox].filter(
  (engine) => selected === undefined || engine.name() === selected,
);
if (engines.length === 0) {
  throw new Error('E2E_BROWSER must be chromium or firefox when set');
}

export function launch(engine: BrowserType, chromiumOptions: LaunchOptions = {}) {
  return engine.launch(
    engine === chromium ? { channel: process.env.CHROME_CHANNEL, ...chromiumOptions } : {},
  );
}

// Share only the process. Each test opens a fresh page or context and disposes it.
export function sharedBrowser(engine: BrowserType) {
  let browser: Browser | undefined;
  after(async () => browser?.close());
  return async () => {
    if (!browser?.isConnected()) {
      browser = await launch(engine);
      console.log(engine.name(), browser.version());
    }
    return browser;
  };
}

export function buildName(engine: BrowserType) {
  return engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
}

export async function buildSecurity(engine: BrowserType) {
  const file = path.join('.output', buildName(engine), 'manifest.json');
  const {
    content_security_policy: policy,
    permissions,
    host_permissions: hosts = [],
  } = JSON.parse(await readFile(file, 'utf8'));
  const csp = typeof policy === 'string' ? policy : policy?.extension_pages;
  if (typeof csp !== 'string' || !Array.isArray(permissions) || !Array.isArray(hosts))
    throw new Error('Invalid security policy or permissions in ' + file);
  return { csp, permissions, hosts };
}

export async function serveBuild(
  target: Page | BrowserContext,
  engine: BrowserType,
  { favicons = false, allow }: { favicons?: boolean; allow?: RegExp } = {},
) {
  const dir = path.join('.output', buildName(engine));
  const { csp } = await buildSecurity(engine);
  return target.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost' || (allow && !allow.test(url.pathname)))
      return route.abort();
    if (url.pathname.startsWith('/_favicon')) {
      if (!favicons || url.pathname !== '/_favicon/') return route.abort();
      const pageUrl = url.searchParams.get('pageUrl');
      if (!pageUrl || !sites.some((site) => site[2] === pageUrl)) return route.abort();
      const dest = new URL(pageUrl);
      return route.fulfill({
        path: path.join('scripts/store-assets/favicons', dest.hostname + '.png'),
      });
    }
    return route.fulfill({
      path: path.join(dir, url.pathname.slice(1)),
      headers: url.pathname === '/newtab.html' ? { 'Content-Security-Policy': csp } : undefined,
    });
  });
}

// Playwright does not guarantee ordering across separate init scripts.
export function initDemo(
  target: Page | BrowserContext,
  seed: (demo: Demo) => void,
  options: Partial<DemoOptions> = {},
) {
  const data = JSON.stringify({ language: 'ja', sites, ...options });
  return target.addInitScript({
    content: `(${seed.toString()})((${prepareDemo.toString()})(${data}));`,
  });
}

export async function boundingBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('No bounding box for ' + locator);
  return box;
}

// Evaluate on text with an opaque foreground and a solid background.
export function textContrast(element: Element) {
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
  let node = element;
  while (getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement!;
  const a = luminance(getComputedStyle(node).backgroundColor);
  const b = luminance(getComputedStyle(element).color);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export async function openFolderLinks(page: Page, id: string) {
  await page.locator('#actions-' + id).click();
  await page.locator('#open-all-' + id).click();
}
