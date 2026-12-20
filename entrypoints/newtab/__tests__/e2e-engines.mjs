import path from 'node:path';
import { chromium, firefox } from '@playwright/test';
import { prepareDemo, sites } from '../../../scripts/store-assets/demo.mjs';

const selected = process.env.E2E_BROWSER;
export const engines = [chromium, firefox].filter(
  (engine) => selected === undefined || engine.name() === selected,
);
if (engines.length === 0) {
  throw new Error('E2E_BROWSER must be chromium or firefox when set');
}

export function launch(engine, chromiumOptions = {}) {
  return engine.launch(
    engine === chromium ? { channel: process.env.CHROME_CHANNEL, ...chromiumOptions } : {},
  );
}

export function buildName(engine) {
  return engine === chromium ? 'chrome-mv3' : 'firefox-mv2';
}

export function serveBuild(target, engine, { favicons = false, allow } = {}) {
  return target.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost' || (allow && !allow.test(url.pathname)))
      return route.abort();
    if (url.pathname.startsWith('/_favicon')) {
      if (!favicons || url.pathname !== '/_favicon/') return route.abort();
      const dest = new URL(url.searchParams.get('pageUrl'));
      if (!sites.some((site) => site[2] === dest.href)) return route.abort();
      return route.fulfill({
        path: path.join('scripts/store-assets/favicons', dest.hostname + '.png'),
      });
    }
    return route.fulfill({ path: path.join('.output', buildName(engine), url.pathname.slice(1)) });
  });
}

// Playwright does not guarantee ordering across separate init scripts.
export function initDemo(target, seed, options = {}) {
  const data = JSON.stringify({ language: 'ja', sites, ...options });
  return target.addInitScript({
    content: `(${prepareDemo.toString()})(${data});(${seed.toString()})();`,
  });
}
