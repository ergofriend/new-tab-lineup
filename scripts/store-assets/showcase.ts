import type { DemoSite, Showcase } from './demo.ts';

// Fictional search feature project. All icons are served from the local fixture directory.
export const sites: DemoSite[] = [
  [
    '検索パネル · デザインレビュー',
    'Search panel · Design review',
    'https://figma.com/design/search-panel',
  ],
  [
    'プルリクエスト · dashboard',
    'Pull requests · dashboard',
    'https://github.com/example/dashboard/pulls',
  ],
  [
    'useDeferredValue – React',
    'useDeferredValue – React',
    'https://react.dev/reference/react/useDeferredValue',
  ],
  [
    'AbortController – Web API | MDN',
    'AbortController – Web APIs | MDN',
    'https://developer.mozilla.org/en-US/docs/Web/API/AbortController',
  ],
  [
    'TypeScript の型の絞り込み',
    'TypeScript: Narrowing',
    'https://typescriptlang.org/docs/handbook/2/narrowing.html',
  ],
  [
    'React の検索入力をデバウンスする',
    'Debouncing a search input in React',
    'https://stackoverflow.com/questions/tagged/debounce',
  ],
  [
    '次の描画までの応答性を改善する',
    'Optimize Interaction to Next Paint',
    'https://web.dev/articles/optimize-inp',
  ],
  [
    'キーボード操作のテスト | Playwright',
    'Keyboard testing | Playwright',
    'https://playwright.dev/docs/api/class-keyboard',
  ],
  [
    '本番環境用のビルド | Vite',
    'Building for Production | Vite',
    'https://vite.dev/guide/build.html',
  ],
  [
    'プレビューデプロイ – Vercel',
    'Preview deployments – Vercel',
    'https://vercel.com/docs/deployments',
  ],
  [
    '検索をクリアした後のフォーカス修正',
    'Fix focus after clearing search',
    'https://linear.app/example/issue/WEB-82',
  ],
  [
    '検索のユーザビリティ調査メモ',
    'Search usability study – Notes',
    'https://docs.google.com/document/d/example',
  ],
  [
    'コンボボックスのパターン | WAI-ARIA',
    'Combobox Pattern | WAI-ARIA',
    'https://w3.org/WAI/ARIA/apg/patterns/combobox/',
  ],
  [
    'ビュー遷移 | Can I use',
    'View Transitions | Can I use',
    'https://caniuse.com/view-transitions',
  ],
  [
    'リングの幅 – Tailwind CSS',
    'Ring width – Tailwind CSS',
    'https://tailwindcss.com/docs/ring-width',
  ],
  ['Inter – Google Fonts', 'Inter – Google Fonts', 'https://fonts.google.com/specimen/Inter'],
  ['fuse.js – npm', 'fuse.js – npm', 'https://npmjs.com/package/fuse.js'],
  [
    '配列を更新する – React',
    'Updating Arrays in State – React',
    'https://react.dev/learn/updating-arrays-in-state',
  ],
  [
    'KeyboardEvent.key – MDN',
    'KeyboardEvent.key – MDN',
    'https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/key',
  ],
  [
    'リリース · microsoft/playwright',
    'Releases · microsoft/playwright',
    'https://github.com/microsoft/playwright/releases',
  ],
  ['検索欄のデザイン · Figma', 'Search field · Figma', 'https://figma.com/design/search-field'],
  [
    '検索入力の使い方 · MDN',
    'Using search inputs · MDN',
    'https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/search',
  ],
];

export const showcase: Showcase = {
  open: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  closed: [8, 9, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 3, 4, 5, 0, 1],
  frequent: [
    [1, 'GitHub'],
    [0, 'Figma'],
    [3, 'MDN Web Docs'],
    [2, 'React'],
    [11, 'Google Docs'],
    [12, 'W3C'],
    [8, 'Vite'],
    [9, 'Vercel'],
    [5, 'Stack Overflow'],
    [6, 'web.dev'],
  ],
  bar: [
    [1, 'GitHub'],
    [10, 'Linear'],
    [0, 'Figma'],
    [3, 'MDN Web Docs'],
    [7, 'Playwright'],
    [9, 'Vercel'],
  ],
  folders: [
    ['1', 'デザインシステム', 'Design system', [0, 15, 14, 12]],
    ['2', '開発ツール', 'Engineering', [1, 7, 8, 9, 19]],
    ['3', 'あとで読む', 'Reading list', [6, 13, 20]],
  ],
};
