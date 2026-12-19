# Submit a verified release to the stores

Use **Actions → Submit to stores → Run workflow** on `main`. Choose a published tag such as `vX.Y.Z` and `chrome`, `firefox`, or `both`. Keep **Verify only** checked for the first run. Verification contacts GitHub only. It does not access store credentials or test their configuration.

A [tagged release](RELEASE.md) must have GitHub build provenance for both browser ZIPs, the review source ZIP, and `SHA256SUMS.txt`. Releases through v0.2.0 lack this evidence. Use a new tag or the manual dashboard process for those versions. Do not move a tag or replace its assets to bypass a failed check.

Verification-only runs use `ubuntu-slim` with a 10-minute limit. Live submissions stay on `ubuntu-24.04`. Each job fetches GitHub CLI’s default trusted roots once with `gh attestation trusted-root` to avoid concurrent updates to the Sigstore cache. It verifies all four assets in pairs against these fresh roots. Any failure stops the job before it reads the ZIP manifests or submits a package.

## One-time setup

1. Protect `main`, the release tags and workflow files against untrusted changes. Review changes to the submission scripts before deployment. The workflow runs scripts from the selected `main` revision and treats release assets as data.
2. In GitHub **Settings → Environments**, create `chrome-store` and `firefox-store` **before** enabling live submissions. In each, select **Selected branches and tags**, permit only branch `main` and no tags. Configure required reviewers if available. Only enable **Prevent self-review** when another approver is available. Never put the store secrets at repository or organization scope.
3. Configure the relevant environment below. No store credentials are needed for the ordinary CI, release, or verification jobs. Do not paste secrets into workflow input fields, logs, issues or tracked files.

### Chrome Web Store

Enable the [Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api/) and IAM Service Account Credentials API in Google Cloud. Link a [dedicated service account](https://developer.chrome.com/docs/webstore/service-accounts) in the Chrome Web Store Developer Dashboard for the publisher of `plejaonffgfmdllgpiheakgplnbipcbn`. This account can manage the publisher's other items too. Do not create a JSON key.

Create a dedicated [Workload Identity Federation provider for GitHub](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) with issuer `https://token.actions.githubusercontent.com`, the default provider audience, and mappings `google.subject=assertion.sub` and `attribute.repository_id=assertion.repository_id`. Apply this provider condition:

```text
assertion.repository_id == '1485633715' &&
assertion.repository_owner_id == '29725082' &&
assertion.ref == 'refs/heads/main' &&
assertion.workflow_ref == 'ergofriend/new-tab-lineup/.github/workflows/submit-stores.yml@refs/heads/main' &&
assertion.event_name == 'workflow_dispatch' &&
assertion.environment == 'chrome-store'
```

Grant `roles/iam.workloadIdentityUser` on that service account to just `principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/attribute.repository_id/1485633715`. Use a dedicated pool so another provider cannot match the same attribute. The workflow uses a 10-minute token scoped to the Web Store API.

Set three **environment variables** in `chrome-store`:

| Variable              | Value                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `CWS_WIF_PROVIDER`    | `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/providers/PROVIDER_ID` |
| `CWS_SERVICE_ACCOUNT` | The linked service account email                                                               |
| `CWS_PUBLISHER_ID`    | Publisher ID from the Developer Dashboard, distinct from the extension ID                      |

### Firefox Add-ons

Use an AMO account authorized for [New Tab Lineup](https://addons.mozilla.org/firefox/addon/new-tab-lineup/) (ID `3155734`, GUID `new-tab-lineup@ergofriend.github.io`). Generate [API credentials](https://addons.mozilla.org/developers/addon/api/key/). Store the JWT issuer and secret as **environment secrets** `AMO_ISSUER` and `AMO_SECRET` in `firefox-store`. These credentials act as the author and may cover other add-ons. Limit access and rotate them if exposed. Each request uses a fresh two-minute JWT.

## Live submission and recovery

Check the existing listing, screenshots, declarations and privacy policy manually. The workflow updates packages only. Coordinate with other publishers to avoid concurrent dashboard changes, especially unsent Chrome drafts. Chrome's publish request targets the current draft and cannot specify a version.

Run the workflow again on `main` with the same tag, select the intended store and **uncheck Verify only**. Each selected job independently re-verifies the assets before requesting or using credentials.

- **Chrome** uploads the ZIP, checks the returned ID and version, and requests `STAGED_PUBLISH` with validation warnings blocked. Approval leaves the release on hold. Publish it separately in the dashboard. If upload processing is asynchronous, the status API cannot confirm the draft version. The job stops before submission. Check the draft in the dashboard and submit it manually if correct.
- **Firefox** uploads the listed package, waits for [AMO validation](https://mozilla.github.io/addons-server/topics/api/addons/#upload-detail) including duplicate version checks, and attaches the matching source ZIP when creating the version. **The extension can become public automatically after approval.** There is no second confirmation in this workflow.
- **Both** runs independent jobs. One can succeed even if the other fails. On timeout or failure, check each dashboard before trying again. Writes are never retried automatically. If a version is pending or approved, do not resubmit it. Retry only the failed store if no submission was recorded.
