import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: ({ browser }) => ({
    name: 'New Tab Lineup',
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
