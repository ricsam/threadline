# Helm publishing on Cloudflare R2

Public repository: **https://threadline-charts.r5d.app**. Only Helm packages, `index.yaml`, and the landing page are published to the R2 bucket.

## Consumers

```sh
helm repo add issue-tracker https://threadline-charts.r5d.app --force-update
helm repo update
helm search repo issue-tracker --versions
helm show readme issue-tracker/issue-tracker --version 0.53.1
```

`--force-update` replaces any older repository URL for an existing local repository entry. Package versions and checksums remain immutable once published. Historical packages keep their original bytes and READMEs; do not rewrite published archives.

## Publishing

The **Publish Helm repository to R2** workflow lives in `.github/workflows/helm-pages.yml`. It runs on the GitHub-hosted `ubuntu-24.04` runner on relevant `main`-branch changes or manual dispatch. One publisher runs at a time and publication is not cancelled halfway through.

Repository variables:
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID hosting the R2 bucket.
- `R2_CHART_BUCKET`: R2 bucket name.
- `R2_CHART_PUBLIC_URL`: Public Helm repository URL (`https://threadline-charts.r5d.app`).

Repository secrets:
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`

Use a dedicated bucket-scoped R2 token with Object Read & Write permissions on the chart bucket only (never put credential values in Git, command arguments, or logs). Rotate by updating both GitHub secrets from a new bucket-scoped key, verifying a publication, and revoking the old token.

`scripts/publish-helm.sh` restores published chart archives from GitHub Releases and any older versions already published in `$HELM_REPO_URL/index.yaml` (verifying every restored archive against its SHA-256 digest in `index.yaml`). A normal run packages the source chart and refuses changed contents under an existing version; bump `Chart.yaml`'s `version` for any chart-content change. New versions are archived in GitHub Releases before publishing. Recovery can dispatch with `archive_only: true` to restore existing published bytes without packaging current source.

`scripts/upload-helm-r2.py` requires AWS CLI v2 with conditional `PutObject` support. It compares every existing package with its original bytes and refuses to replace different bytes or publish an index missing a remote historical package. Missing packages use `If-None-Match: *`; it never deletes objects. Public HTTPS checksums are verified before publishing `index.html` and, last, `index.yaml`. Archives use immutable cache headers; indexes require revalidation. A failed publish can safely be rerun: first inspect the error and original receipt, then let comparisons reconcile completed uploads. Do not overwrite packages manually.

The repository base URL is for Helm; the landing page is `/index.html` because R2 does not imply directory index routing.

## Runner and verification

Linux jobs (CI, documentation checks, image and chart publication) run on GitHub-hosted `ubuntu-24.04` runners. No cluster or application credentials are needed for chart publication.

CI and documentation checks run once on relevant `main`-branch pushes (or manual dispatch), not again for PRs. Version-tag pushes still build images. No fork PR code runs in these workflows. `publish-npm.yml` also runs GitHub-hosted, which npm trusted publishing requires.

After a publication, verify anonymous `index.yaml` access, `helm repo update`, a historical and current `helm pull`, and SHA-256 against both the index and GitHub Release archives. Running deployments are not upgraded by chart publishing.
