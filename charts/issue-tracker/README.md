# Threadline Helm chart — 0.57.2

Chart/application 0.57.2 fixes the web app's collection header: when the title line and the actions don't fit side by side (a smaller window, the column beside an open issue panel, a long title, **Request edit access**), the actions move to a row of their own instead of squeezing the title to nothing and setting a project's owner line one letter per line. It has no database migration: the schema stays **42**, and templates and values equal chart 0.57.1's. An installation upgrades by selecting chart 0.57.2 and a verified image of application 0.57.2.

Chart/application 0.57.1 lets the Octomerge plugin take the team API keys Octomerge issues since it renamed its credentials, `otti_team_…`, as well as the older `r5d_team_…` keys: 0.57.0 and earlier refuse to save a new key. The **Team API key** field says which key to enter, and an invalid key or team URL name gets a message of its own. It has no database migration: the schema stays **42**, and templates and values equal chart 0.57.0's. An installation upgrades by selecting chart 0.57.1 and a verified image of application 0.57.1.

Chart/application 0.57.0 names the Octomerge plugin's MCP tools after Octomerge's CLI, `otti`: `otti_links_get`, `otti_link_add` and `otti_link_remove` replace `r5d_links_get`, `r5d_link_add` and `r5d_link_remove`, without aliases, and their results name the Octomerge service and team `otti` instead of `r5d`. It has no database migration: the schema stays **42**, and templates and values equal chart 0.56.1's. An installation upgrades by selecting chart 0.57.0 and a verified image of application 0.57.0.

Chart/application 0.56.1 fixes three things in the web app: a click on a tag on a board card filters the board again, the phone's select bar no longer moves the page, and a tap anywhere on a list card selects it while selecting on a phone. It has no database migration: the schema stays **42**, and templates and values equal chart 0.56.0's. An installation upgrades by selecting chart 0.56.1 and a verified image of application 0.56.1.

Chart/application 0.56.0 returns the web app to Threadline's own look (Thread Violet, lavender-tinted neutrals and a purple-black dark theme), ships Inter again and lets a phone select a board card with a tap anywhere on it. It includes every web-app change merged since 0.55.0 and has no database migration: the schema stays **42**, and templates and values equal chart 0.55.1's. An installation upgrades by selecting chart 0.56.0 and a verified image of application 0.56.0.

Chart 0.55.1 corrects the migration guide packaged in chart 0.55.0, which described application 0.55.0 as the redesign alone, without a database migration. Application 0.55.0 also adds issue annotations, which run migration **42** at startup, and the git-mcp plugin. Templates, values and application compatibility (**0.55.0**) are the same as chart 0.55.0's, so an installation already on chart 0.55.0 needs no upgrade.

Chart/application 0.55.0 adds issue annotations (badges, links, buttons and metadata that tools attach to issues), a git-mcp plugin that links merge and pull requests on a self-hosted git-mcp server and closes issues on merges, and a redesigned web app: a light theme in the manner of the Atlassian Design System and a dark theme in the manner of Linear, with Atlassian blue (`#0C66E4`, `#579DFF` on dark) instead of Thread Violet. It includes every change since 0.54.0. Upgrades from schema 41 run migration **42**. No new deployment values or template changes are required; upgrades from releases before 0.45.0 also need its notes below, including at least 30-second requests through proxies. The repository is `https://threadline-charts.r5d.app` (Cloudflare R2); previously published chart archives remain immutable.

## Migration guide metadata

- Chart release: **0.57.2**; application compatibility: **0.57.2**. Application images are selected independently.
- Upgrade from chart 0.55.0, 0.55.1, 0.56.0, 0.56.1, 0.57.0 or 0.57.1/schema 42: **no database migration**; templates and values are unchanged.
- Upgrade from 0.52.0, 0.53.0, chart 0.53.1 or 0.54.0/schema 41: migration **42** (issue annotations).
- Upgrade from 0.51.0/schema 40: migrations **41** (plugins for selected members) and **42**.
- Upgrade from 0.48.0, 0.49.0 or 0.50.0/schema 39: migrations **40** (project owners, editors and edit-access requests) through **42**.
- Upgrade from 0.47.0/schema 38: migrations **39** (issue ranks) through **42**.
- Upgrade from 0.45.0 or 0.46.0/schema 37: migrations **38** (content revision) through **42**.
- Upgrade from 0.44.0/schema 36: migrations **37** (notifications) through **42**.
- Upgrade from 0.38.0, 0.39.0, 0.40.0, 0.41.0, 0.42.0, 0.42.1 or 0.43.0/schema 35: migrations **36** (workspace-owned plugins) through **42**.
- Upgrade from 0.37.0/schema 33: migrations **34** (unified views and grants), **35** (Table view kind), then **36** through **42**.
- Upgrade from a post-0.36.0/schema 32 image: migrations **33** (project revisions) through **42**.
- Upgrade from 0.36.0/schema 31: migrations **32** (inherited issue deadlines) through **42**.
- Upgrade from 0.35.0/schema 30: migrations **31** (optional workspace ownership) through **42**.
- Upgrade from a post-0.34.0/schema 29 image: migrations **30** (lane triggers and sync provenance) through **42**.
- Upgrade from 0.33.x or the original 0.34.0/schema 28 image: migrations **29** (private canvas hiding) through **42**; no new operator values.
- Upgrade from 0.32.x/schema 27: migrations **28** (Markdown dependencies and private canvas) through **42**.
- Upgrade from 0.31.x/schema 26: migrations **27** (workspace-only permissions) through **42**.
- Target database migration: **42**.
- Upgrade from 0.29.0 or 0.30.0/schema 24: runs **25** (workspace boards), **26** (kebab-case lane names), then **27–42**.
- Upgrade from 0.28.0/schema 22: runs **23** (permission sets and immutable project creator policy), then **24** through **42**.
- Upgrade from migration 19: first runs **20** (sub-issues), **21** (close reasons), and **22** (workspaces), then **23** through **42**.
- Execution: application startup, not a Helm hook or a separate migration Job.
- This guide ships inside the chart archive as `issue-tracker/README.md`.
- Source and complete operations guide: https://github.com/ricsam/threadline/blob/main/docs/deployment/operations.mdx

## The collection header (0.57.2)

- **Actions:** the header of a project, All issues, a saved view or a personal board keeps its actions (search, **Display**, **Request edit access**, **New issue** and the menu) beside the title only while both fit. Otherwise the actions move to a row of their own under the title, where the search field takes up the room. Before, they stayed beside the title until the column was under 720 px, so beside an open issue panel or in a smaller window the title could shrink to nothing.
- **Owner and visibility lines:** a project's owner line and a view's visibility line stay on one line, give way before the title and end in an ellipsis. Before, the owner line could break after every letter and stand one letter per line.
- **Phones:** a saved table view's 48 px header no longer shows its visibility line, which overflowed onto the strip below, and its **← Views** link stays on one line.

No migration, API, CLI, template or operator-value change: stored data is unchanged, so the 0.57.1 application runs against the same data. Back up the full stopped-writer data directory and matching key/Helm state, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout. Open browser tabs keep the previous web app until reloaded.

## Octomerge team API keys otti_team_… (0.57.1)

- **Keys:** the Octomerge plugin's **Team API key** accepts `otti_team_…`, the form of the team API keys Octomerge creates since it renamed its credentials, and still `r5d_team_…`, the form of keys made before, which work as long as Octomerge accepts them. 0.57.0 and earlier refuse to save an `otti_team_…` key ("Invalid Octomerge team or team API key") before checking it with Octomerge.
- **Hints and messages:** the field says which key to enter and where a team administrator creates it. An invalid key gets "Invalid Octomerge team API key. Enter a team API key (otti_team_…) from the team's Integrations page." and an invalid team URL name a message of its own, both in the workspace's name for the service and before anything is sent.
- **Replacing a key:** a new key saved with the same base URL and team keeps the feed's position, the links and the project mappings. Revoke the old key in Octomerge once the new one works.
- **Unchanged:** the plugin's ID `r5d`, its settings and stored data, the feed, the REST API, the MCP tools and the CLI.

No migration, REST API, CLI, template or operator-value change: stored data is unchanged, so the 0.57.0 application runs against the same data. Its feed keeps working with a saved `otti_team_…` key, but it refuses to save the plugin's settings again until an `r5d_team_…` key is entered. Back up the full stopped-writer data directory and matching key/Helm state, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout.

## Octomerge MCP tools named otti_… (0.57.0)

- **Tool names:** with the Octomerge plugin enabled, MCP offers `otti_links_get`, `otti_link_add` and `otti_link_remove`, named after Octomerge's CLI, instead of `r5d_links_get`, `r5d_link_add` and `r5d_link_remove`. The old names have no aliases: calling one fails as an unknown tool.
- **Results:** the Octomerge service and team the workspace's plugin follows are `otti` (`{baseUrl, team}`) instead of `r5d`. The descriptions and the plugin's sentence in the server instructions say `otti.team` and the new names, and the plugin's description in **Workspace settings → Plugins** names the tools.
- **Unchanged:** the plugin's ID `r5d`, its settings and stored data, the REST route `/api/issues/:id/r5d-links` with its `r5d` field, the data of its badges (`pluginId` and their `r5d` object, also in `issue_get`) and the CLI (`threadline plugin otti …`, `run-mcp-tool` with the new names).

No migration, REST API, CLI, template or operator-value change: stored data is unchanged, so the 0.56.1 application runs against the same data, offering the old tool names again. Agents and their instructions must use the new names, and MCP clients should reconnect to refresh their tool lists. Back up the full stopped-writer data directory and matching key/Helm state, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout.

## Tag filters, the phone select bar and list taps (0.56.1)

- **Tags on board cards:** a click on a tag filters the board by it, and Ctrl/Cmd-click excludes it, as the board guide says. The link that covers a card had taken these clicks since 0.55.0; the chips now sit above it. While selecting on a phone, a tap on a tag still selects the card.
- **Select bar on phones:** the bar above a board or list (**Tap issues to select**) stays for the whole select mode and counts the selection, so selecting the first card or clearing the last no longer moves the page. **Done** leaves select mode and keeps the selection.
- **List cards on phones:** while selecting (**Display → Select issues**, or with issues selected), a tap anywhere on a card selects it, as on the board; rank arrows, links, badges and menus keep their own taps, and a tag selects the card instead of filtering the list.

No migration, API, CLI, template or operator-value change: stored data is unchanged, so the 0.56.0 application runs against the same data. Back up the full stopped-writer data directory and matching key/Helm state, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout. Open browser tabs keep the previous web app until reloaded.

## Threadline's own look, Inter and phone selection (0.56.0)

The web app returns to Threadline's own look and keeps the structure it gained in 0.55.0 (breadcrumbs, the issue page's **Details** panel, the people tagged in an issue shown on board cards). The server, API, CLI, chart templates and operator values are unchanged.

- **Look:** Thread Violet `#7050D9` for the primary action, links, focus rings, selection and charts, lavender-tinted neutrals (light page `#FCFCFD`) and a purple-black dark theme (page `#17151D`), instead of 0.55.0's Atlassian blue and Linear greys. The logo, `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, the PWA icons and `og-card.png` are violet again, and `site.webmanifest` and the `theme-color` metadata follow. Browsers may keep a cached favicon until it expires.
- **Forms:** issue states are tinted pills with an icon and a word, a closed issue's board card carries a **Closed** tag, lanes are lavender wells with a small dot, **List | Board** is a switch beside the title, tags are lavender chips and menus open from a vertical ⋮.
- **Cards and pages:** a board card's select box, drag handle and menu are in its top row and its rank is in its footer. The issue page reads first, with the state pill and the **Details** panel (which also lists the people tagged in the issue), and comments are a list with **Edit comment** and **Delete comment** beneath each. Sign-in has two halves again.
- **Layout:** collections keep 16 px gutters whether or not the issue panel is open, the navigation scrolls only up and down, and the selection bar centres between the navigation and the open panel.
- **Fonts and fields:** Inter ships with the app again (*Inter Variable*, one `.woff2` file per script, so a page loads the Latin file); JetBrains Mono no longer ships and code uses the system monospace. `font-src 'self'` keeps working. Text fields, text areas and selects take a soft `#DEDDE5` edge (`#40384D` on dark); checkboxes and radios keep a 3:1 edge.
- **Phones:** while selecting (**Display → Select issues**, or with cards selected), a tap anywhere on a board card selects it, or clears it, instead of opening the issue; the card's menu, rank arrows, links and badges keep their own taps.

No migration, API, CLI, template or operator-value change: stored data is unchanged, so the 0.55.0 application runs against the same data. Back up the full stopped-writer data directory and matching key/Helm state, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout. Open browser tabs keep the previous web app until reloaded.

## Corrected migration guide (chart 0.55.1)

Chart 0.55.0's packaged guide described application 0.55.0 as the redesign alone, with no migration. Application 0.55.0 also ships issue annotations, with migration **42**, and the git-mcp plugin; this guide covers all three. Chart 0.55.1's templates, values and application compatibility equal chart 0.55.0's.

## Issue annotations, the git-mcp plugin and the redesign (0.55.0)

Issue annotations:

- Tools and agents attach **badges, links, buttons and metadata** to an issue. Each annotation belongs to a source (the tool's namespace, such as `ci`) and is named by a key; writing the same source and key again replaces it.
- REST: `GET /api/issues/:id/annotations`, `PUT /api/issues/:id/annotations/:source/:key`, `DELETE /api/issues/:id/annotations/:source/:key` and `DELETE /api/issues/:id/annotations/:source`; issue reads gain `badges`. MCP: `issue_annotations_get`, `issue_annotation_set` and `issue_annotation_remove`, and `issue_get` returns `annotations`. Writes need edit access to the issue (and write scope for an API key); they are not issue edits (no history, notifications or `updatedAt` change).
- The web app shows badges on board cards, table rows, canvas cards and hover previews, and links, buttons and metadata under **Linked work** in issue details.
- Migration **42** adds the empty `issue_annotations` table, whose rows are deleted with their issue. It changes no existing data.

The git-mcp plugin:

- For a self-hosted git-mcp server, **0.3.0 or newer**: `Closed by <merge or pull request URL>` in an issue body or comment links the change and keeps its status fresh, and a merge into a mapped repository's default branch closes the issues its description or a directive names. Badges show merge requests as `MR !12` and pull requests as `#12`.
- A workspace administrator enables it in **Workspace settings → Plugins → git-mcp** with the server's base URL, a read-scope personal access token and project-to-repository mappings. It polls about once a minute and only reads; no webhook.

The redesign:

- **Light theme:** white pages and sidebar, sunken grey board lanes, raised white cards without outlines, blue-grey text (`#172B4D`), filled neutral default buttons and a blue primary button, following the Atlassian Design System.
- **Dark theme:** near-black layers (`#08090A` sidebar, `#0F1011` page, `#1C1C1F` cards and menus) with faint white borders, in the manner of Linear.
- **Brand colour:** Atlassian blue `#0C66E4` (light) and `#579DFF` (dark links, focus and selection) for the primary action, links, focus rings, selection and charts. The logo, `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, the PWA icons and `og-card.png` are recoloured, and `site.webmanifest` and the `theme-color` metadata follow. Browsers may keep a cached favicon until it expires.
- **Layout:** pages open with breadcrumbs above a 24 px title, a project's List and Board are tabs, the issue page has a **Details** panel (state, project, lane, deadline, rank, tags, creator, dates) in windows from 1100 px wide, and sign-in is a single card with the logo. Text is 14 px instead of 13 px.
- **Board cards** show the key, comment count, rank and up to three avatars of the people tagged in the issue (then `+N`); the author is no longer shown on cards. Issue state is a lozenge: Open, Closed, Not planned, Duplicate or Draft.
- The project owner line no longer has a crown icon.
- Fonts are still the bundled, self-hosted Inter and JetBrains Mono, so `font-src 'self'` keeps working.

Migration **42** is additive, and no chart-template or operator-value changes are required. Back up the full stopped-writer data directory and matching key/Helm state, rehearse **41 → 42** on a private copy, select the verified release image explicitly, never use `--atomic`, and compare rows/files after rollout. An older application starts against schema 42 and ignores annotations; for a full rollback, restore the backup taken before upgrading with its chart and image. Open browser tabs keep the previous web app until reloaded, and browsers may show a cached favicon for a while. The CLI's annotation and git-mcp commands come with the next `@ricsam/threadline` release (0.9.1 predates them), and Threadline for macOS gets the blue icon with its next release; CLI and macOS releases remain independent.

## Threadline brand (0.54.0)

- **Colours:** accent, focus rings, selection, selected rows and the created-issues chart series use Thread Violet `#7050D9` on light and Lilac `#A796FA` on dark instead of indigo `#5E6AD2`/`#7C86F0`.
- **Marks:** the sidebar header shows the Threadline icon instead of a generic stack icon; sign-in shows the Threadline logo and the thread motif on its story panel.
- **Icons and link previews:** the web app serves `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `site.webmanifest` and `og-card.png` from its root, and `index.html` links them with Open Graph and Twitter card metadata, so browsers show the icon in tabs and bookmarks, phones can add Threadline to the home screen and chat apps preview links. Like the rest of the web app's static files, they are served without sign-in.
- **Chart icon:** `Chart.yaml` sets `icon` to the Threadline app icon, which Helm repository browsers such as Artifact Hub show.
- The brand kit's sources (`brand/` in the repository) are not part of the image.

No database migration, API, chart-template or operator-value changes are required; schema remains **41** and stored data is unchanged. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. The 0.53.0 application runs against the same schema, so recovery can return to chart 0.53.1 and its image. Open browser tabs keep the previous web app until reloaded. Threadline for macOS gets the new icon with its next release; CLI and macOS releases remain independent.

## Source repository and image (chart 0.53.1)

Chart 0.53.1 updated the source repository links to `ricsam/threadline` and changed the default `image.repository` to `ghcr.io/ricsam/threadline`, keeping the Helm chart name `issue-tracker` for upgrade compatibility with existing releases and archives. Application compatibility remained **0.53.0** and the database schema **41**, with no migration or template changes; deployments pinning `ghcr.io/ricsam/issue-tracker` keep working unchanged.

## Workspace search, projects table and directives (0.53.0)

- **Workspace search:** **Search** at the top of the sidebar, or Cmd+K / Ctrl+K on any workspace page, finds issues that hold every word somewhere in their title, body or comments, with the issue lists' permissions (readable projects, unlinked issues, your own drafts); `12` or `!12` puts that issue first. It also lists matching projects, saved views and pages. It reads the new `GET /api/issues/search?q=&limit=` (up to 50; `{issues,hasMore}`, each issue with its `match` and a plain-text `snippet`), with an empty `q` listing the most recently updated issues.
- **All projects:** a **Cards** / **Table** switch, remembered per person and workspace in the browser, search over names, slugs, descriptions, owners and editors, owner and show filters, and sorting; search, filters and sort live in the URL (`q`, `owner`, `show`, `sort`). Client-side only, no API change.
- **Directives:** a tag-like placeholder in prose (`On <label>`, a bare `<host>`) counts as an HTML element only when a later closing tag ends it, so it no longer hides later `Depends on`, `Closed by` and other dependency directives; HTML blocks and closed elements still hide what they contain. Directives an open element hides are reported: MCP write receipts (`directiveChanges`) and `issue_get` directives include `ignored: [{kind, text, line, reason}]` when there are any, and the editor lists them below the text. Saved bodies and comments are read with the new rule from startup, without a migration or resave: directives that were ignored before now count for dependencies, inherited deadlines and pull-request links. GitHub's merge automation keeps its per-pull-request receipts, so pull requests it has already processed close nothing retroactively.
- **Drafts in archived projects:** authors can delete their own drafts there, whatever their project permission; published issues in archived projects still answer 409 until the project is restored. MCP `issue_delete` says so.
- **Web app:** the canvas's **Add issues to canvas** loads issues each time it opens, with **Refresh list** and **Create issue and add**; **Insert link** asks for the URL in the editor's toolbar instead of a browser prompt, which Threadline for macOS's web view never showed; tables sort issues without a project board lane, project, tags or tagged users last in either direction; boards restore their scroll position on Back.

No database migration, chart-template or operator-value changes are required; schema remains **41** and stored data is unchanged. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. The 0.52.0 application runs against the same schema, so recovery can return to chart 0.52.0 and its image (which ignores the directives that 0.53.0 newly reads). Open browser tabs keep the previous web app until reloaded. CLI and macOS releases remain independent.

## Plugins for selected members (0.52.0)

- **Who gets a plugin:** each plugin of a workspace is enabled for **Every member of this workspace** (how every plugin starts and every existing configuration stays) or **Only selected members**, chosen in **Workspace settings → Plugins** and saved with the plugin's other settings. Workspace and instance administrators change it; the owner sees it read-only.
- **For everyone else** the plugin is as if the workspace had it off: `GET /api/plugins` leaves it out (no buttons, menu items or CLI commands), issue reads leave out its links and badges, MCP leaves out its tools, and its routes, such as the r5d manual links, answer **The NAME plugin is not enabled for you in this workspace**. Its background work (the Octomerge feed, GitHub's merge automation) still serves the whole workspace.
- **API:** `PluginAdminSettings` gains `members:{scope:"all"|"selected",userIds}`; `PUT /api/workspaces/:slug/plugins/:id` takes it optionally, and omitting it keeps the saved choice, so older clients change nothing. Only the workspace's current members can be selected.

Migration **41** adds `workspace_plugin_settings.memberScope` (`all` for every existing row, or `selected`) and `workspace_plugin_members` (workspace, plugin, user), whose rows reference the plugin's settings and the person's workspace membership and are deleted with either, so leaving a workspace ends a selection. No setting, credential, state, link or membership changes. The migration is transactional and repeat-open safe.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 40→41 on a private copy and verify that only the migration record, the new `memberScope` column (`all` everywhere), the new empty table and its index change. Never use `--atomic`. Recovery means restoring the matching pre-upgrade data/key with the old image/chart, preserving newer writes separately.** An older application started against schema 41 ignores selections, showing every enabled plugin to every member, and cannot save plugin settings. Open browser tabs keep the previous web app until reloaded. CLI and macOS releases remain independent.

## Project owners and editors (0.51.0)

- **Owner:** every project names its owner under its name, on project cards and in **About this project**. Whoever creates a project owns it. The owner has Full access to the project whatever their workspace default or override says, manages its board (lanes, lane triggers, default filters), decides requests for edit access, adds and removes editors and can hand ownership to another member, optionally staying on as an editor. Workspace owners and administrators can do the same and can also leave a project without an owner. An owner who isn't a workspace manager can give a role only to members who can already see the project.
- **Editors:** Full access to the project and its board, whatever their override says. **Request edit access** on the project page, with an optional message, notifies the owner (or, without one, the workspace's owners and administrators), who **Approve** or **Decline** it in the notification or in **Project settings → Owner and editors**; the member is notified of the answer. Editors can step down; leaving the workspace ends a member's roles and pending requests there.
- **API, CLI and notifications:** `Project` gains `ownerId`, `owner`, `editors`, `projectRole`, `canManageEditors`, `canRequestEdit`, `editRequest` and `pendingEditRequests`; new routes under `/api/projects/:slug/access-requests`, `/editors/:userId` and `/owner`. Deciding requests and changing roles need a browser session; API keys can ask and withdraw. Notifications about project access are returned only to clients that ask with `include=projects` (the web app and Threadline CLI 0.7.0, which adds `project request-access` and `project withdraw-request`); Threadline for macOS and older CLIs see only notifications about issues, unchanged.

Migration **40** adds `projects.ownerId`, set to the creator where the creator is still a member of the project's workspace with Full permissions on it (directly, as a workspace owner or administrator, or as an instance administrator), and otherwise null; `project_editors` and `project_access_requests`; and triggers that keep owners and editors members and end a leaving member's roles and pending requests. It rebuilds `notifications` with `kind`, a nullable `issueId`, `projectId` and `requestId`, keeping every row's ID, sequence, times, read state and events and the AUTOINCREMENT counter, and recreates its four indexes plus one for requests. No membership, default, override, board, issue, view or plugin data changes. The migration is transactional and repeat-open safe.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 39→40 on a private copy and verify that only the migration record, `projects.ownerId`, the two new tables (empty), the four new triggers and the rebuilt `notifications` change. Never use `--atomic`. Recovery means restoring the matching pre-upgrade data/key with the old image/chart, preserving newer writes separately.** An older application started against schema 40 doesn't know owners and editors: editors lose their access and lanes follow creators again. Open browser tabs keep the previous web app until reloaded. CLI and macOS releases remain independent.

## Plugin settings for API keys (0.50.0)

- **Public plugin settings for keys:** `GET /api/plugins` now also answers personal API keys with read scope: the selected workspace's enabled plugins with their public, non-secret settings and the canonical origin, exactly what the workspace's members' browsers read, with project mappings filtered by project access. Plugin administration (`/api/workspaces/:slug/plugins`) remains browser-only, and secrets never leave the server.
- **CLI 0.6.0:** Threadline CLI 0.6.0's plugin commands use it: `threadline plugin list`, `plugin github project` and `plugin r5d project` (the Threadline project of a git checkout's remotes), and `plugin r5d link`, which links an agent's r5d session to an issue and shows the issue on the session. Against older servers those that read settings explain that they need 0.50.0.
- **Board card plugin actions:** every board card's ⋮ menu offers **Link r5d work…** and **Implement with r5d** for that card's issue where issue details offer them.

No database migration, chart-template or operator-value changes are required; schema remains **39** and stored data is unchanged. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. The 0.49.0 application runs against the same schema, so recovery can return to chart 0.49.0 and its image. CLI and macOS releases remain independent.

## Comment counts (0.49.0)

- **Comment counts:** every issue the REST API returns (`GET /api/issues`, project issue lists, issue details and the issues in write responses) has `commentCount`, the number of its comments, counted through the existing `comments(issueId)` index. MCP `issue_get` returns it with the issue's other fields; MCP tools and the web app are otherwise unchanged.
- **CLI 0.5.0:** Threadline CLI 0.5.0, which has a command for every web action on issues and boards, shows the count in its issue rows. Against older servers, which omit `commentCount`, it shows `-`.

No database migration, chart-template or operator-value changes are required; schema remains **39** and stored data is unchanged. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. The 0.48.0 application runs against the same schema, so recovery can return to chart 0.48.0 and its image. CLI and macOS releases remain independent.

## Issue ranking (0.48.0)

- **Votes:** every issue has a rank, its upvotes minus its downvotes, starting at 0 and able to go negative. Anyone who can edit an issue (Full access, or its author) votes with the arrows in issue details, the side panel, the **Rank** table column and board cards, as often as they like; read-only issues, personal drafts and archived projects show the rank with unavailable arrows. Votes are anonymous and are not edits: they change neither an issue's last update nor its history, and notify nobody.
- **Sorting:** **Rank** sorts project lists, **All issues** and table views, highest first (again for lowest first). **Sort by rank** in a board lane's **⋮** menu orders that lane's cards once from the highest rank to the lowest, keeping equal ranks in their current order. On project boards it needs edit access to every issue in the lane and records moved cards in their history; on personal and workspace boards it saves the view.
- **API and MCP:** `POST /api/issues/:id/vote` takes `{delta}`, a nonzero integer from −100 to 100, and `POST /api/projects/:slug/board/lanes/:lane/sort` takes `{by: "rank"}`; every issue read returns `rank`. MCP gains `issue_vote` (48 tools), and `issue_get`, `issue_list`, `table_view_get` and `board_view_get` report ranks.

Migration **39** adds `issues.rank INTEGER NOT NULL DEFAULT 0`, so every existing issue starts at 0. No other table, row, index or trigger changes; votes do not advance the content revision of migration 38, so they never invalidate cached deadlines. The migration is transactional and repeat-open safe.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 38→39 on a private copy and verify that only the migration record and the new column change. Never use `--atomic`. Recovery means restoring the matching pre-upgrade data/key with the old image/chart, preserving newer writes separately.** The 0.47.0 application was also verified to run against schema 39: it ignores the rank, leaves ranks unchanged and creates issues at rank 0, so 0.48.0 started again later still has them. Open browser tabs show no ranks until reloaded. CLI and macOS releases remain independent.

## Faster issue pages (0.47.0)

- **Parsed once:** dependencies, "Referenced in" backlinks, inherited deadlines, MCP directive reports and GitHub pull-request linking read every issue body and comment of a workspace. Each body is now parsed once and shared by all of them until it changes, with a bound that holds the largest workspace the dependency graph accepts. Before, each had a smaller cache that stopped helping once a workspace's issues and comments passed about two million characters, so every such request parsed the whole workspace again, while the single server thread made every other request wait. "Referenced in" also parsed each body twice.
- **Inherited deadlines** are cached until issue or comment content changes, instead of until any database write: plugin state, sign-ins and API-key use no longer invalidate them. Who may see a deadline's source issue is still checked against current permissions on every read. Plugins no longer rewrite unchanged state or links after each poll.
- **Link refreshes:** pages refresh the plugin links of every issue they show (board cards, table rows, canvas cards and the open issue) with one `GET /api/issues/external-links?ids=…` request every 10 seconds instead of one request per issue, and pause while the page is hidden, catching up when it is shown again. The plugin settings on issue pages also pause while hidden. `GET /api/issues/:id/external-links` remains for pages loaded before the upgrade.

Migration **38** adds `content_revision` (one row) and seven triggers on `issues`, `comments` and `workspaces` that advance it when issue content, comments or a workspace slug change. It is additive: no existing table, row, index or trigger changes, and it is transactional and repeat-open safe; startup recreates the triggers if a later rebuild of one of those tables dropped them.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 37→38 on a private copy and verify that only the migration record and the new table change. Never use `--atomic`. Recovery means restoring the matching pre-upgrade data/key with the old image/chart, preserving newer writes separately.** The 0.46.0 application was also verified to run against schema 38: it ignores the new table, and the triggers keep counting its edits, so 0.47.0 started again later sees them. Open browser tabs keep refreshing links one issue at a time until reloaded. CLI and macOS releases remain independent.

## Text before mentions (0.46.0)

- **Mention with text:** the **Mention** dialog for selected issues (tables, boards, canvases and relationship lists) has an optional **Text before the mentions**, one line of Markdown of up to 200 characters. With text, every selected issue gets one new line: the text, then each chosen teammate's mention, comma-separated, in the order they were chosen, including teammates an issue already mentions. A **Preview** renders that line before saving. An issue that already has exactly that line is left unchanged, so repeating the action is harmless. Without text, the dialog behaves as before and adds only missing mentions.
- **Validation:** the line must stay one paragraph in which every mention parses, so text that would start a heading, list, quote, table, code block or HTML, or leave a code span or link open around the mentions, is refused in the dialog and with a 400 response. As anywhere in an issue body, hashtags in the text become tags.
- **API and MCP:** `POST /api/projects/:slug/issues/tag` and `POST /api/issues/tagged-users` accept an optional `prefix`; MCP `issue_tag_users` gains an optional `prefix` (still 47 tools). Requests without `prefix` behave exactly as before. A 0.45.0 server rejects `prefix` as invalid input.

No database migration, chart-template or operator-value changes are required; schema remains **37** and stored data formats are unchanged: the added line is ordinary Markdown in the issue body, which older images read unchanged. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. Reconnect MCP clients to refresh tool descriptions. CLI and macOS releases remain independent.

## Notifications, issue deletion, dependency buttons and pull-request badges (0.45.0)

- **Notifications:** people mentioned in an issue (its body or any comment) are notified about new mentions, comments, edits, closing and reopening, project and lane moves and new deadlines, from the browser, lane actions, plugins, the API and MCP alike; the actor, people who cannot read the issue and drafts never. **Notifications** in the navigation shows the unread count across workspaces, with a popover inbox and a `/notifications` page; opening an issue reads its notifications. `GET /api/notifications`, `GET /api/notifications/updates` (a long-poll of up to 25 seconds) and `POST /api/notifications/read` serve the web app and the macOS companion; read API keys can list, write keys can mark. There is no email or push delivery.
- **Issue deletion:** workspace owners and administrators (including instance administrators) permanently delete published issues, and members their own drafts, from the issue's **⋮ Issue actions** menu or **Delete selected issues** in tables; `DELETE /api/issues/:id`, `POST /api/issues/delete`, MCP `issue_delete` (47 tools) and CLI `issue delete`. One transaction removes the issues with their comments, history, notifications, board and view placements, plugin links and state, and uploads no other issue references; other issues' text is never edited, and numbers are never reused. Deletion cannot be undone except by restoring a backup.
- **Dependencies and pull requests:** **Add dependencies…** and **Make dependency of…** edit the Markdown directive of the issue that gains the dependency, with that issue's permissions. Pull-request badges show `#number` with a state icon; more than three collapse into one menu badge, and the GitHub plugin titles its links with the pull request's title (saved links refresh on the next poll).

Migration **37** adds `notifications`, `notification_events` (references to `issue_history` rows, so no issue content is copied) and `notification_sequence`. It is additive: existing tables, rows and timestamps are unchanged, and earlier activity creates no notifications. The migration is transactional and repeat-open safe. Allow at least 30-second requests through reverse proxies (nginx's 60-second and Cloudflare's 100-second defaults do).

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 36→37 on a private copy and verify that only the migration record and the three new tables change. Never use `--atomic`. Recovery means restoring the matching pre-upgrade data/key with the old image/chart, preserving newer writes separately; running an older image against schema 37 is untested.** Reconnect MCP clients afterwards to refresh tool descriptions. CLI and macOS releases remain independent; the CLI's `issue delete` ships with its next release, and native notifications need macOS app 0.45.0.

## Workspace-owned plugins (0.44.0)

- **Settings:** **Workspace settings → Plugins** replaces **Administration → Plugins**. Workspace administrators (and instance administrators, who administer every workspace) change a workspace's plugins; the workspace owner sees them read-only; API keys can do neither. `GET /api/workspaces/:slug/plugins`, `PUT /api/workspaces/:slug/plugins/:id` and `POST /api/workspaces/:slug/plugins/github/poll` replace the removed `/api/admin/plugins` routes.
- **Isolation:** each workspace has its own settings, encrypted credentials, state, r5d feed and GitHub automation, acting only on its own projects and issues. Project mappings must name the workspace's projects; work items and pull-request references naming another workspace's issues are ignored. GitHub automation acts as the workspace administrator who saved the settings, with that person's member access to each mapped project. MCP plugin tools are offered while the plugin is enabled in a workspace the caller can enter.
- **Outbound requests:** workspace administrators, including users who create their own workspace, choose the r5d service URL, so the server makes HTTPS requests to a service they name. Restrict egress or disable user workspace creation where that matters.

Migration **36** replaces `plugin_settings` and `plugin_state` with per-workspace `workspace_plugin_settings` and `workspace_plugin_state` and drops the old tables; `plugin_links` is unchanged. The earlier instance-wide configuration goes to the workspaces it applied to, keeping its enabled setting and encrypted credentials: GitHub to each workspace whose projects it maps (Default when it maps none); r5d to Default and each workspace whose projects it maps or whose issues have manual r5d links. Each copy keeps only its own workspace's mappings. Manual r5d links, merge receipts and pull-request refresh times follow their issue's or project's workspace; the r5d feed and GitHub automation actor are copied to each receiving workspace. Other workspaces start with plugins off. The migration is transactional and repeat-open safe. Review **Workspace settings → Plugins** in each workspace afterwards.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse 35→36 on a private copy and verify that only the migration record and plugin settings/state tables change, that every configuration moved to the expected workspaces with byte-identical credentials and that state rows are preserved. Older images cannot start against schema 36 (the instance-wide plugin tables are gone): never use `--atomic` or image-only rollback. Recovery requires the matching pre-upgrade data/key and old image/chart, preserving newer writes separately.** Reconnect MCP clients afterwards to refresh tool descriptions. CLI/macOS releases remain independent.

## Filters, canvas dependency arrows and hover previews (0.43.0)

- **Filters:** option fields (State, Project board lane, Tags, Tagged users, Creator and Project) edit their values as a checklist, so one chip can match several values: **is** reads **is one of** when several values are checked, and **is not** reads **is none of**. Long lists are searchable. Clicking a tag in an issue table or on a board card adds a **Tags is #tag** chip and highlights the tag; Cmd/Ctrl-click excludes it instead, and clicking a highlighted tag removes its filter. Filter editors now open above the project board's **Unassigned issues** dialog.
- **Canvases:** drag from a card's right-edge dot onto another card to make that issue depend on it, or click an arrow to remove the dependency. Arrows are the issues' Markdown dependency directives, so these edits save immediately with issue permissions and change history. `POST /api/issues/dependencies` now joins the body's existing directive in its own style, and the new `POST /api/issues/dependencies/remove` removes a prerequisite's references from the dependent's body and from comments the user may edit, atomically (409 when someone else's comment also declares it).
- **Issues and views:** resting the pointer on an issue link opens a read-only preview; **Depends on**, **Blocks** and **Referenced in** lists show each related issue's project; `@`, `#` and `!` suggestion menus float at the typed token without resizing the editor; board, table and canvas views and every **Views** tile have a ⋮ menu with **View settings** and **Delete view**, replacing the **About this board** dialog.

No database migration, chart-template or operator-value changes are required; schema remains **35**. Saved table/board-view and project-default filters may now store the operator `isNoneOf` (with `values`), written only when several values are checked under **is not**; one checked value is still stored as `is`/`isNot`, and existing filters keep their meaning. A 0.42.x image ignores `isNoneOf` conditions when reading (showing more issues until the filter is edited) and rejects them on API writes; dependency edits are ordinary Markdown that older images read unchanged. MCP `view_create`/`view_set_filters` and the CLI accept `isNoneOf`; reconnect MCP clients to refresh tool descriptions. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. CLI/macOS releases remain independent.

## Synced board-view lane order (0.42.1)

Cards in board-view lanes that one-way project sync feeds can be reordered again: saves previously discarded the new position of a synced card that stayed in its lane, and every pull re-sorted synced cards into project-board order. Manual and synced cards now share the board view's own order. Reordering within a lane persists, never runs lane actions and never changes a project board; pulls copy membership and lanes only, so project-board reorders no longer reorder a board view or advance its revision. Cards that a pull adds or moves into another lane are appended to that lane, unless the card was already placed in that lane on the board (such as the drop position of a move into a mirrored lane). Moving a synced card to another lane behaves as in 0.42.0.

No database migration, chart-template, operator-value or stored-data-format changes are required; schema remains **35**. Existing synced cards keep their displayed order until rearranged. An 0.42.0 image can read data written by 0.42.1; its next pull re-sorts synced cards into project-board order again without losing membership. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. CLI/macOS releases remain independent.

## Mirrored board-view lanes and view tools (0.42.0)

Board views (private or shared saved boards) that use one-way project sync now mirror project boards in lanes that sync maps 1:1, meaning every contributing project maps exactly one of its lanes into them. Adding a card to such a lane, or moving one there, also moves the issue to its own project's mapped lane on that project board, with the mover's issue permissions. The project move is best effort: drafts, issues the mover cannot edit, archived projects and inactive project lanes keep their placement and are reported without failing the board change, and project-board lane triggers do not run. Mirrored lanes no longer accept project-move lane actions (`moveToProject`, project-scoped `moveRelated`); a save that only changes the mapping, and configurations saved earlier (including default reverse project-move actions staged by earlier sync editors), supersede them instead. Saved-board create/update responses include `projectMoves`.

MCP read keys gain `table_view_get` and `board_view_get`; read-and-write keys gain `view_create`, `view_update`, `view_delete`, `view_set_filters` and the board-view card, lane, trigger and sync tools (`board_view_add_issues`, `board_view_move_issues`, `board_view_remove_issues`, `board_view_update_lanes`, `board_view_set_lane_triggers`, `board_view_update_sync`), for 46 tools in total (17 read). They reuse the REST permissions and the browser's semantics. Reconnect MCP clients to refresh tool discovery. The matching CLI commands ship with the next independently versioned CLI release.

No database migration, chart-template, operator-value or stored-data-format changes are required; schema remains **35**, and superseded lane actions keep the existing action shapes. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. CLI/macOS releases remain independent.

## MCP view and canvas tools (0.41.0)

Read keys on `/mcp` gain `view_list` (the boards, canvases and tables the user can open) and `canvas_get` (a canvas's roots, displayed dependency cards and edges); read-and-write keys gain `canvas_add_issues` and `canvas_remove_issues`, for 34 tools in total (15 read). Canvas edits mean exactly what the browser's **Add issues to canvas** and **Remove selected** mean, are applied to the latest saved canvas with its revision, re-apply on a concurrent save instead of overwriting it, and never change issues, dependencies or view metadata. Existing view and issue permissions apply unchanged. Reconnect MCP clients to refresh tool discovery.

No database migration, chart-template, operator-value or stored-data-format changes are required; schema remains **35** and saved canvases keep their format. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. CLI/macOS releases remain independent.

## Selected-issue copying and multi-project sync (0.40.0)

Select issues in tables, project/saved boards or the dependency canvas and use **Copy** or **Cmd+C / Ctrl+C** for a compact Markdown list with canonical links and displayed metadata. Bodies/comments are excluded; highlighted text and editors retain normal Copy behavior. Copy feedback reports success or failure. Read-only and archived issue selection does not grant write access; drafts remain marked private.

Private and workspace-shared boards can pull from multiple project boards with independent lane mappings. Legacy single-source configuration remains supported; manual membership, permissions and sync provenance remain independent. No database migration, chart-template or operator-value changes are required; schema remains **35**. Back up the full stopped-writer data directory and matching key/Helm state, then select the verified release image explicitly. Older images cannot interpret newly saved multi-source arrays despite the unchanged SQL schema: preserve newer writes and use compatible configuration/data with its matching image for recovery, rather than blindly downgrading. CLI/macOS releases remain independent.

## Related-issue board groups (0.39.0)

Project, private and workspace-shared boards automatically frame visible same-lane ancestors and transitive dependencies. Readable off-board or other-lane intermediates can connect a path without becoming group members; overlapping families and cycles appear once. Group headings and Group actions move the displayed group, while individual cards keep independent dragging and member ordering. Filters never import hidden cards, and saved placement/order stays unchanged until an explicit move. Existing permissions, saved-board queues and configured lane actions remain authoritative.

Dependency edges are permission-filtered reads, with stale-response rejection and an ungrouped fallback/retry on failure. No database migration, chart-template or operator-value changes are required from 0.38.0; schema remains **35**. Back up the full stopped-writer data directory, matching settings key, Helm state and prior image/chart, then pin the verified new image explicitly. Verify existing rows, files, permissions and placements are preserved. Older upgrades still require the migration/recovery steps below; never use image-only rollback across schema changes. CLI/macOS releases remain independent.

## Unified private/shared Views and Table views (0.38.0)

Migration **34** replaces personal/workspace board stores and dependency canvases with canonical `views`, `view_board_cards` and `view_board_synced_cards` tables. Old SQL names become read-only compatibility views, not writable copies. Board IDs, configuration bytes, revisions, timestamps, cards/order and sync provenance are preserved. Canvas roots, hidden cards, positions and revisions are preserved in owner-private Views with new view IDs/timestamps. Existing memberships and invitations gain `viewScope=all`, `viewPermission=write`, `viewIds=[]` to preserve historical shared-board access; new grants default to selected/read with no selected views. Revocation triggers prune selected grants when a shared view becomes private or is deleted. Migration **35** widens the kind constraint to include Tables while retaining all existing rows, grants, aliases, indexes and triggers. Both are transactional and repeat-open safe.

Views can be private or workspace-shared, with selected or all-current-and-future access and Read only / Read + write. Workspace membership is required even for instance administrators; view access never grants access to restricted issues. Table views save search/filters and dynamically match issues; sort/column/page preferences stay personal. Project boards remain unchanged. Shared view creators/workspace managers control metadata and visibility; readers cannot mutate layouts. Legacy UI/API routes retain compatibility subject to current view authorization.

Lane comments now use the rich editor with teammate/tag/issue autocomplete. Choosing a project-sync source or changing mappings stages editable project-move trigger defaults; opening existing settings does not retrofit actions, and saving configuration does not execute them. r5d work can be linked without launching an agent or changing sharing; configured-team known URLs and issue-edit permission are required, and branch activity is grouped compactly.

**Back up the complete stopped-writer data directory, matching settings-key Secret, Helm state and old image/chart before startup. Rehearse 33→35 on a private copy, compare every legacy board/canvas through compatibility aliases, all unaffected tables and retained files, and verify integrity/foreign keys and idempotence. Never use `--atomic` or image-only rollback: older applications cannot write the retired tables or enforce view grants. Recovery requires the matching pre-upgrade data/key and old image/chart, preserving newer writes separately.** No operator values or template changes are required. CLI/macOS releases remain independent.

## Project revisions, MCP workflows, deadlines and staged canvas edits (0.37.0)

Migration **32** adds nullable `issues.deadlineAt`; existing issues start without explicit deadlines. Migration **33** adds `projects.revision INTEGER NOT NULL DEFAULT 1`; every existing project starts at revision **1**. Both run transactionally at application startup and are idempotent. Existing content, timestamps, history, access, settings, canvases and placements are otherwise unchanged.

Issues can carry explicit deadlines; children inherit the earliest transitive parent deadline, and linked minimum/maximum bounds are enforced on edits. Issue selections gain **Add dependencies** and **Make dependencies of…**. MCP expands from 20 to **30 tools** (13 read, 17 write): `project_create`, `project_update`, `project_archive` and `project_restore` require `expectedRevision`; `issue_set_project`, `issue_deadline_set` and explicit `issue_publish` require `expectedUpdatedAt`; `issue_history`, `issue_deadline_get` and `project_board_get` add reads. REST project PATCH accepts optional `expectedRevision`, and real metadata/archive changes increment the revision. `POST /api/issues/:id/publish` publishes the creator's draft. Legacy `issue_reopen` still publishes the caller's own drafts in this release, but that behavior is **deprecated**: migrate draft workflows to `issue_publish` before a later, announced breaking change. There are no administrative or deletion tools.

On the private dependency canvas, newly added cards are placed from their measured size near related cards without overlapping or moving existing cards; optional **Auto-organize** rearranges all cards. Additions, removals, clearing and moves stay in the browser until **Save canvas**; **Discard changes** restores the saved canvas, and navigation/reload guards warn about unsaved edits. `POST /api/me/canvas/preview` resolves a draft with save-equivalent access checks and limits without persisting it.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse the applicable migration sequence (32→33, or 31→33 from 0.36.0) on a private copy and verify every existing project has revision 1, any newly added `deadlineAt` values are null and all other rows and uploads are unchanged. Never use `--atomic` or image-only rollback: older binaries do not maintain project revisions (so stale-write guards could later accept outdated edits) and, before schema 32, do not enforce deadlines. Recovery requires matching pre-upgrade data/key and old image/chart, preserving newer writes separately.** Refresh MCP discovery; no operator-value changes are required. CLI and macOS releases remain independent.

## Optional workspace ownership and closed-issue lanes (0.36.0)

Migration **31** adds nullable `workspaces.ownerId` and membership-integrity triggers. Every existing owner starts **unset**; memberships, administrator roles, project grants, content, settings and placements remain unchanged. An existing workspace/system administrator may assign, transfer or clear ownership among current members. Owners gain workspace-wide Full access and member/invitation/project management, but not workspace name/discovery/ownership changes or administrator-role escalation. Assigned owners cannot be removed from membership until ownership is transferred or cleared. Creator-only drafts, archive rules and creator-only shared lane/default policies remain enforced.

Closed published issues can now be added to a project board or moved between lanes without reopening. Explicitly configured lane actions can still change lifecycle or related issues; review them before moving cards. Draft and permission restrictions remain. Duplicate GitHub/r5d links to the same PR are displayed once, preferring GitHub metadata while preserving both stored records and separate session links.

**Back up the full stopped-writer data directory (including WAL/SHM and uploads), matching settings-key Secret and old image/chart before startup. Rehearse schema 30→31 on a private copy and verify all owners are unset and existing data/access is unchanged. Never use `--atomic` or image-only rollback: older binaries do not enforce owner access/membership protections. Recovery requires matching pre-upgrade data/key and old image/chart, preserving newer writes separately.** Refresh MCP discovery; no operator-value changes are required. CLI and macOS releases remain independent.

## Opt-in board automation and canvas hiding (0.35.0)

Migration **29** adds empty `dependency_canvases.hiddenIds`, preserving roots, positions and revisions. Migration **30** adds empty `project_boards.laneTriggers` and two empty provenance tables, `personal_board_synced_cards` and `workspace_board_synced_cards`. Existing issues, comments, history, access, manual placements and saved-board configuration/revisions remain unchanged. Migrations run transactionally at application startup and are idempotent. Automation and sync remain disabled until explicitly configured; upgrading does not move or close existing cards.

Ordered lane-entry actions can close/reopen issues, add/remove tags, add comments and move direct/transitive dependencies or dependents. They run with the actor's access, atomically and within bounded traversal limits; automatic moves do not recursively execute actions. Same-lane reordering does not repeat actions. Actions may change issue content/state and related placement, so review configuration before enabling them.

Personal/workspace boards can optionally pull from one project board using explicit lane mappings or skips. Sync reconciles on load/refresh/save, not as a background stream. Source project placement wins for synced cards; underlying manual membership is retained and restored when sync no longer applies. Saved-board lane moves affect the source project only through an explicitly configured push action. Project boards cannot target saved boards. Existing independent manual-board behavior remains the default.

**Back up the complete data directory (SQLite WAL/SHM and uploads included), matching settings-key Secret and old image/chart before startup. Rehearse the applicable migration sequence on a private copy. Do not use `--atomic`, automatic Helm rollback or an older image against schema 30: recovery requires matching pre-upgrade data/key and image/chart, preserving newer writes separately.** Verify empty automation/provenance defaults and unchanged existing content, settings, access and placements. No deployment-value changes are needed. Refresh MCP tool discovery; npm CLI and macOS releases remain independent.

## Explicit saved-board membership and dependency alias (0.34.0)

Personal and workspace boards now start empty, including **Save as board** flows. Use **Add issues** to select readable issues and a lane; filters and search only narrow already-added cards. **Remove from board** removes only that board's membership. Existing explicit placements, order and permissions remain; issues previously shown only because they matched filters disappear from that view until manually added. The issues themselves and other boards are unchanged. This is a behavior change, not a data migration.

`Child-Issues` is a case-insensitive alias for existing dependency directives in saved bodies and comments, with the same inline/list/link syntax and permission checks; it does not create a separate hierarchy. The release also includes configurable r5d launch prompts, calendar-based statistics, unassigned-issue and incoming-reference navigation, appearance choices, project-description formatting and expanded MCP search/relationship/directive tools. Refresh MCP tool discovery after upgrading. The npm CLI and macOS app are independently released.

Schema stays **28**. Preserve the full data/key backup, existing PVC, settings Secret, routing and operator values. Select the verified release image explicitly after CI; upgrading only the chart does not update an existing image tag. Older-source restores can reintroduce implicit board membership and lose recognition of the new alias; review the matching backup and old behavior before recovery.

## Markdown dependencies and private canvas (0.33.0)

Migration 28 transactionally converts legacy parent/child relationships into `Depends on !number` directives in the existing parent's body, using workspace-local issue numbers. Existing body content is retained; parser-verified insertion handles unclosed Markdown fences/HTML. IDs, metadata, timestamps, history, comments, attachments and board placement are preserved. It then drops `issue_relationships` and creates empty private, user/workspace-scoped canvas storage. Corrupt cross-workspace legacy edges fail startup explicitly. Reopening an already migrated database does not duplicate directives.

Dependencies now derive from saved issue bodies and comments; editing or removing directives updates the graph. The old sub-issue endpoints and `parentId` creation input are removed. Board progress uses `/board/dependency-progress`. Existing parent/sub-issue history remains readable with permission redaction. Review integrations against `docs/api-contract.md`; the old relationship model is not retained in parallel.

**Back up the complete data directory, including SQLite WAL/SHM sidecars and uploads, and the matching settings-key Secret before startup. Schema 28 is incompatible with older binaries. Rollback requires restoring the matching pre-upgrade data/key backup and its old image/chart; never use image-only rollback or `--atomic`.** After upgrade, verify converted directives resolve to the original children, no unrelated content/timestamps/history changed, and canvas access is private. No new operator values or template changes are required.

## Workspace-only permissions (0.32.0)

Migration 27 transactionally preserves existing effective project access, including old private-project denials as explicit **None** overrides and owner/shared-user access, before dropping `project_members`, `projects.visibility`, `projects.ownerId`, and `workspace_members.legacyAccess`. Memberships, defaults, existing overrides, immutable creators, content, IDs, history, uploads, boards/defaults, invitations and pins are preserved. Nonmembers gain no access. Future members and changes to defaults follow workspace permissions, not the removed visibility model.

Ordinary new accounts no longer automatically join the initial workspace; they need invitations to join existing workspaces. New instance administrators retain initial-workspace admin enrollment. Shared project lanes and filter defaults require the immutable creator with Full access. Project details and workspace member/invitation editing now use dedicated pages.

**Breaking API changes:** `/api/projects/:slug/access` is removed; project visibility/owner/sharing fields and `legacyAccess` responses are removed. Obsolete project inputs and `convertLegacyAccess` are rejected. Use workspace membership defaults and explicit project overrides, including `none`; remove an override to inherit the default.

**Before startup, back up the full data directory and matching settings-key Secret. Schema 27 cannot be used by older binaries. Recovery requires restoring the matching pre-upgrade data/key backup with its old image/chart, never image-only rollback or `--atomic`.**

## Workspace boards and lane naming (0.31.0)

Any workspace member can create, edit, rename, or delete a workspace-owned saved board. Settings—including filters, search, lane order/names, hidden/collapsed lanes and card placement—are shared. Issue permissions are unchanged; personal boards stay private and project placements remain independent. **Project board lane** labels and the All issues column explicitly refer only to project placement.

Migration 25 creates workspace board/placement tables. Migration 26 converts lane display names/overrides in project, personal and workspace boards to lowercase alphanumeric names separated by single dashes, like tags. Stable internal lane IDs, cards/order, saved filter values, issue data, timestamps and historical audit events are preserved. Unexpected name collisions receive deterministic numeric suffixes. New/renamed names are strictly validated; built-in display names are `todo`, `in-progress`, `done`.

Automated unit/API/CLI/Playwright/native tests and test-only tooling have been removed at the owner's request. CI performs type/build/package and Helm validation; functional verification is manual in the UI. No new deployment configuration is required.

## Workspace statistics (0.30.0)

Adds a permission-aware workspace statistics page with daily activity, open/closed trends, contributor/tag/Todo-project leaderboards, and project/date filters. All personal drafts are excluded. Statistics are read-only aggregates over existing schema 24; existing data, permissions, board placement, storage and Secrets are unchanged. Historical trends use recorded transitions and disclose gaps in legacy history. No background job, external service, or new configuration is needed. Back up and pin the published image before upgrading as below.

## Personal boards and permission migration

Migration 23 preserves legacy grants while adding permission sets and backfilling immutable project creators (`creatorId` from `ownerId`). Migration 24 additively creates personal board/configuration tables and nullable project default filters. Personal boards start empty and project default filters remain unset; existing shared boards, issue placements, content and timestamps do not drift. No new deployment values are required. Personal boards do not grant access to otherwise inaccessible issues; verify owner-only board visibility and current issue access after upgrading.

## Before the first workspace upgrade (historical migration 22)

Migration 22 puts existing content into one initial workspace. Choose its name and URL slug **before the first startup of the new image**:

```yaml
migration:
  workspaceName: "Acme"
  workspaceSlug: acme
```

Defaults are `Default` and `default`. Names are trimmed to 1–100 characters; slugs must be 1–70 lowercase letters/digits with single hyphen separators. Invalid settings fail startup validation even on an already-migrated database. Helm supplies `MIGRATION_WORKSPACE_NAME` and `MIGRATION_WORKSPACE_SLUG`; non-Helm deployments can set those variables directly. The internal workspace ID remains `default`, even with a custom display name/slug. Existing project/issue IDs, issue numbers, content, comments, attachments, history and board placements are preserved. New workspaces have independent issue-number sequences.

These settings initialize migration 22 only. Changing them after migration 22 has completed does **not** rename or move existing content; restarts preserve the saved workspace. Do not erase the database, remove migration records, or rerun bootstrap to apply a different slug. Keep the intended values in deployment configuration for disaster recovery onto a pre-22 backup.

## Safe upgrade checklist

1. Record the current chart, image digest, database migration version, Helm values, release/namespace, PVC and bound PV identity, UID/GID/fsGroup, ingress/BASE_URL, and settings Secret reference. Preserve the exact existing storage and routes; do not create replacement claims or rotate the settings key.
2. Pause reconcilers/automation and stop application writes. Stop the single app instance and confirm its pod/process has exited. A Recreate strategy alone is not a consistent backup procedure.
3. Back up the **entire `DATA_DIR`** (normally `/data`), including SQLite, any WAL/SHM sidecars, uploads and other retained files, as one consistent stopped-writer set. Securely back up the matching settings encryption-key Secret through the secret-management system. Do not print its contents or put it in values/source control. Verify the backup can be restored.
4. Wait for release CI to pass and the intended image to be published. Resolve and record its immutable registry digest. Chart `appVersion` does not select an image and publishing a chart does not deploy it. Do not use `main`, invent a digest, or retain the old image while merely upgrading the chart.
5. Merge the migration settings into the **existing production values**, keeping PVC, Secret, UID/GID, ingress, storage and other environment settings unchanged. Render and review the manifests before applying them.
6. Upgrade with the explicitly pinned chart and image. Do **not** use `--atomic`: automatic old-image rollback is unsafe after database migration. Start exactly one instance and wait for readiness.
7. Verify migration version **42** with an empty `issue_annotations` table, `workspace_plugin_settings.memberScope` (`all` for every existing configuration), an empty `workspace_plugin_members`, `projects.ownerId`, `project_editors` and `project_access_requests` as 0.51.0 left them (when upgrading from earlier: the creators who had Full permissions as owners, and no editors or requests), the four project-role triggers, the rebuilt `notifications` (same rows, `kind` `issue`), `issues.rank`, the `content_revision` row and seven content-revision triggers, the three notification tables, the plugin settings of each workspace (expected workspaces, enabled settings, mappings and saved credentials) and preserved plugin state, as well as preserved board/canvas content through legacy aliases, existing membership/invitation all/write view grants and unchanged project grants. Compare unaffected rows, project revisions, deadlines, owners, content, history, files, placements and sync provenance to the rehearsed snapshot. Check private-view isolation, shared reader/writer access, independently enforced issue permissions, a creator-only draft, attachment download, local login and OIDC. Inspect logs without exposing secrets. Only then resume writes/automation.

Example (replace every placeholder; `production-values.yaml` is the reviewed existing configuration):

```sh
helm repo add issue-tracker https://threadline-charts.r5d.app
helm repo update
helm show chart issue-tracker/issue-tracker --version 0.57.2
# Confirm the published release image/digest after CI; tag@digest pins its bytes.
export IMAGE_TAG='sha-<published-commit>@sha256:<verified-registry-digest>'
helm template issue-tracker issue-tracker/issue-tracker \
  --version 0.57.2 --namespace issue-tracker -f production-values.yaml \
  --set-string image.tag="$IMAGE_TAG"
helm upgrade issue-tracker issue-tracker/issue-tracker \
  --version 0.57.2 --namespace issue-tracker -f production-values.yaml \
  --set-string image.tag="$IMAGE_TAG" --wait --timeout 5m
```

Use the actual existing release name/namespace, not a new release. The template constructs `image.repository:image.tag`, so the tag-and-digest form above yields `ghcr.io/ricsam/threadline:sha-...@sha256:...`. A failed wait does not prove migration failed: inspect state before taking recovery action. Never blindly retry writes.

## Intentional client and permission changes

- Canonical UI routes are `/w/SLUG/projects/...` and `/w/SLUG/issues/NUMBER`. Old unscoped `/projects` and `/issues` bookmarks are not the canonical routes; update bookmarks and integrations. The standalone `/new` composer has a workspace selector.
- `Issue.id` remains the globally stable internal key. `Issue.number` is workspace-local and must not be substituted into internal-ID mutation routes. Use `GET /api/issues/by-number/NUMBER` to resolve it, then mutate the returned ID.
- Send `X-Workspace-Slug: SLUG` on scoped data requests, especially with a custom initial slug. At the REST layer, an omitted header falls back to the saved initial workspace's slug (the workspace with internal ID `default`), not necessarily the literal slug `default`; explicit client defaults may differ. CLI supports `--workspace`/`THREADLINE_WORKSPACE`; MCP tools accept `workspace`. Discovery does not grant content access.
- Migration 27 preserves existing effective access using explicit workspace overrides, then removes legacy visibility/sharing/membership fields. **None** denies a project; **Inherit default** removes its override. Ordinary new accounts need invitations; public workspace listing does not enroll users.
- Hidden/public workspace listing, None/Read/Full defaults and specific Read/Full overrides are separate from authentication. Specific overrides win; read-only membership cannot edit other members' issues or project placement even with a write-scoped key; shared-view layout edits additionally require view write permission, and metadata/visibility changes require the creator or workspace manager. Private views remain owner-only. Personal drafts retain creator-only privacy.

## Rollback and recovery

An old image or `helm rollback` cannot undo migrations. If recovery is necessary, stop the new application and all writes first. Preserve the failed upgraded data separately if it contains newer writes. Restore the **matching pre-upgrade complete data backup and settings Secret**, then run its matching pre-upgrade image/chart with the original PVC/UID/ingress configuration. Verify integrity and permissions before resuming traffic. Do not run an older image against the migration-37 database, delete a PVC, or replace the encryption key as a troubleshooting shortcut.
