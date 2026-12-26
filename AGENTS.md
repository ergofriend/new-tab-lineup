# AGENTS.md

See the [development guide](docs/development.md) for setup. Edit the source files. WXT generates `.wxt/` and `.output/`.

## Implementation

- Render the new tab with Preact from the single `#app` root in `entrypoints/newtab/index.html`. Keep Japanese as the default UI language. Add user-facing text and formatting to `shared/i18n/ja.ts` and `shared/i18n/en.ts`. Read `messages.value` while rendering so language changes update the page.
- Keep startup in `entrypoints/newtab/main.tsx`. Compose views, connect features and coordinate keyboard events in `app/`. Keep each feature's signals, actions, JSX and CSS together in `features/`. Use `ui/` for reusable presentation and callbacks. Load styles through `style.css`.
- Use `shared/browser/` for browser data and navigation, `shared/search.ts` for ranking and `shared/urls.ts` for URL policy. Keep `shared/`, `entrypoints/background/` and `entrypoints/theme.ts` independent of the new tab and Preact.
- Render titles and URLs as text in JSX. Validate link destinations with `isNavigableUrl` before setting `href` or opening a URL. Key dynamic lists by stable identity. Use refs for focus, layout and native browser controls. Reflect search suggestion selection in ARIA attributes and ignore keyboard shortcuts during IME composition.
- Deduplicate search results by normalized URL. Give open tabs the highest priority, followed by recently closed tabs, bookmarks, and history. Show local matches first and apply history results only to the latest query. When the user presses Enter, process pending input before opening a result.
- Batch refreshes triggered by browser events while the page is visible. Resynchronize when the page becomes visible again. Exclude the browser's own new tab page and the extension's new tab page from tab lists.
- Use `wxt/browser` for extension APIs. Account for differences between Chrome and Firefox when retrieving favicons and the bookmarks bar. Route internal URLs such as `chrome://` through `openEntry`.

## Quick checks

- After edits, run `pnpm lint --format agent` for lint and type errors. Run `pnpm test --since-last-run` for affected tests or give `pnpm test` a test filename.
- Run `pnpm test` if the selection is empty or uncertain, including after changes to configuration or files read at runtime. Use `--last-failed` only to retry failures without further edits.

## Verification

- Add tests for features and bug fixes in `entrypoints/newtab/__tests__/`. Use `fakeBrowser` for extension API tests and reset it before each test.
- Run `pnpm check` before finishing. Also run `pnpm build` after changing `wxt.config.ts` or the entry point configuration.
