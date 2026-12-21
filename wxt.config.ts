import { defineConfig } from 'wxt';
import { fileURLToPath } from 'node:url';

// Sonner 2.0.8 appends an empty style element, then fills it with its bundled CSS.
const emptyStyle = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";
const sonnerStyle = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";
const extensionCsp = "script-src 'self'; object-src 'none'; img-src 'self' data:";
const productionCsp = [
  "default-src 'none'",
  extensionCsp,
  "style-src 'self' " + emptyStyle + ' ' + sonnerStyle,
  "connect-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  // WXT shares these aliases with Vite and the generated TypeScript config.
  alias: { react: 'node_modules/preact/compat', 'react-dom': 'node_modules/preact/compat' },
  zip: { excludeSources: ['design-previews/**', 'store-assets/**', 'docs/images/**'] },
  hooks: {
    'build:publicAssets': (wxt, files) => {
      if (wxt.config.browser !== 'chrome') return;
      for (const locale of ['en', 'ja']) {
        const path = `_locales/${locale}/messages.json`;
        files.push({
          relativeDest: path,
          absoluteSrc: fileURLToPath(new URL(`./chrome/${path}`, import.meta.url)),
        });
      }
    },
  },
  manifest: ({ browser, command }) => ({
    // WXT adds its dev server before converting this object to Firefox's MV2 string.
    content_security_policy: {
      extension_pages: command === 'serve' ? extensionCsp : productionCsp,
    },
    name: browser === 'chrome' ? '__MSG_extensionName__' : 'New Tab Lineup',
    omnibox: { keyword: 'nt' },
    ...(browser === 'chrome' && { default_locale: 'en' }),
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'new-tab-lineup@ergofriend.github.io',
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
    description:
      browser === 'chrome'
        ? '__MSG_extensionDescription__'
        : 'Minimal, fast new tab page with unified search across open tabs, recently closed tabs, bookmarks, history, and top sites.',
    permissions: [
      'tabs',
      'storage',
      'bookmarks',
      'history',
      'sessions',
      'topSites',
      ...(browser === 'firefox' ? [] : ['favicon']),
    ],
  }),
});
