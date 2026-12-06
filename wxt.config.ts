import { defineConfig } from 'wxt';

export default defineConfig({
  zip: { excludeSources: ['design-previews/**'] },
  manifest: ({ browser }) => ({
    name: 'New Tab Lineup',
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
      'Minimal, fast new tab page with unified search across open tabs, recently closed tabs, bookmarks, history, and top sites.',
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
