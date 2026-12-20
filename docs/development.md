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
- `.output/page-limit/` contains settings and folder previews. For optional light-mode previews, run `node scripts/store-assets/capture.mjs --light` after `pnpm screenshots`. Look in `.output/store-light/` and `.output/page-limit-light/`.

Playwright runs the Chrome build in Chromium and the Firefox build in Firefox. Each capture uses an isolated browser context and serves sites and icons locally.

### Change the sample sites and favicons

Edit [showcase.mjs](../scripts/store-assets/showcase.mjs) to change the screenshot data. Keep the test fixtures in [demo.mjs](../scripts/store-assets/demo.mjs) separate. For each new site, save its favicon in [favicons](../scripts/store-assets/favicons/) as `<hostname>.png`, including any subdomain such as `www.`.

If you change the search query or the number of sample entries, update the matching interactions and assertions in [capture.mjs](../scripts/store-assets/capture.mjs). Run `pnpm screenshots` again to regenerate the images.

For listing image specifications, see the [Chrome Web Store documentation](https://developer.chrome.com/docs/webstore/images) and the [Firefox Extension Workshop](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
