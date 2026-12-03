#!/usr/bin/env python3
"""Publish archived Helm bytes to R2 without deletion or archive replacement.
Requires AWS CLI v2; credentials are taken only from environment, never arguments.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlparse


def publish():
    required = ['CLOUDFLARE_ACCOUNT_ID', 'R2_CHART_BUCKET', 'R2_CHART_PUBLIC_URL',
                'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'HELM_REPO_DIR']
    for name in required:
        if not os.environ.get(name):
            raise RuntimeError(f'{name} is required')
    account = os.environ['CLOUDFLARE_ACCOUNT_ID']
    if not re.fullmatch(r'[a-fA-F0-9]{32}', account):
        raise RuntimeError('Invalid Cloudflare account ID')
    public = os.environ['R2_CHART_PUBLIC_URL'].rstrip('/')
    url = urlparse(public)
    if url.scheme != 'https' or not url.netloc or url.username or url.password or url.query or url.fragment:
        raise RuntimeError('Public repository URL must be HTTPS without credentials/query/fragment')
    root = Path(os.environ['HELM_REPO_DIR'])
    packages = sorted(root.glob('issue-tracker-*.tgz'))
    if not packages or not (root / 'index.yaml').is_file() or not (root / 'index.html').is_file():
        raise RuntimeError('Complete packaged repository required')
    env = dict(os.environ, AWS_ACCESS_KEY_ID=os.environ['R2_ACCESS_KEY_ID'],
               AWS_SECRET_ACCESS_KEY=os.environ['R2_SECRET_ACCESS_KEY'], AWS_DEFAULT_REGION='auto',
               AWS_EC2_METADATA_DISABLED='true', AWS_PAGER='')
    env.pop('AWS_SESSION_TOKEN', None)
    prefix = ['aws', '--endpoint-url', f'https://{account}.r2.cloudflarestorage.com', 's3api']
    bucket = os.environ['R2_CHART_BUCKET']

    def aws(*args):
        # Capture stderr: never echo provider output which might include signed URLs.
        result = subprocess.run(prefix + list(args), env=env, capture_output=True, text=True)
        if result.returncode:
            raise RuntimeError(f'R2 {args[0]} failed; publication stopped')
        return json.loads(result.stdout or '{}')

    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    objects = aws('list-objects-v2', '--bucket', bucket, '--output', 'json')
    existing = {item['Key'] for item in objects.get('Contents', [])}
    # AWS CLI auto-pagination is intentionally enabled. Refuse dropping any
    # historical package from the newly generated repository index.
    missing = {key for key in existing if key.endswith('.tgz')} - {p.name for p in packages}
    if missing:
        raise RuntimeError('R2 contains chart versions absent from release archive; refusing index replacement')
    with tempfile.TemporaryDirectory(prefix='threadline-r2-') as temp:
        for package in packages:
            if package.name in existing:
                downloaded = Path(temp) / package.name
                aws('get-object', '--bucket', bucket, '--key', package.name, str(downloaded))
                if digest(downloaded) != digest(package):
                    raise RuntimeError(f'Immutable archive differs: {package.name}')
        # Complete all comparisons before uploading anything. Conditional creation
        # also protects against another publisher racing the inventory above.
        for package in packages:
            if package.name not in existing:
                aws('put-object', '--bucket', bucket, '--key', package.name, '--body', str(package),
                    '--if-none-match', '*', '--content-type', 'application/gzip',
                    '--cache-control', 'public, max-age=31536000, immutable')

    def verify(path):
        expected = digest(path)
        for attempt in range(6):
            try:
                req = urllib.request.Request(f'{public}/{path.name}?sha256={expected}', headers={'Cache-Control': 'no-cache', 'User-Agent': 'Threadline-Helm-Publisher/1.0'})
                with urllib.request.urlopen(req, timeout=30) as response:
                    actual = hashlib.sha256(response.read()).hexdigest()
                if actual == expected:
                    return
            except Exception:
                pass
            if attempt < 5:
                time.sleep(5)
        raise RuntimeError(f'Public HTTPS checksum verification failed: {path.name}')

    # Do not advertise any package until its public URL serves the expected bytes.
    for package in packages:
        verify(package)
    for name, content_type in [('index.html', 'text/html; charset=utf-8'), ('index.yaml', 'application/yaml')]:
        path = root / name
        aws('put-object', '--bucket', bucket, '--key', name, '--body', str(path),
            '--content-type', content_type, '--cache-control', 'no-cache, max-age=0, must-revalidate')
        verify(path)
    print(f'Published and verified {len(packages)} immutable charts and repository index')


if __name__ == '__main__':
    publish()
