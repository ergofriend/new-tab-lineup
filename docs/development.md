# Development guide

## Run locally

Run `pnpm install` from the repository root. Start Chrome with `pnpm dev` or Firefox with `pnpm dev:firefox`, then open a new tab in the browser that launches.

Run `pnpm check` to check linting, formatting, and TypeScript types and run the unit tests.

The project explicitly keeps WXT 0.20's indexed-access setting because WXT 0.21 changes the generated TypeScript defaults. Strict mode stays enabled.

For store submissions, see the [release guide](RELEASE.md) and [English and Japanese listing copy](store-listing.md).

## Dependency updates

Dependabot checks npm (pnpm) and GitHub Actions monthly. Dependabot PRs and manual CI runs on `main` run two extra read-only CodeQL jobs for Actions and JavaScript/TypeScript. They check local SARIF reports without uploading them, so GitHub's default setup stays enabled even when it skips a lockfile-only PR.

After successful PR CI, the merge workflow verifies both CodeQL jobs and waits up to ten minutes for any matching default scan already in progress. It reads only trusted code from the default branch and never installs PR dependencies.

Automatic squash merges require one verified Dependabot commit on current `main`, with every update marked patch or minor. Action pins must also have matching version comments. Major, ambiguous, stale or unscanned updates need manual review. Rebase stale PRs through Dependabot before retrying. If the CI or CodeQL workflows are recreated, verify their IDs before updating the merge gate. Releases and store submissions remain manual.

## Run dashboard E2E tests

CI runs four jobs in parallel. One verifies code, one tests Chromium and two split the Firefox test files using Node's test runner. Each browser job builds its extension while Playwright installs the matching browser and system dependencies. Chromium must pass at least 35 tests and the Firefox jobs must pass at least 20 and 15 respectively, with no skips. Changes limited to `README.md`, `AGENTS.md` and `docs/` skip browser builds and tests. Manual runs, force pushes and changes without a known base always exercise both browsers.

Run both browsers locally from the repository root:

```sh
pnpm build
pnpm exec wxt build -b firefox
pnpm exec playwright install --no-shell chromium firefox
export CHROME_CHANNEL=chromium
pnpm test:e2e
```

On PowerShell, use `$env:CHROME_CHANNEL = 'chromium'` in place of `export`. The Chromium channel runs the full browser in headless mode so keyboard focus matches the desktop browser. On Ubuntu, add `--with-deps` to the install command to install system libraries and Japanese fonts as CI does.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox with simulated extension APIs. Node runs up to two files at a time to limit concurrent browser launches. To run one browser, set `E2E_BROWSER=chromium` or `E2E_BROWSER=firefox` before `pnpm test:e2e`. Only that target's build and browser are required. Leave the variable unset to cover both.

To reproduce a Firefox job, also set `NODE_OPTIONS="--test-reporter=tap --test-shard=1/2"` or use `2/2` for the second job. Unset `NODE_OPTIONS` afterwards to run the full suite. When adding or renaming a test file, check both shards because Node assigns files by position. Update the minimum pass counts in `.github/workflows/ci.yml` if the distribution changes.

## Load the extension in your Chrome profile

1. Run `pnpm build`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.

## Generate store screenshots

After installing dependencies, run the following command from the repository root:

```sh
pnpm store:images
```

The command installs the Playwright browsers, generates the artwork, builds both versions of the extension, and captures the screenshots. Running it again overwrites files with the same names. The first browser download requires an internet connection.

Screenshots are saved in `store-assets/<browser>/<language>/`, where the browser is `chrome` or `firefox` and the language is `ja` or `en`. Each directory contains three 1280 × 800 PNGs captured in dark mode, for a total of 12 screenshots.

| File               | Scene                                             |
| ------------------ | ------------------------------------------------- |
| `01-dashboard.png` | The new tab dashboard                             |
| `02-search.png`    | Search results for Kyoto in the selected language |
| `03-folders.png`   | Scrolled bookmark folder in dark mode             |

The capture also refreshes the English Chrome images in `docs/images/` for the README. The sample shows three rows per folder, enables URLs, scrolls the first card, returns to its top, and then switches to five rows. Settings and previews are in `.output/page-limit/<browser>/<language>/`. Run `node scripts/store-assets/capture.mjs --light` after building both browsers for light previews in `.output/store-light/` and `.output/page-limit-light/`.

The command also writes a 128 × 128 listing icon and a 440 × 280 promotional image to `store-assets/chrome/`, and 32 × 32 and 64 × 64 icons to `store-assets/firefox/`. The icons in `public/icon/` are bundled with the extension.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox. Each capture uses an isolated browser context with fixed sample data for the extension APIs. Requests for sites and icons are handled locally.

### Change the sample sites and favicons

Edit [demo.mjs](../scripts/store-assets/demo.mjs) to change the sites, folders, and their English and Japanese titles. When adding or replacing a site, save its favicon in [favicons](../scripts/store-assets/favicons/) as `<hostname>.png`. Use the full hostname, including any subdomain such as `www.`.

The capture script waits for visible favicons to load before taking each screenshot. If you change the search query or the number of sample entries, update the matching interactions and assertions in [capture.mjs](../scripts/store-assets/capture.mjs). Run `pnpm store:images` again to regenerate the images.

For listing image specifications, see the [Chrome Web Store documentation](https://developer.chrome.com/docs/webstore/images) and the [Firefox Extension Workshop](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
