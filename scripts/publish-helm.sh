#!/usr/bin/env bash
# Runs in GitHub Actions with repository-scoped GH_TOKEN and Helm 3 available.
set -euo pipefail
: "${GITHUB_REPOSITORY:?Required}"
: "${GITHUB_SHA:?Required}"
: "${HELM_REPO_DIR:?Set an empty output directory}"
: "${HELM_REPO_URL:?Public Helm repository URL}"
archive_only=${HELM_ARCHIVE_ONLY:-false}
[[ "$archive_only" == true || "$archive_only" == false ]] || { echo 'HELM_ARCHIVE_ONLY must be true or false'; exit 1; }
if [ -e "$HELM_REPO_DIR" ]; then
  echo 'Output directory already exists; refusing to overwrite it.' >&2
  exit 1
fi
mkdir -p "$HELM_REPO_DIR"

chart=charts/issue-tracker
version=$(helm show chart "$chart" | sed -n 's/^version: //p')
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]] || { echo 'Unsupported chart version'; exit 1; }
tag="helm-issue-tracker-$version"

# Restore every published chart version. New chart versions are archived in
# GitHub Releases; historical versions published before a repository recreation
# are restored from the existing R2 index.yaml (verified by SHA-256 digest and
# again byte-for-byte against R2 by scripts/upload-helm-r2.py).
gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq '.[] | select(.draft == false) | .tag_name' > "$HELM_REPO_DIR/release-tags.txt"
while IFS= read -r previous; do
  if [[ "$previous" == helm-issue-tracker-* ]]; then
    gh release download "$previous" --repo "$GITHUB_REPOSITORY" \
      --pattern 'issue-tracker-*.tgz' --dir "$HELM_REPO_DIR"
  fi
done < "$HELM_REPO_DIR/release-tags.txt"
rm "$HELM_REPO_DIR/release-tags.txt"

python3 - "$HELM_REPO_DIR" "$HELM_REPO_URL" <<'PY'
import hashlib
import os
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.request
from urllib.parse import urljoin, urlparse

repo_dir = Path(sys.argv[1])
base_url = sys.argv[2].rstrip('/')
parsed_base = urlparse(base_url)
if parsed_base.scheme != 'https' or not parsed_base.netloc:
    sys.exit('HELM_REPO_URL must be an HTTPS URL')

headers = {'Cache-Control': 'no-cache', 'User-Agent': 'Threadline-Helm-Publisher/1.0'}

def fetch_bytes(url):
    last_err = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            last_err = err
        except Exception as err:
            last_err = err
        if attempt < 3:
            time.sleep(2 ** attempt)
    raise RuntimeError(f'Failed to fetch {url}: {last_err}')

index_raw = fetch_bytes(f'{base_url}/index.yaml')
if index_raw is None:
    sys.exit(0)
index_text = index_raw.decode('utf-8')

entries = []
try:
    import yaml  # type: ignore
    parsed = yaml.safe_load(index_text) or {}
    raw_entries = (parsed.get('entries') or {}).get('issue-tracker') or []
    for item in raw_entries:
        if isinstance(item, dict):
            entries.append((
                str(item.get('version') or ''),
                str(item.get('digest') or ''),
                [str(u) for u in (item.get('urls') or [])],
            ))
except ImportError:
    in_chart = False
    cur_version = cur_digest = ''
    cur_urls = []
    in_urls = False
    def flush():
        if cur_version or cur_digest or cur_urls:
            entries.append((cur_version, cur_digest, list(cur_urls)))
    for line in index_text.splitlines():
        if re.match(r'^  issue-tracker:\s*$', line):
            in_chart = True
            continue
        if in_chart and re.match(r'^  [^\s-]', line):
            flush()
            in_chart = False
            break
        if not in_chart:
            continue
        if line.startswith('  - '):
            flush()
            cur_version = cur_digest = ''
            cur_urls = []
            in_urls = False
            rest = line[4:]
        elif line.startswith('    '):
            rest = line[4:]
        else:
            continue
        if in_urls and rest.startswith('- '):
            cur_urls.append(rest[2:].strip().strip('"\''))
            continue
        in_urls = False
        if rest.startswith('urls:'):
            in_urls = True
        elif rest.startswith('version:'):
            cur_version = rest.split(':', 1)[1].strip().strip('"\'')
        elif rest.startswith('digest:'):
            cur_digest = rest.split(':', 1)[1].strip().strip('"\'')
    if in_chart:
        flush()

ver_re = re.compile(r'^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$')
sha_re = re.compile(r'^[a-fA-F0-9]{64}$')

restored = 0
for version, raw_digest, urls in entries:
    if not ver_re.fullmatch(version):
        sys.exit(f'Unsupported chart version in index.yaml: {version!r}')
    digest = raw_digest.removeprefix('sha256:').lower()
    if not sha_re.fullmatch(digest):
        sys.exit(f'Invalid SHA-256 digest in index.yaml for {version}: {raw_digest!r}')
    filename = f'issue-tracker-{version}.tgz'
    expected_url = f'{base_url}/{filename}'
    resolved_urls = [urljoin(f'{base_url}/', u) for u in urls]
    if expected_url not in resolved_urls:
        sys.exit(f'Unexpected archive URL for {version} in index.yaml: {urls!r}')
    target = repo_dir / filename
    if target.is_file():
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        if actual != digest:
            sys.exit(f'Release archive {filename} differs from published index.yaml digest')
        continue
    data = fetch_bytes(f'{expected_url}?sha256={digest}')
    if data is None:
        sys.exit(f'Archive {filename} listed in index.yaml returned 404')
    actual = hashlib.sha256(data).hexdigest()
    if actual != digest:
        sys.exit(f'SHA-256 mismatch downloading {filename} from {base_url}')
    tmp = repo_dir / f'.{filename}.tmp'
    tmp.write_bytes(data)
    os.replace(tmp, target)
    restored += 1

if restored:
    print(f'Restored {restored} historical chart archive(s) from {base_url}/index.yaml')
PY

# Migration restores the original release bytes without repackaging old source.
if [[ "$archive_only" != true ]]; then
mkdir "$HELM_REPO_DIR/candidate"
helm package "$chart" --destination "$HELM_REPO_DIR/candidate"
package="issue-tracker-$version.tgz"
if [ -f "$HELM_REPO_DIR/$package" ]; then
  # Packaging timestamps may differ; compare names and bytes, never replace an
  # already published version with different content.
  python3 - "$HELM_REPO_DIR/$package" "$HELM_REPO_DIR/candidate/$package" <<'PY'
import sys, tarfile

def contents(path):
    with tarfile.open(path) as archive:
        return {item.name: archive.extractfile(item).read() for item in archive.getmembers() if item.isfile()}

if contents(sys.argv[1]) != contents(sys.argv[2]):
    sys.exit('Chart content changed without a version bump. Update Chart.yaml version.')
PY
else
  gh release create "$tag" "$HELM_REPO_DIR/candidate/$package" \
    --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" --latest=false \
    --title "Helm chart $version" \
    --notes "Threadline Helm chart $version. Repository: $HELM_REPO_URL . Migration and rollback instructions (also included in the chart README): https://github.com/$GITHUB_REPOSITORY/blob/$GITHUB_SHA/charts/issue-tracker/README.md . Back up data and the settings-key Secret before upgrade; do not roll back the image alone after a database migration. Install with an explicit published application image tag and an existing settings-key Secret; claim initial admin setup privately before enabling ingress."
  mv "$HELM_REPO_DIR/candidate/$package" "$HELM_REPO_DIR/$package"
fi
rm -r "$HELM_REPO_DIR/candidate"
fi
compgen -G "$HELM_REPO_DIR/issue-tracker-*.tgz" >/dev/null || { echo 'No archived charts found'; exit 1; }
helm repo index "$HELM_REPO_DIR" --url "$HELM_REPO_URL"
cp scripts/helm-repository.html "$HELM_REPO_DIR/index.html"
# Publish with scripts/upload-helm-r2.py only after all archive checks succeed.
