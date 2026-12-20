import { chromium, firefox } from '@playwright/test';

const selected = process.env.E2E_BROWSER;
export const engines = [chromium, firefox].filter(
  (engine) => selected === undefined || engine.name() === selected,
);
if (engines.length === 0) {
  throw new Error('E2E_BROWSER must be chromium or firefox when set');
}
