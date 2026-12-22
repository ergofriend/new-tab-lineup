# AGENTS.md

See the [development guide](docs/development.md) for setup. Edit the source files. WXT generates `.wxt/` and `.output/`.

## Implementation

- Render the new tab with Preact from the single `#app` root in `entrypoints/newtab/index.html`. Keep Japanese as the default UI language and provide English equivalents for user-facing text.
- Keep startup and page-wide event priorities in `main.tsx`. Keep state, handlers and JSX with their feature. Use `dashboard.ts` and `bookmarks.ts` for browser updates, `search.ts` for shared search logic, `search-box.tsx` for the input and suggestions, and `services/browser-data.ts` for extension API calls.
- Render titles and URLs as text in JSX. Validate link destinations with `isNavigableUrl` before setting `href` or opening a URL. Key dynamic lists by stable identity. Use refs for focus, layout and native browser controls. Reflect search suggestion selection in ARIA attributes and ignore keyboard shortcuts during IME composition.
- Deduplicate search results by normalized URL. Give open tabs the highest priority, followed by recently closed tabs, bookmarks, and history. Show local matches first and apply history results only to the latest query. When the user presses Enter, process pending input before opening a result.
- Batch refreshes triggered by browser events while the page is visible. Resynchronize when the page becomes visible again. Exclude the browser's own new tab page and the extension's new tab page from tab lists.
- Use `wxt/browser` for extension APIs. Account for differences between Chrome and Firefox when retrieving favicons and the bookmarks bar. Route internal URLs such as `chrome://` through `openEntry`.

## Verification

- Add tests for features and bug fixes in `entrypoints/newtab/__tests__/`. Use `fakeBrowser` for extension API tests and reset it before each test.
- Run `pnpm check` before finishing. Also run `pnpm build` after changing `wxt.config.ts` or the entry point configuration.
