# Prepare a store submission

## Build the packages

Use a clean checkout of the commit you intend to submit. For an update, set a new version in `package.json` before building. Record the commit and version together so the extension and its review source can be traced to the same revision. The commands below were tested with Node.js 26.15.1 and pnpm 12.30.1.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec wxt prepare
pnpm check
pnpm zip
pnpm exec wxt zip -b firefox
```

WXT writes three files to `.output/`. Replace `<version>` with the version in `package.json`.

| File                                   | Destination                       |
| -------------------------------------- | --------------------------------- |
| `new-tab-lineup-<version>-chrome.zip`  | Chrome Web Store package upload   |
| `new-tab-lineup-<version>-firefox.zip` | Firefox Add-ons extension upload  |
| `new-tab-lineup-<version>-sources.zip` | Firefox source-code review upload |

Open both extension ZIPs. Each must contain `manifest.json` at the root, `newtab.html`, and the scripts, styles, and icons the build references. Check the version and target (Chrome MV3, Firefox MV2). The source ZIP should include `entrypoints/`, `public/icon/`, `wxt.config.ts`, `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml`. To reproduce the Firefox build, extract that ZIP and run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm exec wxt prepare`, and `pnpm exec wxt build -b firefox`. The resulting extension is in `.output/firefox-mv2/`.

### Automated GitHub Release workflow

On GitHub, open **Actions → Patch release → Run workflow**, select `main`, and enter the next patch version without a `v` (for example, `0.2.1` after `v0.2.0`). This publishes a **GitHub Release only**. No store credentials or personal access token are needed.

1. The workflow checks the current `main` revision and latest stable release, then updates only `package.json` on a temporary `release-check-<run-id>-<attempt>` branch.
2. It runs CI on the candidate. GitHub [excludes manually dispatched jobs from required checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks#checks-from-some-workflow-jobs-are-not-evaluated). After Verify, all browser tests and `CI gate` pass, CI records a `CI gate` **commit status** on the tested SHA. Patch release checks the latest status, its GitHub Actions author and its link to this exact run and attempt.
3. It advances `main` to the tested commit, creates the tag and deletes the temporary branch in one operation. If `main` moved, the candidate changed or the tag already exists, the operation fails.
4. It dispatches Release on that tag with the successful CI run ID and waits for publication. These explicit dispatches are necessary because [pushes made with the workflow token do not trigger workflows](https://docs.github.com/en/actions/concepts/security/github_token).

If GitHub reports that `CI gate` is expected, follow the CI link in the Patch release log. Check **Report release candidate status** and its link to the current run attempt. Keep the required check and its GitHub Actions source in place.

If interrupted, check the child runs linked in the log and the Releases page first. If the tag has no published release or partial draft and no child run is still active, start a **new** Patch release run on `main` with the **same** target version. If the version bump already reached `main`, it reruns CI there. Otherwise it prepares a fresh candidate. An existing tag must point to that exact revision. If it points elsewhere or a partial draft exists, inspect the original run before proceeding. Never retarget a published tag.

### Local alternative

Only the repository owner can use the direct-push exception for an untested commit. Prefer **Patch release** to run the required checks before updating `main`.

From a clean, up-to-date `main` checkout, run `pnpm check` first, then bump `package.json`, create the release commit, and tag `vX.Y.Z` in one step with `pnpm version` (`patch`, `minor`, or `major`; add `-m "chore: bump version to %s"` if you want a custom commit message). Push the branch and tag to trigger `.github/workflows/release.yml`:

```sh
pnpm check
pnpm version patch
git push origin main --follow-tags
```

The workflow checks that the tag matches `package.json`, runs `pnpm check`, builds the three ZIP archives, verifies both manifests, and generates `SHA256SUMS.txt`. A separate job attests all four files. Only then can the publish job download the same artifact by ID and create the GitHub Release. Manual Release runs build artifacts only by default. Manual publication requires a version tag and `publish_ci_run` identifying a successful manually dispatched CI run on the same current `main` commit. After downloading release assets, verify them with `sha256sum -c SHA256SUMS.txt`.

The build uses `ubuntu-24.04`. Only attestation and publication run on [`ubuntu-slim`](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#single-cpu-runners), with 5- and 10-minute limits respectively. Both jobs consume the same build artifact. Publication regenerates the checksum list in the expected order and checks the entire file before creating the release.

For the optional [manual store workflow](STORE_SUBMISSION.md), choose a published, attested release from the history of `main`. [Retry the same tag](STORE_SUBMISSION.md#live-submission-and-recovery) to skip stores that already have that version in review or published. Releases through v0.2.0 lack attestations. For those versions, prepare a new release or use the dashboard instructions below.

## Refresh listing images

Run [`pnpm screenshots`](development.md#generate-screenshots) locally before preparing the release commit. Review the generated images and upload them manually to each store. The submission workflow only sends packages.

## Submit to Chrome

1. Open the [Chrome developer dashboard](https://chrome.google.com/webstore/devconsole). Create a new item for the first release or open the existing item for an update. Upload the Chrome ZIP.
2. The Chrome ZIP provides the listing name and short description in English (default) and Japanese through `_locales/`. Enter the corresponding [full description](store-listing.md) for each language in the dashboard.
3. Select the corresponding screenshots from `store-assets/chrome/en/` and `store-assets/chrome/ja/`. The listing icon and small promotional image are in `store-assets/chrome/`.
4. Complete the single-purpose, permissions, remote-code, and data-use fields for the build being submitted. Verify that the [privacy policy](https://github.com/ergofriend/new-tab-lineup/blob/main/docs/PRIVACY_POLICY.md) is publicly accessible while signed out. Preview the listing, choose distribution, and submit it for review. [Chrome privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)

## Submit to Firefox

Check the packaged Firefox manifest for the add-on ID `new-tab-lineup@ergofriend.github.io` and `browser_specific_settings.gecko.data_collection_permissions.required` set to `["none"]`. The current build processes browser records locally and blocks external image requests from the new tab page. Keep the same add-on ID for updates and review the declaration if the extension's data handling changes. [Mozilla data collection guidance](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/)

1. Open the [Firefox Add-ons developer hub](https://addons.mozilla.org/developers/). For a public listing, choose distribution on addons.mozilla.org and upload the Firefox extension ZIP.
2. Supply the matching sources ZIP for the bundled TypeScript code. Include the Node.js and pnpm versions used and the Firefox reproduction commands above in the reviewer notes.
3. Add the localized listing text, screenshots from `store-assets/firefox/{en,ja}/`, the listing icon, and the public privacy policy. Review the validator output and submit for review. [Mozilla submission guide](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/)
