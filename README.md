<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/threadline-logo-dark.svg">
    <img src="brand/logo/threadline-logo.svg" alt="Threadline" height="44">
  </picture>
</p>

# Threadline

A small, self-hosted issue tracker for projects, conversations and progress.

Threadline brings workspaces, projects, Markdown issues, Kanban boards, dependency canvases, comments, file uploads, a CLI, an MCP server, and optional OIDC SSO together in a single Bun + SQLite process with zero external database dependencies.

## Features

- **Workspaces, projects, and permissions** — Organize separate teams and issue numbering into workspaces with default member roles, per-project permission overrides, project owners/editors, and creator-only personal drafts ([Workspaces](docs/guides/workspaces.mdx), [Projects](docs/guides/projects.mdx)).
- **Markdown-first issues** — Single rich Markdown editor (Lexical) with no separate title field; display titles derive from the first heading or line. Includes comments, full change history, close reasons, deadlines, voting/ranking, uploads, `@mentions`, `!number` backlinks, and Markdown dependency directives ([Issues](docs/guides/issues.mdx), [Rich text](docs/guides/rich-text.mdx), [Uploads](docs/guides/uploads.mdx)).
- **Boards, tables, and dependency canvases** — Customizable project boards with lane triggers, multi-project synced board views, saved filtered tables, and interactive dependency graphs ([Boards & views](docs/guides/board.mdx)).
- **Notifications and statistics** — Real-time inbox notifications for mentions, deadlines, and edit-access requests, plus workspace and project activity statistics ([Notifications](docs/guides/notifications.mdx)).
- **Authentication and SSO** — Local accounts with optional OpenID Connect (PKCE S256, verified-email identity binding) while preserving local administrator recovery access ([Setup](docs/admin/setup.mdx), [Users](docs/admin/local-users.mdx), [OIDC](docs/admin/oidc.mdx)).
- **CLI, MCP, and workspace plugins** — Official npm CLI (`@ricsam/threadline`), stateless Streamable HTTP MCP server (`/mcp`), and workspace-scoped GitHub, git-mcp and Octomerge integrations ([CLI](docs/guides/cli.mdx), [MCP](docs/guides/mcp.mdx), [Plugins](docs/guides/plugins.mdx)).
- **Native macOS companion** — Optional Swift menu-bar quick-capture composer (`⇧⌘N`) and native notifications, alongside the browser `/new` quick composer ([macOS app](macos/README.md)).

## Quickstart

Requires [Bun](https://bun.sh/) (`1.4.5+`).

```sh
git clone https://github.com/ricsam/threadline.git
cd threadline
bun install
cp .env.example .env
```

Start the API and Vite dev server in two terminals:

```sh
bun run dev
```

```sh
bun run dev:web
```

Open `http://127.0.0.1:5173` and create the first local administrator account. In development, leaving `SETTINGS_ENCRYPTION_KEY` empty generates a local key in `data/.settings-key` automatically—keep it alongside your `data/` directory.

To serve the built production assets locally:

```sh
bun run build
BASE_URL=http://127.0.0.1:3000 HOST=127.0.0.1 bun start
```

See the [local quickstart guide](docs/quickstart.mdx) for details.

## Self-hosting

### Docker

Published container images are available at `ghcr.io/ricsam/threadline` (non-root UID/GID `1000`, listening on port `3000`, storing SQLite and uploads under `/data`).

To build locally:

```sh
docker build -t threadline:local .
```

Production deployments require an HTTPS `BASE_URL`, a persistent writable `/data` volume, and a `SETTINGS_ENCRYPTION_KEY` (32 random bytes, base64-encoded, e.g. `openssl rand -base64 32`) injected via your secret manager. Health endpoints are `GET /healthz` and `GET /readyz`. See the [Docker guide](docs/deployment/docker.mdx).

### Kubernetes (Helm)

The Helm chart lives in [`charts/issue-tracker`](charts/issue-tracker) (retaining the `issue-tracker` chart name for upgrade compatibility) and is published to Cloudflare R2:

```sh
helm repo add issue-tracker https://threadline-charts.r5d.app
helm repo update
helm search repo issue-tracker --versions
```

The chart enforces a single replica with `Recreate` updates for its SQLite ReadWriteOnce volume, creates a retained PVC by default (`persistence.existingClaim` is also supported), keeps ingress disabled until you enable it, and requires an explicit `image.tag` plus a pre-existing Secret containing `SETTINGS_ENCRYPTION_KEY`.

Claim the first administrator account over private access (for example via `kubectl port-forward`) before enabling public ingress. See the [Helm deployment guide](docs/deployment/helm.mdx), [chart README](charts/issue-tracker/README.md), and [operations guide](docs/deployment/operations.mdx).

### Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATA_DIR` | No | `data` (`/data` in Docker) | Directory for SQLite database and uploaded attachments. |
| `BASE_URL` | Production | `http://localhost:3000` | Exact browser-visible origin; HTTPS required in production. |
| `SETTINGS_ENCRYPTION_KEY` | Production | Generated locally in dev | Base64-encoded 32-byte key for encrypted OIDC/plugin secrets. Preserve with `/data`. |
| `PORT` | No | `3000` | HTTP listen port. |
| `HOST` | No | `0.0.0.0` | HTTP listen address. |

See [configuration reference](docs/deployment/configuration.mdx) for reverse proxy and OIDC details.

## CLI and third-party integrations

### Command-line interface

Install [`@ricsam/threadline`](https://www.npmjs.com/package/@ricsam/threadline) (Node.js `22.14+`), or run it directly with `npx`:

```sh
npm install -g @ricsam/threadline
threadline auth login --host https://your-threadline.example
threadline issue list --state open
threadline issue view 12
threadline issue create --project website --lane todo --body-file issue.md
```

For automation or CI, create a scoped personal API key under **API access** and pass it via `THREADLINE_TOKEN` (never in command arguments or source control). You can also build a standalone binary from source with `bun run build:cli` (`.local/bin/threadline`). See [`cli/README.md`](cli/README.md) and the [CLI guide](docs/guides/cli.mdx).

### MCP server

Threadline exposes a stateless Streamable HTTP MCP server at `<BASE_URL>/mcp`, authenticated with `Authorization: Bearer <API_KEY>` (read-only or read-and-write keys created under **API access**). Every tool enforces the same workspace, project, and draft permissions as the web app. Without an MCP client, `threadline run-mcp-tool NAME JSON` invokes the same tools from the CLI. See the [MCP guide](docs/guides/mcp.mdx) and [API access reference](docs/development/api-access.mdx).

### Badges, links, buttons and metadata from tools

CI systems, error trackers, deploy bots and agents can attach annotations to issues through the REST API (`PUT /api/issues/:id/annotations/:source/:key`), the CLI (`threadline issue annotate`) or MCP (`issue_annotation_set`): status badges such as **CI · Passing** on board cards, table rows, canvas cards, hover previews and issue details, and links, buttons and JSON metadata in issue details. See the [annotations guide](docs/guides/annotations.mdx).

### Workspace plugins

Workspace administrators can enable compiled first-party plugins under **Workspace settings**:

- **GitHub** — Links pull requests referenced with `closed by https://github.com/owner/repo/pull/123` in issue bodies or comments, tracks PR status, and closes linked issues when qualifying PRs merge into the default branch (also supports standalone `Closes <issue URL>` lines in PR bodies). Requires only read-only Metadata and Pull Requests permissions. See the [GitHub guide](docs/guides/github.mdx).
- **git-mcp** — The same for a self-hosted [git-mcp](https://github.com/ricsam/git-mcp) server (0.3.0 or newer): `closed by https://git.example.com/acme/api/merge-requests/12` (or `…/pulls/12`) links merge and pull requests and tracks their status, and merges into a mapped repository's default branch close the issues they resolve. Needs only a read-scope personal access token. See the [git-mcp guide](docs/guides/git-mcp.mdx).
- **Octomerge** — Links issues to Octomerge sessions and branches (`threadline plugin otti link <number> --share`), shows live session status badges, and adds `otti_*` MCP tools when enabled. See the [Plugins guide](docs/guides/plugins.mdx).

## macOS menu-bar app

The native Swift companion in [`macos/`](macos/README.md) (macOS 13+) opens a quick issue composer from the menu bar or global shortcut (default **⇧⌘N**) and delivers native macOS notifications. Build locally with `bash macos/scripts/build-app.sh` (ad-hoc signed for development; see [`macos/README.md`](macos/README.md) for signing and notarization). Any browser can also open `/new` directly for the same standalone composer.

## Security and operational notes

- **No anonymous access** — All workspace data requires authentication; public workspace discovery never grants access or auto-enrolls users.
- **Claim setup privately** — The first local account becomes an administrator; claim it privately before exposing ingress.
- **Strict draft and attachment privacy** — Personal drafts are visible only to their creator (no administrator bypass), and attachments are authorized on every download against the issues/comments that reference them.
- **Back up `/data` and your encryption key together** — SQLite, uploads, and encrypted OIDC/plugin secrets live under `DATA_DIR`. Always take a consistent stopped-writer backup before upgrading across database migrations, and never roll back only the image after a schema migration.
- **Single-replica design** — Threadline is built around one SQLite-backed replica for operational simplicity; review [limitations](docs/admin/limitations.mdx) before adopting it.

## Documentation and development

Full user, admin, and deployment documentation lives in [`docs/`](docs/README.md) (Mintlify). Preview or validate locally with Node.js `22+`:

```sh
cd docs
npx --yes mint@4.2.910 dev
npx --yes mint@4.2.910 validate
npx --yes mint@4.2.910 broken-links
```

Core local verification checks:

```sh
bun run typecheck
bun run build
bun test
helm lint charts/issue-tracker --set image.tag=ci --set baseUrl=https://issues.example.com --set existingSecret=issue-tracker-settings
helm template issue-tracker charts/issue-tracker --set image.tag=ci --set baseUrl=https://issues.example.com --set existingSecret=issue-tracker-settings >/dev/null
```

Additional references: [brand guidelines](brand/README.md), [design system](docs/development/design-system.md), [API contract](docs/api-contract.md), [development reference](docs/development/reference.mdx), [Helm publishing](docs/development/helm-publishing.md), and [npm CLI publishing](docs/development/npm-publishing.md).

## Contributing, security, and license

- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
- Report security vulnerabilities privately per [SECURITY.md](SECURITY.md).
- Licensed under the [MIT License](LICENSE).
