# Development guide

## Run locally

Run `pnpm install` from the repository root. Start Chrome with `pnpm dev` or Firefox with `pnpm dev:firefox`, then open a new tab in the browser that launches.

Run `pnpm check` to check linting, formatting, and TypeScript types and run all unit tests. Oxlint runs the lint rules and type checks together using tsrs. For types alone, run `pnpm typecheck`.

Vitest isolates test files by default and provides WXT's mock extension APIs. Only the stateless files listed in `vitest.config.ts` share workers. Move a file out of that list before adding global stubs, module mocks, fake timers or extension APIs.

For repeated local runs, point `NODE_COMPILE_CACHE` at a private directory such as `node_modules/.cache/node`. The first run populates it. Leave it unset for V8 coverage.

The project explicitly keeps WXT 0.20's indexed-access setting because WXT 0.21 changes the generated TypeScript defaults. Strict mode stays enabled.

For store submissions, see the [release guide](RELEASE.md) and [English and Japanese listing copy](store-listing.md).

## New tab code

WXT starts the page in [entrypoints/newtab](../entrypoints/newtab/). `index.html` loads the theme before first paint. `main.tsx` creates one page per document, mounts Preact in `#app` and registers page-wide events. `style.css` imports the base styles, common controls and feature styles in that order. Keep styles alongside the components that use them.

### Where to make a change

| Change                                           | Start in                                                                 | Responsibility                                                                                                                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page layout, feature wiring or keyboard priority | [app/](../entrypoints/newtab/app/)                                       | `new-tab.tsx` composes the view, `page.ts` connects signals and actions, and `keyboard.ts` routes shortcuts after the preview mounts.                                                             |
| Bookmark bar, folders or bulk actions            | [features/bookmarks/](../entrypoints/newtab/features/bookmarks/)         | `bookmark-state.ts` publishes the bar, folders and search index from one read. Cards keep their original scroll positions. `legacy-storage.ts` reads and removes folders saved by older versions. |
| Open tabs, recent sessions or top sites          | [features/dashboard/](../entrypoints/newtab/features/dashboard/)         | `dashboard-state.ts` batches updates and keeps the latest successful read per panel. `panels.tsx` restores focus after reordering or removing rows.                                               |
| Search box and suggestions                       | [features/search/](../entrypoints/newtab/features/search/)               | The search input handles arrows and Enter. `search-state.ts` flushes pending input, shows local matches and applies only the latest history response.                                             |
| Preferences and menus                            | [features/settings/](../entrypoints/newtab/features/settings/)           | `settings-state.ts` watches shared preferences. `display-styles.ts` resolves presets and custom overrides. `page-limit.ts` handles both storage formats for folder row counts.                    |
| Toasts and clipboard actions                     | [features/notifications/](../entrypoints/newtab/features/notifications/) | `toaster.tsx` owns the active messages. `notifications.tsx` loads Sonner on demand. Resolve content by ID to keep dismissed file paths out of Sonner's history.                                   |
| Reusable controls and presentation               | [ui/](../entrypoints/newtab/ui/)                                         | Share rows, favicons, dialogs, language, shortcuts and focus helpers here. Menus and URL previews use the same lazy Floating UI import.                                                           |

### Dependencies and lifetimes

[Bookmark cards](../entrypoints/newtab/features/bookmarks/bookmark-card.tsx) keep their lists mounted and open the dialog at the root or a selected child. The dialog uses [use-folder.ts](../entrypoints/newtab/features/bookmarks/use-folder.ts) to restore each parent’s scroll position, filter and focus when navigating back. Both render up to 48 entries directly. Larger folders load [TanStack Virtual](../entrypoints/newtab/features/bookmarks/virtual-rows.ts) on demand. Keep the fixed row height and gap in CSS. The virtualizer observes the list size, and the view keeps keyboard destinations mounted. In expanded folders, [folder-grid.ts](../entrypoints/newtab/features/bookmarks/folder-grid.ts) maps visible rows to bookmark indexes in column order. Each page fills the available height before moving to the next column. The DOM keeps the original bookmark order for Tab navigation. [use-folder-grid.ts](../entrypoints/newtab/features/bookmarks/use-folder-grid.ts) measures the list and restores its position when page dimensions change. Search and bulk opening use the bookmark tree independently of the rendered rows. If an extension update removes the lazy chunk, the list falls back to rendering every entry.

Block bulk opening as soon as the bookmark tree changes. During a visibility refresh, check the selected links against the latest tree before starting the next batch.

Connect features in `app/`. Pass a read-only signal, a callback or a child component when one feature needs input from another. For example, the settings feature supplies the top-sites selector that the dashboard renders. Keep `ui/` independent of the features.

[shared/](../shared/) is accessible through `@/shared/`. It contains browser adapters, entry identities, URL policy, search ranking, scheduling and the first-paint theme. The [background worker](../entrypoints/background/) uses the same ranking and URL checks as the new tab. It reads only the bookmark search index and uses the browser locale for closed windows. Oxlint checks import cycles and protects these boundaries. Node runs E2E tests directly, so use relative paths with explicit extensions in those tests.

Browser subscriptions live for the document's lifetime. Release component observers and temporary listeners on unmount. Use a separate request guard for each independent source. Check `isCurrent()` after an asynchronous read and invalidate pending reads when the user cancels. `debounce` groups bursts of browser events and `onNextFrame` batches layout work.

### Theme colors

[app/colors.css](../entrypoints/newtab/app/colors.css) defines the light palette on `:root` and overrides it on `:root[data-theme='dark']`. Keep shared colors and shadows there so both themes are ready at first paint. Use the variable for the role even when two roles share a value.

| Where the color appears                           | Use                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| Page, dashboard card, dialog or menu              | `--page-bg`, `--surface`, `--surface-elevated`, respectively     |
| Segmented control track and selected option       | `--surface-inset` and `--surface-selected`                       |
| Main text, secondary text, secondary text on tint | `--text`, `--text-muted`, `--text-muted-strong`, respectively    |
| Text on a `--text` fill, such as the bulk action  | `--text-inverse` so the page background can change independently |
| Borders and keyboard focus                        | `--border` or `--border-strong` for edges, `--accent` for focus  |

Keep component-specific mixes in the feature stylesheet. For example, [settings.css](../entrypoints/newtab/features/settings/settings.css) blends the dialog and inset surfaces for General. Use OKLab for near-neutral mixes to avoid a red tint in Chromium 156. Check text contrast in both themes, including hover and focus states.

### Display styles

The three style cards and the row and scroll controls use native radio groups. Changes apply immediately. `display-styles.ts` matches the visible dashboard rows, folder rows and scroll mode against the presets. A match selects the preset and preserves the last distinct layout for Custom. URL visibility, theme, language and open-tab visibility stay independent.

Older profiles can have individual settings, including folder row counts in extension storage. Preserve those values when reading or switching styles. A new custom layout stores the three visible layout values together in `display-style`. When edits to individual settings match a preset, `legacyCustom` keeps the prior combination available while the individual keys still determine the visible layout. Read `show-urls` separately, falling back to the embedded URL preference in older snapshots until the next change.

### Japanese and English text

Add labels, accessible names and formatters to [ja.ts](../shared/i18n/ja.ts) and [en.ts](../shared/i18n/en.ts). The Japanese catalog defines the keys and formatter signatures. TypeScript checks the English catalog against them. Keep the two language names in their own languages in [index.ts](../shared/i18n/index.ts).

Read `messages.value` from [ui/language.ts](../entrypoints/newtab/ui/language.ts) inside a component or event handler. For a notification, pass a function such as `showStatus((text) => text.bulk.opened(count))` so a visible toast can switch languages. Use the small `search` export for strings shared with the omnibox. The worker uses the browser locale and the new tab honors the user's language preference. Chrome's extension name and description stay in `chrome/_locales/`.

`pnpm check` runs the project rules with `pnpm lint` and checks for hardcoded JSX text and labels with `pnpm lint:i18n`. The second pass uses only Oxlint's built-in JSX literal rule so React-specific defaults do not flag Preact signal updates.

## Dependency updates

Pin direct dependencies to exact stable versions. Keep the three-day minimum release age, regenerate the lockfile with the pinned pnpm version, and run `pnpm audit` and `pnpm check`. The shared MIT notice in `public/Preact-Signals-LICENSE.txt` covers `@preact/signals` and `@preact/signals-core`.

Sonner imports React and React DOM. WXT maps both imports to `preact/compat`. The matching `sonner>` overrides in `pnpm-workspace.yaml` prevent pnpm from installing a second renderer.

Production builds restrict scripts and network access in `wxt.config.ts`. Sonner inserts an empty style element and fills it with its bundled stylesheet. Both states have explicit SHA-256 hashes. After a Sonner update, rebuild both browsers and run the notification tests with the packaged policy. If the CSS changes, inspect the new stylesheet and update `sonnerStyle` to match the reviewed CSS. The browser console shows the required hash when it blocks a style.

Dependabot checks npm (pnpm) and GitHub Actions monthly. A new PR CI run triggers the auto-merge workflow (`workflow_run: requested`). The auto-merge workflow can request auto-merge on its first attempt. Rerunning either workflow preserves manual cancellations.

Automatic squash merges require one verified Dependabot commit on current `main`, only patch or minor updates, and matching version comments for action pins. The read-only `CI gate` rechecks queued updates using the PR's base revision. Review major or ambiguous updates manually. Ask Dependabot to rebase stale PRs. Releases and store submissions remain manual.

## Required checks

Enable squash merging and auto-merge in the repository settings. After `CI gate` runs on `main`, add a separate branch ruleset targeting `main`. Require `CI gate` from **GitHub Actions** and require branches to be up to date before merging. Limit the direct-push bypass to the owner. Keep the existing history and release-tag protections separate.

PRs and manual CI runs, including [patch release candidates](RELEASE.md#automated-github-release-workflow), must pass Verify and all three E2E jobs. GitHub's default CodeQL setup runs independently of `CI gate`.

Verify always checks types, lint rules, formatting and release metadata. For PRs that only edit existing TypeScript files under `entrypoints/`, `shared/` or `scripts/ci/`, Vitest can select tests affected since the verified PR base. Missing history, an empty selection or other changes run all unit tests. Pushes to `main`, manual runs and releases always run the full unit suite.

For a manually dispatched run on a `release-check-<run-id>-<attempt>` branch, a separate job reports the successful gate as a commit status. Only that job has `statuses: write`. It does not check out code. Patch release reads the status before updating `main`. The PR gate stays read-only.

## Run dashboard E2E tests

Each browser job builds its extension while Playwright installs the matching browser and system dependencies. Chromium must pass at least 107 tests. Two Firefox jobs split the test files using Node's test runner and must pass at least 36 and 71 tests respectively, with no skips. Only regular pushes to `main` with changes limited to `README.md`, `AGENTS.md` and `docs/` skip browser builds and tests. PRs, manual runs, force pushes and changes without a known base always exercise both browsers.

Run both browsers locally from the repository root:

```sh
pnpm build
pnpm exec wxt build -b firefox
pnpm exec playwright install --no-shell chromium firefox
export CHROME_CHANNEL=chromium
pnpm test:e2e
```

On PowerShell, use `$env:CHROME_CHANNEL = 'chromium'` in place of `export`. The Chromium channel runs the full browser in headless mode so keyboard focus matches the desktop browser. On Ubuntu, add `--with-deps` to the install command to install system libraries and Japanese fonts as CI does.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox with simulated extension APIs. Node runs the ten `entrypoints/newtab/__tests__/*.e2e.ts` files directly, up to two at a time. Use the Node.js version in `.node-version` for native TypeScript support. To run one browser, set `E2E_BROWSER=chromium` or `E2E_BROWSER=firefox` before `pnpm test:e2e`. Only that target's build and browser are required. Leave the variable unset to cover both.

To reproduce a Firefox job, also set `NODE_OPTIONS="--test-reporter=tap --test-shard=1/2"` or use `2/2` for the second job. Unset `NODE_OPTIONS` afterwards to run the full suite. When adding or renaming a test file, check both shards because Node assigns files by position. Keep the minimum pass counts in `.github/workflows/ci.yml` in sync with the full run so that omitting a file fails CI.

## Load the extension in your Chrome profile

1. Run `pnpm build`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.

## Generate screenshots

Use the Node.js version in `.node-version` and the pnpm version in `package.json`. Make sure a Japanese font such as Noto Sans CJK JP is installed. The capture script checks that Japanese characters render before saving the images. Run both commands from the repository root.

```sh
pnpm install
pnpm screenshots
```

The command installs Playwright browsers, regenerates the icons, builds both extensions and captures the UI with local sample data. The first browser download needs internet access. Each run overwrites the local images. Nothing is uploaded to GitHub or the stores. `pnpm store:images` runs the same command.

The 20 dark-mode screenshots are in `store-assets/{chrome,firefox}/{en,ja}/`. Each directory has five 1280 × 800 PNGs.

| File                     | Scene                                                          |
| ------------------------ | -------------------------------------------------------------- |
| `01-dashboard.png`       | Dashboard with ten open tabs                                   |
| `02-search.png`          | Results for `Search` in English or `検索` in Japanese          |
| `03-folders.png`         | Three bookmark folders with the first scrolled                 |
| `04-expanded-folder.png` | A subfolder with local search, three columns and page controls |
| `05-settings.png`        | Settings with Compact selected and page snapping on            |

- `docs/images/` contains the English Chrome dashboard and search images for the README and [English guide](usage.md), plus `social-preview.png` (1280 × 640) for manual upload in the GitHub repository settings. Both guides link directly to the folder and settings images. The [Japanese guide](usage.ja.md) also uses the Japanese search image in `store-assets/chrome/ja/`.
- `store-assets/chrome/` contains the 128 × 128 listing icon and 440 × 280 promotional image. `store-assets/firefox/` contains the 32 × 32 and 64 × 64 icons. Both extensions bundle the icons in `public/icon/`.
- For light-mode previews, run `node scripts/store-assets/capture.ts --light` after `pnpm screenshots`. Look in `.output/store-light/`.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox. Each capture uses an isolated browser context and serves sites and icons locally.

### Change the sample sites and favicons

Edit [showcase.ts](../scripts/store-assets/showcase.ts) to change the screenshot data. Keep the test fixtures in [demo.ts](../scripts/store-assets/demo.ts) separate. For each new site, save its favicon in [favicons](../scripts/store-assets/favicons/) as `<hostname>.png`, including any subdomain such as `www.`.

If you change the search query or the number of sample entries, update the matching interactions and assertions in [capture.ts](../scripts/store-assets/capture.ts). Run `pnpm screenshots` again to regenerate the images.

For listing image specifications, see the [Chrome Web Store documentation](https://developer.chrome.com/docs/webstore/images) and the [Firefox Extension Workshop](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
