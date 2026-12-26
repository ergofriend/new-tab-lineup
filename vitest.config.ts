import { configDefaults, defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// Opt in only files that need no extension APIs, global stubs or mutable module state.
const pure = [
  'entrypoints/newtab/__tests__/{chrome-locales,favicon-contrast,folder-grid,search,shortcuts}.test.ts',
  'scripts/ci/__tests__/{dependabot-merge,patch-release}.test.ts',
];

export default defineConfig({
  test: {
    pool: 'threads',
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      '**/{pnpm-lock.yaml,pnpm-workspace.yaml,tsconfig*.json,wxt.config.*}',
      '**/.wxt/**',
      '**/docs/store-listing.md',
    ],
    projects: [
      {
        extends: true,
        resolve: { tsconfigPaths: true },
        test: { name: 'pure', include: pure, isolate: false },
      },
      {
        extends: true,
        plugins: [WxtVitest()],
        test: { name: 'isolated', exclude: [...configDefaults.exclude, ...pure] },
      },
    ],
  },
});
