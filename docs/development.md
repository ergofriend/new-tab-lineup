# Development guide

## Run locally

Run `pnpm install` from the repository root. Start Chrome with `pnpm dev` or Firefox with `pnpm dev:firefox`, then open a new tab in the browser that launches.

Run `pnpm check` to check linting, formatting, and TypeScript types and run the unit tests.

The project explicitly keeps WXT 0.20's indexed-access setting because WXT 0.21 changes the generated TypeScript defaults. Strict mode stays enabled.

For store submissions, see the [release guide](RELEASE.md) and [English and Japanese listing copy](store-listing.md).

## New tab code

`entrypoints/newtab/main.tsx` mounts the new tab once inside `#app`. It connects the features and coordinates page-wide keyboard shortcuts. `index.html` loads the theme before first paint. Preact owns the visible page, including dialogs, previews and notifications.

- `settings.ts` writes preferences to storage before publishing them through Preact Signals. `settings-panel.tsx` mounts once. Each switch and menu reads its own signal. `setting-menu.tsx` handles keyboard navigation and focus.
- `dashboard.ts` batches updates to open tabs and closed sessions. `panels.tsx` and `search-box.tsx` share `EntryRow` from `entry-row.tsx`. Stable keys keep rows and favicons in place during title changes.
- `main.tsx` combines the tab and session signals with the bookmark index for search. A language change translates visible results without querying history again.
- `language.ts` exposes the new tab's display language. Keep the background worker independent of Preact by passing the browser locale to `fetchClosedTabs`. Page subscriptions live for the lifetime of the document. Keep temporary UI state in its component so Preact can release it on unmount.
- `bookmarks.ts` publishes the bar, folders and search index from the same bookmark read. `bookmark-section.tsx` restores focus after a reorder or removal. Each `BookmarkCard` keeps its own path and scroll position. `bookmark-members.tsx` renders rows in batches of 48 and stops watching the list on unmount.
- `bulk-open.tsx` confirms and opens links in batches. It checks the selected destinations again when the tab returns to the foreground. `legacy-folders.tsx` handles folders saved by older versions. Both use `dialogs.tsx` for confirmation.
- `toaster.tsx` manages active messages, translation and clipboard actions. `notifications.tsx` loads Sonner on first use. Pass a lookup by ID to Sonner so dismissed file paths stay out of its history.
- `dom.ts` provides layout and focus helpers. `setting-menu.tsx` and `url-tooltip.tsx` call `loadPositioning()` to load Floating UI on demand. Disconnect observers and temporary event listeners when the owning component unmounts.
- `scheduling.ts` groups rapid events with `debounce` and layout updates with `onNextFrame`. Give independent data sources separate request guards. Check `isCurrent()` after awaiting a read and invalidate it when the user clears or cancels the operation. Dashboard panels keep the most recent successful read so a failed refresh can leave useful results in place.

## Dependency updates

Pin direct dependencies to exact stable versions. Keep the three-day minimum release age, regenerate the lockfile with the pinned pnpm version, and run `pnpm audit` and `pnpm check`. The shared MIT notice in `public/Preact-Signals-LICENSE.txt` covers `@preact/signals` and `@preact/signals-core`.

Sonner imports React and React DOM. WXT maps both imports to `preact/compat`. The matching `sonner>` overrides in `pnpm-workspace.yaml` prevent pnpm from installing a second renderer.

Production builds restrict scripts and network access in `wxt.config.ts`. Sonner inserts an empty style element and fills it with its bundled stylesheet. Both states have explicit SHA-256 hashes. After a Sonner update, rebuild both browsers and run the notification tests with the packaged policy. If the CSS changes, inspect the new stylesheet and update `sonnerStyle` to match the reviewed CSS. The browser console shows the required hash when it blocks a style.

Dependabot checks npm (pnpm) and GitHub Actions monthly. A new PR CI run triggers the auto-merge workflow (`workflow_run: requested`). The auto-merge workflow can request auto-merge on its first attempt. Rerunning either workflow preserves manual cancellations.

Automatic squash merges require one verified Dependabot commit on current `main`, only patch or minor updates, and matching version comments for action pins. The read-only `CI gate` rechecks queued updates using the PR's base revision. Review major or ambiguous updates manually. Ask Dependabot to rebase stale PRs. Releases and store submissions remain manual.

## Required checks

Enable squash merging and auto-merge in the repository settings. After `CI gate` runs on `main`, add a separate branch ruleset targeting `main`. Require `CI gate` from **GitHub Actions** and require branches to be up to date before merging. Limit the direct-push bypass to the owner. Keep the existing history and release-tag protections separate.

PRs and manual CI runs, including [patch release candidates](RELEASE.md#automated-github-release-workflow), must pass Verify and all three E2E jobs. GitHub's default CodeQL setup runs independently of `CI gate`.

## Run dashboard E2E tests

Each browser job builds its extension while Playwright installs the matching browser and system dependencies. Chromium must pass at least 77 tests. Two Firefox jobs split the test files using Node's test runner and must pass at least 24 and 53 tests respectively, with no skips. Only regular pushes to `main` with changes limited to `README.md`, `AGENTS.md` and `docs/` skip browser builds and tests. PRs, manual runs, force pushes and changes without a known base always exercise both browsers.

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

Use the Node.js version in `.node-version` and the pnpm version in `package.json`. Run both commands from the repository root.

```sh
pnpm install
pnpm screenshots
```

The command installs Playwright browsers, regenerates the icons, builds both extensions and captures the UI with local sample data. The first browser download needs internet access. Each run overwrites the local images. Nothing is uploaded to GitHub or the stores. `pnpm store:images` runs the same command.

The 12 dark-mode screenshots are in `store-assets/{chrome,firefox}/{en,ja}/`. Each directory has three 1280 × 800 PNGs.

| File               | Scene                                                 |
| ------------------ | ----------------------------------------------------- |
| `01-dashboard.png` | Dashboard with ten open tabs                          |
| `02-search.png`    | Results for `Search` in English or `検索` in Japanese |
| `03-folders.png`   | Three bookmark folders with the first scrolled        |

- `docs/images/` contains the English Chrome dashboard and search images for the README and user guide, plus `social-preview.png` (1280 × 640) for manual upload in the GitHub repository settings.
- `store-assets/chrome/` contains the 128 × 128 listing icon and 440 × 280 promotional image. `store-assets/firefox/` contains the 32 × 32 and 64 × 64 icons. Both extensions bundle the icons in `public/icon/`.
- For light-mode previews, run `node scripts/store-assets/capture.ts --light` after `pnpm screenshots`. Look in `.output/store-light/`.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox. Each capture uses an isolated browser context and serves sites and icons locally.

### Change the sample sites and favicons

Edit [showcase.ts](../scripts/store-assets/showcase.ts) to change the screenshot data. Keep the test fixtures in [demo.ts](../scripts/store-assets/demo.ts) separate. For each new site, save its favicon in [favicons](../scripts/store-assets/favicons/) as `<hostname>.png`, including any subdomain such as `www.`.

If you change the search query or the number of sample entries, update the matching interactions and assertions in [capture.ts](../scripts/store-assets/capture.ts). Run `pnpm screenshots` again to regenerate the images.

For listing image specifications, see the [Chrome Web Store documentation](https://developer.chrome.com/docs/webstore/images) and the [Firefox Extension Workshop](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
