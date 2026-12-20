import { defineConfig } from 'wxt';
import { fileURLToPath } from 'node:url';

export default defineConfig({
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
  manifest: ({ browser }) => ({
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
      // Tab icon URLs can point to external hosts. Use the local fallback in that case.
      content_security_policy: "script-src 'self'; object-src 'none'; img-src 'self' data:",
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
