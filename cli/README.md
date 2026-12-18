# @ricsam/threadline

A `gh`-inspired CLI for [Threadline](https://github.com/ricsam/threadline) with a command for everything the web UI does to issues and boards: read status at a glance, create, edit, close, move, tag, mention, vote on and link issues, set up project boards, manage table, board and canvas views, follow your notifications, use the commands of your workspace's plugins (find the project of a git repository, link an agent's Octomerge session to an issue), call any of the server's MCP tools, and automate work with complete JSON and Markdown.

## Install

Requires **Node.js 22.14+**, on Linux or macOS. Bun is not needed to use the npm package.

```sh
npm install --global @ricsam/threadline
# Or without a global install:
npx @ricsam/threadline --help
```

`threadline --version` prints the version you run; `npm install --global @ricsam/threadline@latest` updates it. **Update any 0.1.x install now:** CLI 0.1.0 and 0.1.1 look up an issue number as the internal issue ID, so wherever the two differ, `issue view 280` shows another issue (its `!NUMBER` header disagrees with the `/issues/280` link under it) and `issue edit`, `comment`, `close` and `reopen` change that other issue. Every version from 0.2.0 on resolves numbers inside the selected workspace.

Version 0.10.0 names everything of the Octomerge plugin after Octomerge's CLI, `otti`: its commands run only as `plugin otti …`, `plugin otti link` and `unlink` read only `OTTI_SESSION_ID` and `OTTI_BASE_URL` and run only `otti`, and `plugin otti link`, `unlink` and `links` print the Octomerge service and team as `otti` in `--json`, as the MCP tools `otti_links_get`, `otti_link_add` and `otti_link_remove` do.

## Sign in

Save your Threadline deployment's origin once:

```sh
threadline auth config --host https://your-threadline.example.com
threadline auth login
threadline auth status
```

`auth config` shows the saved/effective host and config path; `auth config --clear` removes only the default host, not your saved tokens. Settings live in `~/.config/threadline/config.json` (0600), separately from `hosts.json` credentials. `THREADLINE_HOST` overrides the saved host for one command without changing it. Credentials remain bound to their own host. Config commands are local-only; no server request or login is needed.

Login opens your browser. Compare its code with your terminal, sign in to Threadline, and explicitly approve the request. Only approve a sign-in you started. Remote terminal? Use `threadline auth login --no-browser` and open the printed URL on another device. Your server must include Threadline's API-key/device-auth support.

For AI agents or third-party automation, inject `THREADLINE_TOKEN` from a secret manager. Create a read-only or read-and-write key in the web **API access** page. The environment token overrides saved credentials. Never let untrusted input choose `THREADLINE_HOST`, and never place tokens in arguments, logs, or source control.

You can also save a key read from stdin: `secret-manager read threadline-token | threadline auth login --with-token` (replace `secret-manager` with your actual tool).

### Server compatibility

Versions from 0.9.0 on target **Threadline 0.51.0 or newer**, the first server with project owners and editors: `project request-access` and `project withdraw-request` need it, `project view` shows the owner, editors and your role from it, and the notification commands list notifications about edit access and project roles; with older servers those commands fail, `project view` leaves the roles out and the notification commands show notifications about issues only. 0.50.0 is the first server that gives API keys the public settings of the workspace's plugins, which `plugin list` and the plugins' `project` and `mappings` commands read; with older servers `plugin list` shows `unknown` for whether plugins are enabled and those commands fail with that explanation, while `plugin otti link`, `unlink` and `links` work with 0.44.0 or newer. Issue rows show comment counts from 0.49.0; older servers show `-` in the COMMENTS column. `issue vote`, `project sort` and `board sort` need 0.48.0 or newer, `issue mention --prefix` 0.46.0, the notification commands, `status` and `issue delete` 0.45.0 (older servers answer `issue delete` with `HTTP 404: Not found` and delete nothing), `canvas sides` 0.44.0 (older servers drop arrow sides) and `issue undepend` 0.43.0. The other commands work with **0.42.0 or newer**: workspace selection needs a workspace-capable server (0.28.0+), and the view, table, canvas and board commands rely on the view endpoints, multi-project board sync and mirrored-lane behavior of 0.42.0; older servers lack some of them or behave differently. `run-mcp-tool` and `list-mcp-tools` work with every server that has the MCP endpoint (0.25.0+); the tools they find depend on the server's version and the plugins enabled in your workspaces. Updating the npm package never upgrades the server.

If login returns `403 Invalid origin` or rejects the device-auth endpoint, the deployment may still run a pre-CLI Threadline version. Upgrade the **server image**, not just the npm package: CLI/API-key support starts at Threadline 0.24.0 or newer (current images are published at `ghcr.io/ricsam/threadline`). Back up the data directory before upgrading. `BASE_URL` must match your browser-visible origin, and reverse proxies must route `/api/auth/device/code` and `/api/auth/device/token` unchanged. Supported servers accept these JSON requests without an Origin header; do not disable CSRF/TLS checks or paste browser cookies into the CLI. A browser-only proxy authentication layer may also block device login and needs operator configuration.

## Work with issues

```sh
threadline workspace list --json
export THREADLINE_WORKSPACE=default
threadline status                             # unread notifications, mentions, drafts, deadlines
threadline project list --json
threadline project view PROJECT               # the project page with its board
threadline issue list --project PROJECT --lane in-progress --sort rank -o wide
threadline issue view 12                      # the issue page: status, body, discussion, activity
threadline issue create --project PROJECT --lane todo --deadline 2026-12-01T17:00 --body-file issue.md
threadline issue edit 12 --body-file updated.md --deadline none
printf 'Verified in staging.\n' | threadline issue comment 12 --body-file -
threadline issue close 12 --reason not-planned --comment 'Superseded by !40.'
threadline issue move 12 13 --lane done --top
threadline issue tag 12 13 release
threadline issue mention 12 --user me --prefix 'Implemented by:'
threadline issue depend 20 --on 12 --on 13
threadline issue attach 12 screenshot.png --comment
threadline issue annotate 12 ci build --kind badge --label CI --status Passing --tone success --url https://ci.example.com/runs/4812
threadline issue annotations 12               # badges, links, buttons and metadata tools attached
threadline issue delete 12 --yes   # permanent: workspace owners/administrators, or your own draft
```

`PROJECT` is a project's slug from `project list`, or its name or short slug (the slug without the random suffix of a generated slug: `website` for `website-1a2b3c4d`), ignoring case, when that names exactly one project; otherwise the command fails, listing the projects it could mean (exit 2). Issue targets accept a workspace-local number, quoted `'!12'`, or same-origin canonical URL such as `https://your-threadline.example.com/w/team/issues/12`. Data commands accept `--workspace team`, overriding `THREADLINE_WORKSPACE`; without either, they use `default`. URLs infer their workspace and must agree with the selected flag/environment workspace. `workspace list` includes accessible/discoverable workspaces (`role: null` means you are not a member). Numeric targets are resolved inside the selected workspace before mutations; internal IDs, the `id` fields of `--json` output, are not CLI targets. These commands require a workspace-capable server. `--body-file -` reads Markdown from stdin; `--body` supplies it directly. Issue titles and labels are derived from Markdown headings and hashtags. `--title` is an optional compatibility shortcut for editing a heading. Lanes are a project-board lane's stable value or exact name.

Lists default to open issues and 30 results, newest first, and filter by project, state, tag, lane, creator, mentioned person, update time and text (`--search-in comments` searches comments), sorted by `--sort` and paged with `--offset`; filters are applied locally after retrieving accessible issues. Commands that change several issues use the server's atomic requests where it has them (tag, mention, depend, delete, and move per project); close, reopen and vote report each issue that failed. `--expected-updated-at` makes edits, publishing, deletions and comment changes fail if the issue or comment changed since you read it. `issue reopen` publishes a personal draft if used on one; prefer `issue publish`. `issue delete` permanently removes issues with their comments and history; it refuses to run without `--yes`. `issue annotate ISSUE SOURCE KEY --kind badge|link|button|metadata` adds or replaces an annotation that tools own (a badge such as CI · Passing on cards and rows, a link, a button or JSON metadata in issue details), `issue annotations` lists them and `issue unannotate ISSUE SOURCE [KEY]` removes them; they need a server with issue annotations.

## Read status at a glance

Text output follows kubectl: lists print one row per issue with the web table's status columns (number, state, lane, time left, rank, comments, last update and title), cut to the terminal width; `-o wide` adds project, tags, mentions, creator, creation date and pull-request/Octomerge links, and `--no-headers` drops the header. `issue view` and `project view` start with labelled overview fields. `--json` (or `-o json`) prints complete objects for `jq`: an issue has one shape everywhere, with every REST field plus names next to IDs, its project, board lane, duplicate target, dependencies and dependents, and comment count, for example `threadline issue list --json | jq '.issues[] | select(.boardLane.label == "in-review") | .number'`. The fields 0.4.0 printed are kept.

## Projects, notifications and statistics

```sh
threadline project create --name 'Docs site' --slug docs
threadline project lanes PROJECT --create review --move review=3 --rename todo=backlog
threadline project triggers PROJECT --file triggers.json          # {"done": [{"type": "close"}]}
threadline project filters PROJECT --filters-file filters.json
threadline project sort PROJECT in-progress                       # by rank
threadline project archive docs
threadline project pin PROJECT
threadline project request-access PROJECT --message 'I would like to help'
threadline notification list --unread
threadline notification read --issue 12
threadline notification wait --timeout 600
threadline stats --period last-month
```

Project board setup needs the project's owner or an editor, as in the browser; `project request-access` asks the owner to make you an editor, and they answer in the browser. Reading an issue never marks its notifications read; `notification read` does.

## Work with views

```sh
threadline view list --json
threadline view create --name Release --kind board --json      # or table, canvas
threadline board lanes VIEW --create review --rename todo=backlog
threadline board sync VIEW --add PROJECT-SLUG                    # pull a project board
threadline board triggers VIEW --file triggers.json              # {"done": [{"type": "close"}]}
threadline board add VIEW 12 13 --lane review
threadline board move VIEW 12 --lane done
threadline board view VIEW
threadline view filter TABLE-VIEW --filters-file filters.json
threadline table view TABLE-VIEW
threadline board sort VIEW review                               # highest rank first
threadline canvas add CANVAS-VIEW 42
threadline canvas place CANVAS-VIEW 42=0,0
```

`VIEW` is a view ID from `view list` or a view URL. Board views pull cards down from project boards with `board sync`. Lanes that sync maps 1:1 to project lanes mirror them: moving a card there also moves the issue on its own project board, best effort. Other lanes push changes up only through lane triggers such as `moveToProject`, which mirrored lanes cannot have; project boards never push to views. Adding a card to a lane or moving it there runs that lane's actions with your permissions. Card, lane, trigger and sync commands apply to the latest saved board; `view edit`, `view delete` and `view filter` accept `--revision N` to fail on a stale save. See the [CLI guide](https://github.com/ricsam/threadline/blob/main/docs/guides/cli.mdx#views-boards-tables-and-canvases) for every option.

## Plugin commands

Plugins add commands under `threadline plugin PLUGIN`, available while the plugin is enabled for you in the selected workspace; `plugin list` shows which plugins are, and a disabled plugin's command says so (exit 1):

```sh
threadline plugin list                        # PLUGIN, NAME, ENABLED, COMMANDS
threadline plugin otti project                # the project this checkout's git remotes map to
threadline plugin github project acme/api     # or a remote URL, HOST/PATH or OWNER/REPO
threadline plugin git-mcp project acme/api    # acme/api on the workspace's git-mcp server
threadline plugin otti mappings               # every project mapping you can read
threadline plugin otti link 12 --share        # link your Octomerge session to !12
threadline plugin otti unlink 12
```

`plugin github project`, `plugin git-mcp project` and `plugin otti project` find the Threadline project of a repository from the plugin's project mappings: the remotes of the git checkout in the current directory, or `REMOTE` as a remote name, URL, `HOST/PATH` or `OWNER/REPO` (on GitHub, or on the workspace's git-mcp server for `plugin git-mcp`), compared by host and path so every spelling matches. They exit 1 when no mapping matches. `plugin otti link ISSUE` links the Octomerge session it runs in (`OTTI_SESSION_ID`; `--session ID` or `--url URL` for other work) like **Link Octomerge work**, and adds the issue to that session's work items with `otti`, Octomerge's CLI, so Octomerge shows it on the session; `--share` first shares the session read-only with the team the workspace's plugin follows, after checking that the link can be made. The Octomerge plugin's commands are `plugin otti …`, and its MCP tools `otti_…`. See the [CLI guide](https://github.com/ricsam/threadline/blob/main/docs/guides/cli.mdx#plugin-commands).

## Call MCP tools

`run-mcp-tool` calls any tool that the server's [MCP endpoint](https://github.com/ricsam/threadline/blob/main/docs/guides/mcp.mdx) offers your key, plugin tools included, with a JSON object of arguments. It is the escape hatch for an agent that has the CLI but no MCP connection, and for tools that have no dedicated command:

```sh
threadline list-mcp-tools                     # the tools your key can call, with their inputs
threadline list-mcp-tools otti_link_add       # one tool's description and input schema
threadline run-mcp-tool issue_get '{"number": 12}'
threadline run-mcp-tool otti_link_add "{\"number\": 12, \"sessionId\": \"$OTTI_SESSION_ID\"}"
threadline run-mcp-tool issue_update --file update.json   # --file - reads stdin
```

The tool's result is printed with its JSON pretty-printed, so `| jq .workItem` works; `--json` prints the complete MCP result instead, including image blocks. A `workspace` field in the arguments wins; otherwise `--workspace` or `THREADLINE_WORKSPACE` is added, and without them the server picks your only joined workspace. Tools mean exactly what they mean over MCP, with your key's permissions; read-only keys have no write tools. A tool call waits up to 60 seconds and is never retried. A failed tool exits 1, or 4 for REST 401/403 and 2 for invalid arguments or an unknown tool. See the [CLI guide](https://github.com/ricsam/threadline/blob/main/docs/guides/cli.mdx#run-mcp-tools).

`--json` prints one complete JSON result to stdout; diagnostics go to stderr. Commands do not launch an editor or prompt for input, except browser authorization. Exit codes: 0 success, 1 request/storage failure, 2 usage error, 4 authentication/access failure. A command that changed something before failing, such as `issue create` whose deadline failed, prints what it changed before reporting the failure, so a retry never repeats it. Run `threadline --help`, or `threadline issue --help` for one part, for the reference.

## Credentials and safety

Saved tokens are **plaintext**, not OS-keychain entries, in `~/.config/threadline/hosts.json`. Directory/file modes are enforced as 0700/0600 and symlink/hard-linked credential paths are refused. `XDG_CONFIG_HOME` changes the config base; `THREADLINE_CONFIG_DIR` selects its exact location. Entries are host-bound. Permissions cannot protect against your OS user, root, malware or backups; prefer secret-manager-injected environment tokens for automation.

HTTPS is required except loopback development origins. Redirects are never followed. Requests time out after 15 seconds (MCP tool calls after 60), and mutations are never automatically retried: check server state after a timeout before retrying.

`threadline auth logout` **revokes the current token everywhere it is used**, then removes a matching saved token. A failed revoke retains local credentials. Unset environment tokens yourself. Browser login tokens last 90 days; manual keys expire after 1–365 days. Manage or revoke keys in **API access**. Keys inherit your current project/draft permissions and cannot administer users, SSO, or mint other credentials.

[Full CLI guide](https://github.com/ricsam/threadline/blob/main/docs/guides/cli.mdx) · [API integration and authentication](https://github.com/ricsam/threadline/blob/main/docs/development/api-access.mdx)
