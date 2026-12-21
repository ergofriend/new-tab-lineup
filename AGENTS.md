# AGENTS.md

See the [development guide](docs/development.md) for setup. Edit the source files. WXT generates `.wxt/` and `.output/`.

## Implementation

- Use Preact for settings, bookmark cards, and notifications. Use TypeScript and DOM APIs for the rest of the page. Keep Japanese as the default UI language and provide English equivalents for user-facing text.
- In `entrypoints/newtab/`, keep page-wide state, startup and event priorities in `main.ts`. Keep self-contained UI state and handlers with their feature. Use `dashboard.ts` for panel updates and `search-box.ts` for the search input and suggestion selection. Keep shared search logic in `search.ts`, rendering in `render.ts`, and extension API calls in `services/browser-data.ts`.
- Render titles and URLs as text with JSX or `textContent`. Validate link destinations with `isNavigableUrl` before setting `href` or opening a URL. Use `DocumentFragment` and `replaceChildren` for DOM lists outside Preact roots. Reflect search suggestion selection in ARIA attributes and ignore keyboard shortcuts during IME composition.
- Deduplicate search results by normalized URL. Give open tabs the highest priority, followed by recently closed tabs, bookmarks, and history. Show local matches first and apply history results only to the latest query. When the user presses Enter, process pending input before opening a result.
- Batch refreshes triggered by browser events while the page is visible. Resynchronize when the page becomes visible again. Exclude the browser's own new tab page and the extension's new tab page from tab lists.
- Use `wxt/browser` for extension APIs. Account for differences between Chrome and Firefox when retrieving favicons and the bookmarks bar. Route internal URLs such as `chrome://` through `openEntry`.

## Verification

- Add tests for features and bug fixes in `entrypoints/newtab/__tests__/`. Use `fakeBrowser` for extension API tests and reset it before each test.
- Run `pnpm check` before finishing. Also run `pnpm build` after changing `wxt.config.ts` or the entry point configuration.
