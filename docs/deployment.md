# Deployment guide

Issue Tracker is a single-instance application backed by SQLite. Its database, uploads, and encrypted runtime settings are all stored under `/data` and must survive pod replacement.

## 0.57.2 The collection header (schema 42 unchanged)

Chart/application **0.57.2** fixes the web app's collection header (a project, All issues, a saved view, a personal board). Its actions (search, **Display**, **Request edit access**, **New issue** and the menu) stay beside the title only while both fit, and otherwise move to a row of their own under it. Before, they stayed beside the title until the column was under 720 px, so beside an open issue panel or in a smaller window the title could shrink to nothing and a project's owner line stood one letter per line. The owner line and a view's visibility line now stay on one line and end in an ellipsis, and on phones a saved table view no longer shows its visibility line in the 48 px bar.

No migration (schema stays **42**), API, CLI, chart-template or operator-value changes from 0.57.1, so the 0.57.1 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. Open browser tabs keep the previous web app until reloaded. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.57.1 Octomerge team API keys otti_team_… (schema 42 unchanged)

Chart/application **0.57.1** lets the [Octomerge plugin](guides/plugins.mdx#configure-octomerge) take the team API keys Octomerge creates since it renamed its credentials, `otti_team_…`, as well as the older `r5d_team_…` keys, which work as long as Octomerge accepts them; 0.57.0 and earlier refuse to save an `otti_team_…` key. The **Team API key** field says which key to enter and where a team administrator creates it, and an invalid key or team URL name gets a message of its own ("Invalid Octomerge team API key. Enter a team API key (otti_team_…) from the team's Integrations page."). A new key saved with the same base URL and team keeps the feed's position, links and project mappings; revoke the old key in Octomerge once the new one works.

No migration (schema stays **42**), REST API, CLI, chart-template or operator-value changes from 0.57.0, so the 0.57.0 application runs against the same data: its feed keeps working with a saved `otti_team_…` key, but it refuses to save the plugin's settings again until an `r5d_team_…` key is entered. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.57.0 Octomerge MCP tools named otti_… (schema 42 unchanged)

Chart/application **0.57.0** names the [Octomerge plugin's MCP tools](guides/mcp.mdx#plugin-tools) after Octomerge's CLI, `otti`: `otti_links_get`, `otti_link_add` and `otti_link_remove` replace `r5d_links_get`, `r5d_link_add` and `r5d_link_remove`, with no aliases, so a call by an old name fails as an unknown tool. Their results name the Octomerge service and team `otti` (`{baseUrl, team}`) instead of `r5d`, and their descriptions, the plugin's sentence in the MCP server instructions and the plugin's description in **Workspace settings → Plugins** use the new names. The plugin keeps its ID `r5d`, its settings and stored data, the REST route `/api/issues/:id/r5d-links` with its `r5d` field and the data of its badges, and the CLI is unchanged.

No migration (schema stays **42**), REST API, CLI, chart-template or operator-value changes from 0.56.1, so the 0.56.1 application runs against the same data and offers the old names again. Update agent instructions, prompts and scripts that name the old tools, and reconnect MCP clients to refresh their tool lists. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.56.1 Tag filters, the phone select bar and list taps (schema 42 unchanged)

Chart/application **0.56.1** fixes three things in the web app. A click on a tag on a board card filters the board by it again (Ctrl/Cmd-click excludes it): the link that covers a card had taken these clicks since 0.55.0. On a phone, the bar above a board or list that says **Tap issues to select** stays for the whole select mode and counts the selection, so selecting the first card or clearing the last no longer moves the page, and **Done** leaves select mode but keeps the selection. And while selecting on a phone, a tap anywhere on a list card selects it, as on a board card; rank arrows, links, badges and menus keep their taps.

No migration (schema stays **42**), API, CLI, chart-template or operator-value changes from 0.56.0, so the 0.56.0 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. Open browser tabs keep the previous web app until reloaded. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.56.0 Threadline's own look, Inter and selecting on a phone (schema 42 unchanged)

Chart/application **0.56.0** carries every web-app change merged since 0.55.0. The interface returns from Atlassian blue and Linear grey to Threadline's own look: Thread Violet (`#7050D9`) with lavender-tinted neutrals on light and a purple-black dark theme, with the violet logo, favicons, PWA icons, `og-card.png`, `site.webmanifest` and `theme-color` metadata back. Issue states are tinted pills with an icon and a word, closed cards carry a **Closed** tag, lanes have a small dot, **List | Board** is a switch beside the title, tags are lavender chips and menus open from a vertical ⋮. A board card's select box, drag handle and menu sit in its top row and its rank in its footer; the issue page reads first, with the **Details** panel (now listing the people tagged in the issue) and comments as a list with **Edit comment** and **Delete comment** beneath each; sign-in has two halves again. Collections keep 16 px gutters, the navigation scrolls only up and down and the selection bar centres in the collection. On a phone, while selecting, a tap anywhere on a board card selects it instead of opening the issue.

The app ships Inter again (*Inter Variable*, one `.woff2` file per script, so a page loads the Latin file); JetBrains Mono no longer ships and code is set in the system monospace. `font-src 'self'` allows the files. Text fields, text areas and selects take a soft edge again.

No migration (schema stays **42**), API, CLI, chart-template or operator-value changes from 0.55.0, so the 0.55.0 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. Open browser tabs keep the previous web app until reloaded, and browsers may show a cached favicon for a while. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.55.0 issue annotations, git-mcp plugin and redesign (schema 42)

Chart/application **0.55.0** adds [issue annotations](guides/annotations.mdx): badges, links, buttons and metadata that tools and agents attach to issues through `GET`, `PUT` and `DELETE /api/issues/:id/annotations…` and the MCP tools `issue_annotations_get`, `issue_annotation_set` and `issue_annotation_remove`. The web app shows them on cards, rows and hover previews and under **Linked work**. It adds the [git-mcp plugin](guides/git-mcp.mdx) for self-hosted git-mcp servers (0.3.0 or newer), which links the merge and pull requests that `Closed by` directives name and closes issues on merges, like the GitHub plugin.

It also restyles the web app: a light theme in the manner of the Atlassian Design System and a dark theme in the manner of Linear. The brand colour is Atlassian blue (`#0C66E4`, `#579DFF` on dark) instead of Thread Violet, and the logo, favicons, PWA icons, `og-card.png`, `site.webmanifest` and the `theme-color` metadata change with it. Pages open with breadcrumbs, the issue page has a **Details** panel, board cards show the people tagged in an issue, and the crown before a project's owner is gone. The fonts are still the bundled, self-hosted Inter and JetBrains Mono.

Migration **42** adds the empty `issue_annotations` table, whose rows are deleted with their issue; it changes no existing data. No chart-template or operator-value changes from 0.54.0. Back up the full stopped-writer data/key set and prior image/chart, rehearse **41 → 42** on a private copy, pin the verified chart and image, never use `--atomic`, and compare existing rows/files after rollout. An older application starts against schema 42 and ignores annotations; for a full rollback, restore the backup taken before upgrading with its image. Open browser tabs keep the previous web app until reloaded, and browsers may show a cached favicon for a while. Chart **0.55.1** carries the corrected [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md): chart 0.55.0's described the release as the redesign alone, without a migration. Their templates and values are identical.

## 0.54.0 Threadline brand (schema 41 unchanged)

Chart/application **0.54.0** applies the Threadline brand to the web app: Thread Violet (`#7050D9`) on light and Lilac (`#A796FA`) on dark replace the indigo accent, focus, selection and chart colours; the sidebar shows the Threadline icon and sign-in the Threadline logo and thread motif. The app serves favicons (`favicon.ico`, `favicon.svg`), `apple-touch-icon.png`, PWA icons, `site.webmanifest` and an Open Graph card (`og-card.png`) from its root, linked from `index.html` with Open Graph and Twitter card metadata. Like the web app's other static files, they are served without sign-in. The brand kit's sources live in `brand/` in the repository and are not part of the image.

No migration, API, chart-template or operator-value changes from 0.53.0; schema remains **41** and stored data is unchanged, so the 0.53.0 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files after rollout. Open browser tabs keep the previous web app until reloaded. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.53.0 workspace search, projects table and directives (schema 41 unchanged)

Chart/application **0.53.0** adds a workspace-wide search: **Search** in the sidebar or Cmd/Ctrl+K finds issues that hold every word somewhere in their title, body or comments, with the issue lists' permissions, plus projects, saved views and pages, through the new `GET /api/issues/search?q=&limit=` (see [search the whole workspace](guides/issues.mdx#search-the-whole-workspace)). **All projects** gets a table layout with search, filters and sorting kept in the URL ([find projects](guides/projects.mdx#find-projects)). A tag-like placeholder in prose such as `On <label>` no longer hides the `Depends on` and `Closed by` directives after it; directives an open HTML element still hides are reported in MCP write receipts and `issue_get` (`ignored`) and below the editor. Authors can delete their own drafts in archived projects. The canvas issue picker loads issues each time it opens and can create and add an issue, **Insert link** works in Threadline for macOS (its web view never showed the browser prompt the button used), tables sort issues without a lane, project, tags or tagged users last, and boards restore their scroll position on Back.

No migration, chart-template or operator-value changes from 0.52.0; schema remains **41** and stored data is unchanged, so the 0.52.0 application runs against the same data. Saved bodies and comments are read with the new directive rule from startup: directives that were ignored before now count for dependencies, inherited deadlines and pull-request links, while GitHub's merge automation closes nothing for pull requests it has already processed. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.52.0 plugins for selected members (schema 41)

Chart/application **0.52.0** lets a workspace enable a plugin for selected members only. Each plugin of a workspace has **Who gets PLUGIN** in **Workspace settings → Plugins**: **Every member of this workspace**, as every existing configuration stays, or **Only selected members**. For everyone else the plugin is as if the workspace had it off: `GET /api/plugins` leaves it out (no buttons, menu items or CLI commands), issue reads leave out its links and badges, MCP leaves out its tools and its routes refuse them; its background work (the Octomerge feed, GitHub's merge automation) still serves the whole workspace. `PUT /api/workspaces/:slug/plugins/:id` takes an optional `members:{scope,userIds}`, and omitting it keeps the saved choice. See [enable a plugin for selected members](guides/plugins.mdx#enable-a-plugin-for-selected-members).

Migration **41** adds `workspace_plugin_settings.memberScope` (`all` for every existing configuration) and `workspace_plugin_members`, whose rows are deleted with the plugin's settings or the person's workspace membership. No setting, credential, state, link or membership changes, and it is repeat-open safe. No chart-template or operator-value changes. Back up the full stopped-writer data/key set and prior image/chart, rehearse **40 → 41** on a private copy, pin the verified chart and image, and compare existing rows/files after rollout. An older application starts against schema 41 but ignores selections (every enabled plugin shows to every member) and cannot save plugin settings, so recovery restores the matching backup with its image. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.51.0 project owners and editors (schema 40)

Chart/application **0.51.0** adds project owners and editors. Every project names its owner on the project page, its card and **About this project**; whoever creates a project owns it. The owner and editors have Full access to the project and manage its board (lanes, lane triggers and default filters); the owner, and the workspace's owners and administrators, decide requests for edit access, add and remove editors and transfer ownership. Members who can see a project can **Request edit access**, which notifies the owner (or the workspace's managers when it has no owner) with **Approve** and **Decline** in the notification. New routes live under `/api/projects/:slug/access-requests`, `/editors/:userId` and `/owner`; deciding requests and changing roles need a browser session. Notifications about project access are returned only with `include=projects` (the web app and [Threadline CLI 0.7.0](guides/cli.mdx)), so Threadline for macOS and older CLIs keep working unchanged. See [project owners and editors](guides/workspaces.mdx#project-owners-and-editors).

Migration **40** adds `projects.ownerId` (the creator, where the creator is still a workspace member with Full permissions on the project; otherwise null), `project_editors`, `project_access_requests` and four triggers, and rebuilds `notifications` with `kind`, a nullable `issueId`, `projectId` and `requestId`, keeping every row, ID, sequence and the ID counter. No membership, grant, board, issue or view changes, and it is repeat-open safe. No chart-template or operator-value changes. Back up the full stopped-writer data/key set and prior image/chart, rehearse **39 → 40** on a private copy, pin the verified chart and image, and compare existing rows/files after rollout. An older application doesn't know owners and editors (editors would lose access), so recovery restores the matching backup with its image. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.50.0 plugin settings for API keys (schema 39 unchanged)

Chart/application **0.50.0** lets personal API keys with read scope call `GET /api/plugins`, which returns the selected workspace's enabled plugins with their public, non-secret settings (project mappings filtered by project access) and the canonical origin, exactly what members' browsers read. [Threadline CLI 0.6.0](guides/cli.mdx#plugin-commands) uses it for its plugin commands: `threadline plugin list`, `plugin github project` and `plugin r5d project` to find the Threadline project of a git repository, and `plugin r5d link` to link an agent's r5d session to an issue. Plugin administration stays browser-only. It also includes the board card ⋮ menus' plugin actions (**Link r5d work…**, **Implement with r5d**) released after 0.49.0.

No migration, chart-template or operator-value changes from 0.49.0; schema remains **39** and stored data is unchanged, so the 0.49.0 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.49.0 comment counts (schema 39 unchanged)

Chart/application **0.49.0** reports each issue's comment count as `commentCount` wherever the REST API returns an issue (`GET /api/issues`, project issue lists, issue details and write responses), counted through the existing `comments(issueId)` index; MCP `issue_get` includes it with the issue's other fields. [Threadline CLI 0.5.0](guides/cli.mdx), which has a command for every web action on issues and boards and shows status at a glance, shows it in its issue rows.

No migration, chart-template or operator-value changes from 0.48.0; schema remains **39** and stored data is unchanged, so the 0.48.0 application runs against the same data. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.48.0 issue ranking (schema 39)

Chart/application **0.48.0** adds issue ranking. Every issue has a rank, its upvotes minus its downvotes, starting at 0 and able to go negative. Anyone who can edit an issue votes on it with arrows in issue details, the side panel, the **Rank** table column and board cards, as often as they like; votes are anonymous and are not edits, so they change neither an issue's last update nor its history. Tables sort by **Rank**, and **Sort by rank** in a board lane's menu orders the lane from the highest rank down. `POST /api/issues/:id/vote` (`{delta}`) and `POST /api/projects/:slug/board/lanes/:lane/sort` (`{by: "rank"}`) are new, issue reads return `rank`, and MCP gains `issue_vote` (48 tools).

Migration **39** adds `issues.rank INTEGER NOT NULL DEFAULT 0` (0 for every existing issue); no other table, row, index or trigger changes, votes do not advance the content revision, and it is repeat-open safe. No chart-template or operator-value changes. Back up the full stopped-writer data/key set and prior image/chart, rehearse **38 → 39** on a private copy, pin the verified chart and image, and compare existing rows/files after rollout. The 0.47.0 application runs against schema 39 and leaves ranks unchanged. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.47.0 faster issue pages (schema 38)

Chart/application **0.47.0** makes issue pages, boards and agent reads fast again in larger workspaces. Dependencies, "Referenced in" backlinks, inherited deadlines, MCP directive reports and GitHub pull-request linking all read every issue body and comment of a workspace; each body is now parsed once and shared until it changes. Before, their separate caches stopped helping once a workspace passed about two million characters of issues and comments, so each request parsed the whole workspace again (seconds of work on the single server thread, during which every other request waited). Inherited deadlines are cached until issue or comment content changes rather than until any database write, and plugins no longer rewrite unchanged state or links. Pages refresh the plugin links of every issue they show with one `GET /api/issues/external-links?ids=…` request every 10 seconds instead of one per card or row, and pause while hidden.

Migration **38** adds the one-row `content_revision` table and seven triggers on `issues`, `comments` and `workspaces` that advance it; it changes no existing table, row, index or trigger and is repeat-open safe. No chart-template or operator-value changes. Back up the full stopped-writer data/key set and prior image/chart, rehearse **37 → 38** on a private copy, pin the verified chart and image, and compare existing rows/files after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.46.0 text before mentions (schema 37 unchanged)

Chart/application **0.46.0** implements !546: **Mention** on selected issues has an optional **Text before the mentions**, such as `Implemented by:`, and a preview of the single line every selected issue then gets, for example `Implemented by: @Alex, @Sam`, with the mentions comma-separated in the order the teammates were chosen and including teammates an issue already mentions. An issue that already has exactly that line is unchanged; without text, only missing mentions are added as before. The text is one line of Markdown (at most 200 characters) that must not start a heading, list, quote, table, code block or HTML. `POST /api/projects/:slug/issues/tag`, `POST /api/issues/tagged-users` and MCP `issue_tag_users` accept the optional `prefix`.

No migration, chart-template or operator-value changes from 0.45.0; schema remains **37** and the added line is ordinary Markdown that older images read unchanged. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files after rollout. Reconnect MCP clients afterwards. See [mentioning teammates in selected issues](guides/issues.mdx#find-an-issue) and the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.45.0 notifications, issue deletion and dependency buttons (schema 37)

Chart/application **0.45.0** ships PRs #115 and #117–#119. People mentioned in an issue are notified about its mentions, comments and changes: **Notifications** in the navigation shows the unread count with a popover inbox and a `/notifications` page, updated live through a long-poll of up to 25 seconds, and the macOS companion 0.45.0 shows them as native notifications. Workspace owners and administrators can permanently delete published issues (members their own drafts) from the issue's **⋮ Issue actions** menu, **Delete selected issues**, the API, MCP `issue_delete` or the CLI. Issues gain **Add dependencies…** and **Make dependency of…**, and pull-request badges show each PR's number, collapsing more than three into one menu badge.

Migration **37** adds the notification tables and changes no existing data. No chart-template or operator-value changes, but reverse proxies must allow requests of at least 30 seconds. Back up the full stopped-writer data/key set and prior image/chart, rehearse 36→37 on a private copy, pin the verified chart and image, and compare rows/files after rollout. Recover only by restoring the matching backup with its old image/chart. Reconnect MCP clients afterwards. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md), [notifications](guides/notifications.mdx) and [deleting issues](guides/issues.mdx#delete-an-issue).

## 0.44.0 workspace-owned plugins (schema 36)

Chart/application **0.44.0** makes plugins workspace-owned. Each workspace's administrators enable and configure its r5d and GitHub plugins under **Workspace settings → Plugins**; the owner sees them read-only, and instance Administration no longer has plugin settings. A workspace's plugin acts only on its own projects and issues. `/api/workspaces/:slug/plugins` routes replace `/api/admin/plugins`. Workspace administrators choose the r5d service URL, so the server makes outbound HTTPS requests to services they name; restrict egress or disable user workspace creation where that matters.

Migration **36** replaces the instance-wide plugin settings/state tables with per-workspace ones and drops the old tables. The existing configuration, with its enabled setting and encrypted credentials, goes to the workspaces it applied to: GitHub to each workspace whose projects it maps (Default when none), r5d to Default and each workspace whose projects it maps or whose issues have manual r5d links, each with only its own mappings. No chart-template or operator-value changes. Back up the full stopped-writer data/key set and prior image/chart, rehearse 35→36 on a private copy, pin the verified chart and image, and compare rows/files and each workspace's plugin settings after rollout. Older images cannot start against schema 36: recover only by restoring the matching backup with its old image/chart. Reconnect MCP clients afterwards. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md) and [plugins](guides/plugins.mdx#upgrade-to-workspace-plugins).

## 0.43.0 filters, canvas dependency arrows and hover previews (schema 35 unchanged)

Chart/application **0.43.0** ships PRs #107–#114. Option filters edit several values in one chip (**is one of**, **is none of**), and clicking a tag in issue tables or on board cards filters by it (Cmd/Ctrl-click excludes it); filter editors open above the Unassigned issues dialog. Canvases draw and remove dependency arrows by editing the dependent issue's Markdown directives immediately, through `POST /api/issues/dependencies` (which now joins an existing directive) and the new `POST /api/issues/dependencies/remove`. Issue links open read-only hover previews, relationship lists show each related issue's project, views and Views tiles gain a ⋮ actions menu for settings and deletion, and `@`/`#`/`!` suggestion menus float at the typed token.

No migration, chart-template or operator-value changes from 0.42.1; schema remains **35**. Saved filters may now store the operator `isNoneOf`, written only when several values are checked under **is not**; a 0.42.x image ignores such conditions when reading (showing more issues until the filter is edited) and rejects them on API writes. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files, access and placements after rollout. Reconnect MCP clients afterwards. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.42.1 synced board-view lane order (schema 35 unchanged)

Chart/application **0.42.1** fixes reordering cards within board-view lanes that one-way project sync feeds. The order of cards within a board-view lane now belongs to the board view: reordering synced or manual cards persists, never runs lane actions and never changes a project board, and pulls copy only membership and lanes, so project-board reorders no longer reorder board views or advance their revisions. Cards that a pull adds or moves into another lane are appended there unless already placed in that lane on the board.

No migration, chart-template, operator-value or stored-data-format changes from 0.42.0; schema remains **35**, and existing synced cards keep their displayed order until rearranged. An 0.42.0 image re-sorts synced cards into project-board order on its next pull without losing membership. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files, access and placements after rollout. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.42.0 mirrored board-view lanes and view tools (schema 35 unchanged)

Chart/application **0.42.0** makes board-view lanes that one-way project sync maps 1:1 to project lanes mirror them: adding or moving a card there also moves the issue on its own project board, best effort and with the mover's permissions, and such lanes no longer accept project-move lane actions (earlier ones are superseded when read or saved). Saved-board create/update responses add `projectMoves`. MCP adds reading of table and board views and management of views, board-view cards, lanes, lane triggers and sync (46 tools in total, 17 read). The independently versioned CLI `@ricsam/threadline` **0.2.0** adds the matching `view`, `table`, `canvas` and `board` commands and workspace selection; it targets servers running 0.42.0 or newer.

No migration, chart-template, operator-value or stored-data-format changes from 0.41.0; schema remains **35**. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files, access and placements after rollout. Reconnect MCP clients to refresh tool discovery. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.41.0 MCP view and canvas tools (schema 35 unchanged)

Chart/application **0.41.0** adds MCP tools for saved views and canvases. Read keys can list the boards, canvases and tables a user can open (`view_list`) and read a canvas (`canvas_get`); read-and-write keys can add issues to and remove cards from canvases the user may edit (`canvas_add_issues`, `canvas_remove_issues`), with the same meaning as the browser canvas, which now shares the same membership logic. Existing view and issue permissions apply.

No migration, chart-template, operator-value or stored-data-format changes from 0.40.0; schema remains **35**. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files, access and placements after rollout. Reconnect MCP clients to refresh tool discovery. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.40.0 selected-issue copying and multi-project sync (schema 35 unchanged)

Chart/application **0.40.0** adds compact Markdown copying for selected issues across tables, boards and the dependency canvas, with feedback and normal text/editor Copy behavior preserved. Saved private/shared boards support multiple project sources with independent lane mappings while retaining legacy configuration, manual membership and access checks.

No migration, chart-template or operator-value changes from 0.39.0; schema remains **35**. Back up the full stopped-writer data/key set and prior image/chart, pin the verified chart and image, and compare existing rows/files, access and placements after rollout. Older images cannot interpret newly saved multi-source arrays: preserve newer writes and use compatible configuration/data with its matching image for recovery instead of blindly downgrading. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.39.0 related-issue board groups (schema 35 unchanged)

Chart/application **0.39.0** automatically frames visible same-lane related issues on project, private and workspace-shared boards. Move a displayed group through its heading or Group actions; individual cards retain independent dragging and ordering. Dependency reads are permission-filtered, and existing lane actions and access rules still apply. Saved placement/order is unchanged until an explicit move.

No database migration, chart templates or operator values change from 0.38.0. Back up the full stopped-writer data/key set and matching prior image/chart, pin the verified published release image and chart independently, and verify existing rows, files, access and placements after upgrade. Older upgrades must still follow the applicable migration/recovery guidance below.

## 0.38.0 unified views release (schema 35)

Chart/application **0.38.0** unifies saved boards and dependency canvases as named private or workspace-shared **Views**, adds dynamic Table views, lane-comment autocomplete, editable project-sync trigger defaults and manual r5d work links with compact branch activity. Project boards, chart templates and operator values are unchanged.

From schema 33, migration **34** moves saved boards, cards, sync provenance and canvases into canonical `views`, `view_board_cards` and `view_board_synced_cards` tables; the old SQL names become read-only compatibility views. Board IDs/configuration/revisions and canvas roots, hidden cards, positions and revisions are preserved. Existing canvases gain new view IDs and timestamps while remaining owner-private. Existing memberships/invitations retain historical all/write shared-view access; new grants default to selected/read with no selected views. View access still requires workspace membership and never grants access to otherwise restricted issues. Migration **35** widens the view-kind constraint to allow Tables, preserving rows, grants, placements, aliases and triggers.

Stop writers and back up the full data directory, matching settings key, Helm state and old image/chart. Rehearse **33 → 35** on a private copy, compare every legacy board/canvas via compatibility views and all unaffected rows/uploads, and verify integrity/foreign keys and repeat-open idempotence. Do not use `--atomic` or image-only rollback: older applications cannot write the retired tables or enforce view grants. Recovery requires matching pre-upgrade data/key and old image/chart, preserving newer writes separately. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## 0.37.0 MCP workflows and staged canvas release (schema 33)

Chart/application **0.37.0** adds migration **33**, `projects.revision INTEGER NOT NULL DEFAULT 1`. Every existing project starts at revision 1; real metadata/archive changes increment it and supplied stale `expectedRevision` values fail atomically. From chart 0.36.0/schema 31, migration **32** (inherited deadlines, below) runs first. Existing issues, comments, history, permissions, canvases and placements are otherwise preserved.

The release expands MCP to 30 tools (project create/update/archive/restore, issue project transfer, deadline read/set, paginated history, full project-board reads and explicit `issue_publish`), adds `POST /api/issues/:id/publish` and keeps legacy `issue_reopen` draft publishing for compatibility while deprecating it. It also includes bulk dependency actions and the private canvas's measured card placement, optional **Auto-organize** and explicit **Save canvas** / **Discard changes**, with a non-persisting `POST /api/me/canvas/preview`. No chart templates or operator values change. Refresh MCP discovery after upgrading.

Stop writers and back up the full data directory, matching settings Secret, Helm values/manifest and previous image/chart before upgrading. Rehearse **32 → 33** (or **31 → 33**) on a private copy and verify every project has revision 1 and every other existing row and upload is preserved. Pin the verified release image explicitly. Do not use `--atomic` or image-only rollback: older binaries do not maintain project revisions. Recovery requires the matching pre-upgrade data/key and image/chart, with newer writes preserved separately. See the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## Inherited deadlines update (schema 32)

The deadline-enabled image adds migration **32**, a nullable `issues.deadlineAt` column. Existing issues start without explicit deadlines; their content, timestamps, relationships, history, permissions and board placements are preserved. No chart templates or operator values change; chart **0.36.0** remains compatible when paired with the explicitly pinned new SHA image. Its app-version label is not a database-schema indicator.

Stop writers and back up the full data directory, matching settings Secret, Helm values/manifest and previous image before upgrading. Rehearse **31 → 32** on a private copy and verify every existing row and upload is preserved with `deadlineAt` null. Keep writers stopped until the new pinned image starts. Do not use `--atomic` or image-only rollback: the previous image does not enforce deadlines. Recovery requires the matching pre-upgrade data/key and image, with newer writes preserved separately.

## 0.35.0 board automation and usability release (schema 30)

The lane-trigger and project-pull-sync update adds migration **30**: an empty `project_boards.laneTriggers` default and separate `personal_board_synced_cards` / `workspace_board_synced_cards` provenance tables. Existing lanes, manual placements, issues, permissions, history and saved-board revisions are preserved. Automation and sync remain disabled until explicitly configured. Personal/workspace settings store their optional action/mapping configuration in their existing JSON configuration.

Chart/application **0.35.0** also includes searchable project/visibility/lane selectors, remembered project List/Board views, closable desktop navigation, richer canvas cards, the issue-badge close-reason picker and validated dependency highlighting. One-way sync is opt-in, from one project to a personal/workspace board, and reconciles on load/refresh/save rather than in the background; manual provenance remains separate. Lane actions execute with the actor's access and do not recursively trigger other actions.

No deployment values or chart templates change. Before upgrading, stop writers and back up the complete data directory (including WAL/SHM and uploads), matching settings-key Secret, Helm values, and old image. Rehearse schema **29 → 30**, or **28 → 29 → 30** from the original 0.34.0 image, on a copy and verify SQLite integrity/foreign keys plus unchanged existing placements. Pin the reviewed image explicitly; the chart's app-version label does not select an image or describe an older pinned image's schema. Do not use automatic image-only rollback (`--atomic`) across the upgrade: restore matching pre-upgrade data/key and image/chart, preserving newer writes separately. Publishing this chart does not upgrade running deployments.

## Post-0.34.0 canvas update (schema 29)

The image containing PR #77 adds migration **29**: `dependency_canvases.hiddenIds` defaults to an empty list, preserving existing roots, positions, revisions and issue data. Removing a canvas card hides it only on the current user's canvas; dependencies and descendants are not deleted. This image also includes PRs #70 and #73–#78: table reopening, bold parent templates, directive highlighting/prose recognition, lane-header creation and relationship bulk actions.

The existing **0.34.0 chart** and operator values remain compatible, but its app-version label is not a database-schema indicator. Select the verified new SHA image explicitly. Stop writers and back up the full data directory (including SQLite WAL/SHM and uploads), matching settings-key Secret, Helm values and old image before upgrade. Rehearse the migration on a copy. Do not use `--atomic` or roll back only the image across this migration; recovery requires the matching pre-upgrade data/key and image/chart, preserving newer writes separately.

## Historical 0.34.0 explicit saved boards and dependency alias (schema 28 unchanged)

Personal/workspace boards now contain only explicitly added issues: new boards and **Save as board** start empty, filters/search narrow existing cards, and **Add issues** / **Remove from board** manage membership independently of other boards. Existing saved placements remain; formerly implicit filter matches require manual addition. `Child-Issues` is a case-insensitive alias for dependency directives in saved bodies/comments, not a separate hierarchy. No database migration, template or operator-value changes are added. Back up full data and the matching key, preserve current settings/storage/routes, and select the verified 0.34.0 release image explicitly. See the [packaged upgrade guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md).

## Historical 0.33.0 Markdown dependencies and private canvas (schema 28)

Migration **28** converts existing parent/child relationships into `Depends on !number` directives in parent bodies, preserving existing content, IDs, timestamps and history, then drops the old relationship table and creates empty private canvas storage. Dependencies now derive from saved bodies/comments. Old sub-issue APIs and `parentId` creation input are removed; board progress uses `/board/dependency-progress`. No operator values change. Read the [packaged migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md), back up the full data directory (including WAL/SHM) and matching settings key, and pin the verified new image. Rollback requires restoring that backup with its old image/chart, not image-only rollback.

## Historical 0.32.0 workspace-only permissions (schema 27)

Chart/application 0.32.0 adds migration **27**, preserving existing effective project access through workspace permission overrides, including explicit None denials. It removes the old project visibility, owner, sharing and legacy-membership schema. Existing memberships and defaults are preserved; ordinary new accounts are no longer automatically enrolled in the initial workspace. Only new instance administrators receive that enrollment. Back up the complete data directory and matching settings key; rollback requires the matching pre-upgrade backup, not just an older image. See [upgrade to workspace-only permissions](guides/workspaces.mdx#upgrade-to-workspace-only-permissions). This release also includes full-page settings, compact layout, lane-management fixes, simplified Draft copy and unsaved-change protection. No deployment-value changes are required; select the release image explicitly.

## Historical 0.31.0 workspace boards and lane naming

Chart/application 0.31.0 targets schema **26**. From 0.30.0/schema 24, migration **25** adds workspace-owned saved boards and **26** converts lane display names/overrides to lowercase kebab-case across project, personal, and workspace boards. Internal lane IDs, card placement/order, saved filter values, issue content, timestamps, and historical audit events are preserved. Workspace boards start empty; existing personal and project boards are retained. Any workspace member can manage workspace-board settings without gaining issue editing rights. No new deployment values are required.

This release removes automated tests and test-only tooling at the owner's request. CI retains type/build/package and chart validation; verify functionality manually in the UI before and after deployment.

### Historical workspace first-run settings

Chart/application 0.28.0 introduces migration 22. An installation at migration 19 upgrades through sub-issues (20), close reasons (21), and workspaces (22). Existing content is preserved in one initial workspace, with its internal ID remaining `default`. Choose its display name and URL slug **before the first upgraded startup**:

```yaml
migration:
  workspaceName: "Acme"
  workspaceSlug: acme
```

Defaults are `Default`/`default`. These values become `MIGRATION_WORKSPACE_NAME`/`MIGRATION_WORKSPACE_SLUG` and apply only when migration 22 first runs; later restarts/settings changes do not rename or move existing data. Do not rerun migrations to change a slug.

Follow the [packaged chart migration guide](https://github.com/ricsam/threadline/blob/main/charts/issue-tracker/README.md) and [backup/upgrade procedure](deployment/operations.mdx): stop writes, take a consistent full `DATA_DIR` and matching settings-Secret backup, preserve the exact PVC/PV, UID/GID, Secret, ingress and BASE_URL, then select a verified published image digest after CI. **No `--atomic`, automatic Helm rollback, or older-image-only rollback across migrations.** Recovery requires restoring the matching pre-upgrade data/key backup before starting its older image.

UI URLs intentionally move to `/w/SLUG/...`; `/new` offers a workspace selector. Internal issue IDs stay stable while display numbers are scoped to a workspace. Send `X-Workspace-Slug` on data calls and resolve display numbers with `/api/issues/by-number/NUMBER`. Migration 22 originally retained legacy project restrictions and compatibility onboarding. Those behaviors are superseded by [migration 27's workspace-only permissions](guides/workspaces.mdx#upgrade-to-workspace-only-permissions).

## Add the public Helm repository

Charts are published on Cloudflare R2. Existing GitHub Pages users should replace the saved URL with `helm repo add issue-tracker https://threadline-charts.r5d.app --force-update`; historical archives retain their original bytes and checksums.

```sh
helm repo add issue-tracker https://threadline-charts.r5d.app
helm repo update
helm search repo issue-tracker --versions
```

The commands below use a source checkout's `charts/issue-tracker`. Without a checkout, use `issue-tracker/issue-tracker --version 0.39.0` instead. Chart versions and application image tags are separate; select both explicitly for reproducible installs.

## 1. Build or select an image

Production assets must be built before the server image is assembled. The repository Dockerfile does this automatically:

```sh
docker build -t issue-tracker:local .
```

The publication workflow targets `ghcr.io/ricsam/threadline` on `main` and version tags, after all verification passes. Do not assume an example tag exists: choose a tag you have built and pushed or verified in the package registry. For production, pin the verified published digest after CI, using `image.tag: sha-<commit>@sha256:<digest>` rather than mutable `main`. Do not assume the chart's `appVersion` selects the application image.

## 2. Create the namespace and encryption-key Secret

Generate the key once. It must be base64 text that decodes to exactly 32 random bytes:

```sh
kubectl create namespace issue-tracker
kubectl -n issue-tracker create secret generic issue-tracker-settings \
  --from-literal=SETTINGS_ENCRYPTION_KEY="$(openssl rand -base64 32)"
```

The chart never creates this Secret and never embeds a default production key. Preserve the key in a secure backup: changing or losing it makes stored OIDC client secrets unreadable.

If a secret manager creates the Secret, use the same name and ensure it has a `SETTINGS_ENCRYPTION_KEY` key. Use `existingSecretKey` if your key name differs.

## 3. Install privately and claim the first administrator

Ingress is disabled by default. Use the final HTTPS origin from the first install, but keep ingress off while claiming the administrator through a local port-forward:

```sh
export IMAGE_TAG='<published-or-private-tag>'
export BASE_URL='https://issues.example.com'
helm upgrade --install issue-tracker charts/issue-tracker \
  --namespace issue-tracker \
  --set-string image.tag="$IMAGE_TAG" \
  --set-string baseUrl="$BASE_URL" \
  --set-string existingSecret=issue-tracker-settings
```

If the registry is private, create an image-pull Secret and set `imagePullSecrets`; do not put registry credentials in values files.

Wait for readiness, then open a private tunnel in one terminal:

```sh
kubectl -n issue-tracker rollout status deployment/issue-tracker
kubectl -n issue-tracker port-forward service/issue-tracker 3000:3000
```

In another terminal, claim the first administrator over that loopback-only tunnel. Supplying the configured HTTPS origin is required by the server's same-origin protection. The commands below prompt for the password rather than placing it in shell history or the process list:

```bash
export BASE_URL='https://issues.example.com'
read -r -p 'Admin name: ' ADMIN_NAME
read -r -p 'Admin email: ' ADMIN_EMAIL
read -r -s -p 'Admin password (12+ characters): ' ADMIN_PASSWORD; printf '\n'
export ADMIN_NAME ADMIN_EMAIL ADMIN_PASSWORD
python3 - <<'PY' | curl --fail-with-body \
  --request POST \
  --header "Origin: $BASE_URL" \
  --header 'Content-Type: application/json' \
  --data-binary @- \
  http://127.0.0.1:3000/api/auth/setup
import json, os
print(json.dumps({
    "name": os.environ["ADMIN_NAME"],
    "email": os.environ["ADMIN_EMAIL"],
    "password": os.environ["ADMIN_PASSWORD"],
}))
PY
unset ADMIN_NAME ADMIN_EMAIL ADMIN_PASSWORD
```

A successful response contains the new administrator. Stop the port-forward after setup. Never enable public ingress while `setupRequired` is true. If setup reports that it is already complete, do not attempt to replace the existing administrator through the database.

The first administrator is the recovery path for OIDC administration. Store its credentials securely.

## 4. Configure the final origin and ingress

Create an operator-owned values file such as `production-values.yaml` (do not commit credentials):

```yaml
image:
  tag: "<published-or-private-tag>"

baseUrl: https://issues.example.com
existingSecret: issue-tracker-settings

persistence:
  # Empty selects the cluster's default StorageClass.
  storageClass: ""
  size: 5Gi
  # Or use an operator-created RWO claim instead:
  # existingClaim: issue-tracker-data

ingress:
  enabled: true
  className: nginx
  hosts:
    - host: issues.example.com
      paths:
        - path: /
          pathType: Prefix
  tls:
    - secretName: issues-example-tls
      hosts:
        - issues.example.com
```

The ingress class and TLS Secret above are examples, not chart defaults. Adapt them to your cluster, ensure DNS and TLS are ready, and apply the final configuration:

```sh
helm upgrade issue-tracker charts/issue-tracker \
  --namespace issue-tracker \
  -f production-values.yaml
```

`BASE_URL` must exactly match the browser-visible HTTPS origin. Production startup rejects an HTTP URL. The application uses it for unsafe-request origin checks and the OIDC callback URL.

## 5. Configure OIDC, if needed

Sign in as the local administrator and configure OIDC in the admin screen only after the final HTTPS origin is active. Register the callback URL shown by the application with the identity provider.

OIDC identity is the immutable pair of provider issuer and subject. The application does **not** automatically link an OIDC login to an existing local or OIDC account merely because email addresses match. Keep self-service OIDC signup disabled unless the provider and its membership policy are trusted. Changing providers does not migrate existing identities.

The provider must support authorization code flow with PKCE (`S256`) and return `sub`, `email`, and `email_verified: true` in its ID token or UserInfo response. HTTPS is required. Enabling signup admits anyone allowed by that provider, so configure its access policy first. The local bootstrap admin email must differ from a newly provisioned SSO user's email; collisions fail closed rather than linking accounts.

## Offline administrator recovery

If the local password is lost, stop the server and back up its data first. Run the recovery script on the same mounted data directory as the existing administrator. It changes only that admin's password and invalidates their sessions; it never reopens setup or replaces identities.

```sh
read -r -s -p 'New admin password (12+ characters): ' ADMIN_PASSWORD; printf '\n'
printf '%s' "$ADMIN_PASSWORD" | DATA_DIR=/path/to/data bun server/recover-admin.ts admin@example.com
unset ADMIN_PASSWORD
```

In Kubernetes, mount the retained claim in a temporary operator-controlled recovery pod using the same image, UID and filesystem group, after stopping the Deployment and confirming its pod has terminated. Do not mount SQLite into two running app instances. Restore one replica after recovery. Never delete the PVC to recover login access.

## Persistence and upgrades

### Upgrading to 0.27.0

Version 0.27.0 adds GitHub-style closure reasons: completed, not planned, and duplicate with a permission-safe issue picker. The split close button sits beside Post comment and becomes **Close with comment** when text is present; both writes commit atomically without saving or discarding unsaved issue-body edits. Reopening clears closure metadata. Reasons appear in issue metadata and history. Board cards now show closed/total direct-child progress, including accessible off-board and cross-project children; a Done lane alone does not count as closed.

Migration v21 adds nullable close-reason and duplicate-target columns, backfilling existing closed issues as completed without changing content, board placement, timestamps or historical entries. Back up the complete `/data` directory and preserve the settings-encryption-key Secret before upgrading. Avoid automatic Helm rollback (`--atomic`) or running an older image against migrated data; recovery requires the pre-upgrade backup and matching image/chart, preserving newer writes separately. Earlier migrations still apply to upgrades from older releases.

No deployment-value changes are required. Preserve PVC bindings, Secrets, OIDC settings and ingress hosts. Select a matching verified application image tag for 0.27.0 (see `helm show readme issue-tracker/issue-tracker --version 0.27.0`): upgrading the chart alone does not replace an explicit `image.tag`. Publishing this chart does not upgrade running deployments.

### Upgrading to 0.26.0

Version 0.26.0 adds nested sub-issues directly below the issue body, before discussion, in full-page and sidebar details. Create and link a child atomically, attach an existing published issue, remove either end of the relationship, navigate to the parent, and view completion progress for visible direct children. Each child has one parent; self-links and cycles are rejected. Relationships never grant access or cascade closing, board placement, or project moves. Personal drafts must be published before linking.

Migration v20 additively creates the relationship table without changing existing issues, comments, boards or timestamps. Back up the complete `/data` directory and preserve the settings-encryption-key Secret before upgrading. Avoid automatic Helm rollback (`--atomic`) across migrations; recovery requires the pre-upgrade backup and matching image/chart, preserving newer writes separately. Earlier draft/privacy migration warnings still apply when upgrading from older versions.

No deployment-value changes are required. Preserve PVC bindings, Secrets, OIDC settings and ingress hosts. Select a matching verified application image tag for 0.26.0 (see `helm show readme issue-tracker/issue-tracker --version 0.26.0`): upgrading the chart alone does not replace an explicit `image.tag`. Publishing this chart does not upgrade running deployments.

### Upgrading to 0.25.0

Version 0.25.0 adds compiled first-party plugins, the r5d launch/feed integration, and the stateless bearer-authenticated `/mcp` endpoint. Administrators configure plugins in Administration; all plugins begin disabled. MCP uses existing personal API keys. See [plugins](guides/plugins.mdx) and [MCP](guides/mcp.mdx).

Migration v19 additively creates encrypted plugin-settings, external-link and key-value-state tables without changing existing issues, boards, credentials or timestamps. Upgrading from 0.22.0 runs migrations v17 (creator-only drafts), v18 (API credentials) and v19 together. Back up the complete `/data` directory and the settings-encryption-key Secret first. **Never run an older image against migrated data or use `--atomic`/`helm rollback` alone:** older applications do not enforce draft privacy. Recovery requires restoring the pre-upgrade data and matching image/chart, preserving newer writes separately.

No deployment-value changes are required. Preserve PVC bindings, Secrets, OIDC settings and ingress hosts. Route `/mcp` unchanged and preserve Authorization; do not put browser-only proxy login in front of agent clients. Choose a published application image tag matching 0.25.0 (see `helm show readme issue-tracker/issue-tracker --version 0.25.0`), preferably pinned by digest. Publishing the chart does not upgrade running deployments.

### Upgrading to 0.24.0

Version 0.24.0 adds scoped, expiring, revocable API keys for the CLI and third-party integrations, the **API access** settings page, and explicit browser approval for `threadline auth login`. The npm CLI is versioned independently; `@ricsam/threadline` 0.1.1 also supports saving a global endpoint with `auth config --host`. Updating the npm package alone does not add these server endpoints to an older deployment.

Migration v18 additively creates API-key and device-authorization tables without changing existing issues, sessions, or project permissions. Back up the complete `/data` directory and preserve the settings-encryption-key Secret before upgrading. Avoid automatic Helm rollback (`--atomic`) across migrations; recover with a pre-upgrade backup and matching image/chart, preserving newer writes separately. Earlier draft/privacy migration warnings below still apply.

No new deployment values are required. Keep `baseUrl` equal to the browser-visible HTTPS origin and route `/api/auth/device/code` and `/api/auth/device/token` unchanged through any proxy. These JSON endpoints intentionally allow requests without a browser Origin; do not disable CSRF or TLS checks. Browser-only proxy authentication can block CLI login and needs operator configuration.

**Upgrade the application image as well as the chart.** `image.tag` is explicit, and neither a new chart version nor `appVersion` overrides an existing image choice. Select a verified application image tag for 0.24.0 (see `helm show readme issue-tracker/issue-tracker --version 0.24.0`), retaining your current ingress, storage, Secret and other deployment values. Publishing the chart does not upgrade running deployments.

### Upgrading to 0.23.0

Version 0.23.0 adds personal draft issues. Choose **Personal draft** during creation, find saved drafts with **State is Draft** in project or All issues tables, and use **Publish issue** when ready. Drafts are creator-only, including against other administrators, and remain off shared boards until published. Publication shares the saved content, comments, history, and attachments with the issue's normal audience and cannot be reversed by returning to draft. Existing project access and archive rules still apply.

Migration v17 adds an internal draft flag defaulting to published, preserving existing issues, lifecycle, history, and timestamps. No deployment-value changes are required. Back up all of `/data` and preserve the encryption-key Secret before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration or run an older image against draft data:** older versions do not enforce draft privacy. Recovery requires a pre-upgrade backup with its matching image/chart, preserving newer writes separately. Select the published SHA image matching this chart's release commit after CI succeeds. Publishing the chart does not upgrade running deployments.

### Upgrading to 0.22.0

Version 0.22.0 adds the standalone `/new` issue composer and the native macOS menu-bar companion. Local sign-in retains the composer route; OIDC accepts only the exact `/new` return destination. The macOS app includes persistent WebKit login, server URL settings, Open at Login, a configurable global shortcut, and the web app's Threadline icon. Universal macOS builds are available in GitHub Releases; the initial build is ad-hoc signed, not notarized.

No database migration or deployment-value change is added. Preserve `/data`, the encryption-key Secret and existing values, and deploy the published SHA image matching this release. The companion requires this server version or newer. Upgrades from before 0.21.0 still run migration v16 (and earlier migrations as applicable); the backup and rollback restrictions below apply.

### Upgrading to 0.21.2

Version 0.21.2 moves personal hidden-lane restoration into **Manage lanes → Hidden lanes**. Show individual lanes or all lanes immediately without saving shared board settings; Cancel does not undo personal visibility changes. Archived boards keep these personal controls available while shared editing remains disabled. The release also includes the search-icon spacing fix and remembered navigation-sidebar width from 0.21.1.

No database migration, API change, or deployment-value change is added by this release. Preserve `/data`, the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit after CI succeeds. Upgrades from before 0.21.0 still run migration v16 (and earlier migrations as applicable); the backup and rollback restrictions below apply.

### Upgrading to 0.21.1

Version 0.21.1 fixes search icons overlapping placeholder and entered text in issue lists, boards and the Add issues dialog. Icons stay vertically centered and clicking them focuses the input. It also includes the resizable navigation sidebar, with its width remembered in the browser.

No database migration, API change, or deployment-value change is added by this release. Preserve `/data`, the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit after CI succeeds. Upgrades from before 0.21.0 still run migration v16 (and earlier migrations as applicable) and carry the rollback restrictions below. Publishing this chart does not automatically upgrade running deployments.

### Upgrading to 0.21.0

Version 0.21.0 replaces lane collapse buttons with **⋮** menus offering collapse/expand, personal hide, shared rename/remove, and move left/right. Collapsed lanes use 32px rails with rotated titles; hidden lanes can be restored individually or together from **Hidden lanes**. Personal visibility is remembered per account and board in the browser. Removing a shared lane retains its issues and definition for restoration through **Manage lanes**. Issue details also gain reversible fullscreen expansion and a compact header without losing drafts.

Migration v16 adds persisted lane-name overrides without changing lane IDs, card order, issue content or existing history. The lane PATCH endpoint accepts a display label and/or position; DELETE removes a lane from the shared board while keeping its issues. Existing deployment values remain valid.

Back up all of `/data` and preserve the encryption-key Secret before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration:** recover with a pre-upgrade backup and matching image/chart, preserving newer writes separately. Select the published SHA image matching this chart's release commit after CI succeeds. Publishing the chart does not upgrade running deployments.

### Upgrading to 0.20.0

Version 0.20.0 replaces the sidebar pin buttons with a **⋮** menu on each project, shown on hover or keyboard focus and always on touch screens. It offers **Pin project**/**Unpin project**, **Move up**/**Move down** for pinned projects, **Rename project** (name only), and **Archive project** with the usual confirmation. The sidebar's drag instructions are removed, and the pinned section is hidden until something is pinned; dragging pinned projects still works. An open project page reflects renames and archiving from the sidebar immediately. Pressing Escape in a menu or dialog opened from the mobile navigation drawer now closes only that menu or dialog. Project cards keep their pin buttons.

No database migration, API change, or deployment-value change is added by this release. Preserve `/data`, the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit after CI succeeds. Upgrades from before 0.19.0 still run migration v15 and carry the rollback restrictions below. Publishing this chart does not automatically upgrade running deployments.

### Upgrading to 0.19.0

Version 0.19.0 replaces the collapsible filter panels and per-column table filters with an always-visible horizontal bar of editable filter chips, an AND/OR switch, and **is one of** / **matches every** operators. Tables and boards start with **State is Open**, tables gain a sortable **State** column, and the separate Open/Closed list toggle is replaced by that filter; old `?state=closed` links still open closed issues. Saved filters migrate in each browser: the open-state filter is added unless a state was already chosen or active OR filters would be widened by it. Sidebar favorites become personally ordered **Pinned projects**, and unpinned projects are ordered by their latest issue update.

Migration v15 runs once transactionally on startup. It adds a per-user pin position, initialized from each user's previous favorites order, plus indexes for pin order and issue activity, without removing favorites or changing issue content or history. New `/api/me/pinned-projects` routes support ordering; legacy favorites routes and clients keep working. No deployment-value change is required.

Back up all of `/data` and preserve the encryption-key Secret before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration or run an older image against upgraded data:** recovery requires the pre-upgrade backup and matching image/chart, preserving newer writes separately first. Select the published SHA image matching this chart's release commit after CI succeeds. Publishing the chart does not automatically upgrade running deployments.

### Upgrading to 0.18.0

Version 0.18.0 adds persistent compound board and table filters with AND/OR and negative conditions. Existing board selections migrate to equivalent AND conditions. Board filters start collapsed unless a saved choice exists, and remember expansion per user and board on this device. Selection actions are hidden until issues are selected; **Mention** adds user mentions and **Tag** adds labels, with explanatory tooltips. Radio picker controls keep compact sizing and readable labels.

No database migration, API change, or deployment-value change is added by this release. Preserve `/data`, the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit after CI succeeds. Upgrades from older versions still carry the migration and rollback restrictions below. Publishing this chart does not automatically upgrade running deployments.

### Historical upgrade to 0.17.0

The project access model described in this historical release was replaced by [migration 27](guides/workspaces.mdx#upgrade-to-workspace-only-permissions).

Version 0.17.0 adds public/private project visibility, ownership, explicit sharing, and full administrator access. Public means every authenticated user, never anonymous visitors. Owners and administrators alone manage access (including archived projects); users with access retain collaborative editing. Unlinked issues remain workspace-wide. Project/issue lists, references, favorites, direct reads and writes are scoped server-side. This release also includes board and issue workflow preferences added since 0.16.0.

Migration v14 runs transactionally: existing projects remain public with the earliest administrator as owner (null when none exists), sharing starts empty, and legacy attachment references are indexed from issues, comments and retained history. Saved files inherit current issue access; upload drafts are uploader/admin-only, and unreferenced legacy files are administrator-only. No deployment-value changes are required.

Back up all of `/data` and preserve the encryption-key Secret. **Do not use automatic Helm rollback (`--atomic`) across this migration or run an older image against upgraded data:** older versions do not enforce project or attachment access restrictions. Recovery requires a pre-upgrade backup and matching image/chart, preserving newer writes separately first. Select the published SHA image matching this chart's release commit. Publishing the chart does not upgrade running deployments.

### Upgrading to 0.16.0

Version 0.16.0 adds a table-column configuration modal for visibility and left-to-right order, with per-account browser preferences for project lists and All issues. Issue links remain available, hidden-column sorting and filters are retained, and the table width adapts to visible columns. Compact and touch layouts no longer stretch issue links across table rows, avoiding older Safari hit-area bugs that can intercept scrolling and Board navigation. Desktop row-wide links are unchanged.

This release adds no database migration, API change, or deployment-value change. Preserve `/data`, the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit. Upgrades from older versions still run the migrations and carry the rollback restrictions below. Publishing this chart does not automatically upgrade running deployments.

### Upgrading to 0.15.0

Version 0.15.0 includes issue history, personal project favorites, and strict kebab tags. Migration v12 adds history and favorites tables without inventing events for existing content.

Tags now accept only lowercase ASCII letters and digits separated by single hyphens, such as `#needs-review-2`. Uppercase, Unicode, underscores and extended `#[label]` syntax are no longer recognized. Explicit API `labels` entries use the same grammar without `#`; invalid values are rejected, not trimmed or converted.

Migration v13 rebuilds the derived label index from existing issue bodies using this grammar. Original bodies, titles, timestamps, lifecycle and history are unchanged; unsupported tags remain plain text and disappear from filters and suggestions. Back up `/data` and preserve the encryption-key Secret before upgrading. Older versions use different tag rules and do not maintain issue history, so avoid rolling back the application against the migrated data; restore a matching backup if recovery is necessary. Existing deployment values remain valid. Select the published SHA image matching the chart release commit; publishing this chart does not automatically upgrade running deployments.

### Upgrading to 0.14.0

Version 0.14.0 adds issue moves between active projects (or No project), optional board-lane assignment during creation, body-only discard, clean-save protection, unified visible notifications, equal-height lane drop targets, board filters and bulk closing, and tri-state/Shift-range selection in Add issues. Moves preserve global issue IDs, comments and lifecycle while removing the old board placement; unsaved body/comment drafts remain intact. Creating into a visible lane is atomic with issue creation.

The API adds optional `projectId` to issue PATCH and optional `lane` to both issue-creation routes. This release introduces no database migration or deployment-value change. Back up `/data`, preserve the encryption-key Secret and existing values, and select the published SHA image matching the chart release commit. Upgrades from versions older than 0.12.0 still run migration v11 and carry its breaking ID/URL change and rollback restrictions below. Publishing this chart does not automatically upgrade running deployments.

### Upgrading to 0.13.0

Version 0.13.0 adds a sortable/filterable Creator column, issue-body copying, styled accessible button tooltips, board Shift-arrow selection with Cmd/Ctrl+Shift lane-edge shortcuts, per-lane select-all checkboxes, and assigned/total/unassigned project issue counts on boards. Copying includes the current Markdown draft without saving it or copying comments; archived issue bodies remain copyable. Lane selection follows the current search, while board totals include hidden lanes and closed issues.

No database migration, API change, or deployment-value change is added by this release. Back up `/data`, preserve the encryption-key Secret and existing values, and select the published SHA image matching this chart's release commit. Upgrades from versions older than 0.12.0 still run migration v11 and carry its breaking ID/URL change and rollback restrictions below. This chart release does not automatically upgrade running deployments.

### Upgrading to 0.12.0

Version 0.12.0 replaces UUID issue IDs and project-local numbers with one global sequential issue number. Issue URLs use `/issues/12`, and references use **`!12`** throughout the UI. Type `!` in an issue or comment to find and link another issue; `@` remains for users and `#` for tags. Existing issue bodies open in Preview, and board-action results use a non-shifting snackbar.

**Breaking API/URL change:** `Issue.id`, `Comment.issueId`, and `BoardCard.issueId` are canonical positive decimal strings; `Issue.number` is the numeric equivalent. Issue and board requests must use the new IDs. Old UUID issue URLs are not supported and return 404. Other entity IDs remain UUIDs.

Migration v11 runs once transactionally, assigning existing issues numbers in creation order and updating their live relationships. Content, comments, tagged users, lifecycle metadata, timestamps, board membership and card order are preserved. Historical text is not rewritten. Back up all of `/data`, preserve the encryption-key Secret and existing values, and select the published SHA image matching this chart's release commit. **Do not use automatic Helm rollback (`--atomic`) across this migration.** Older images expect UUID IDs and cannot safely use the migrated database. Recovery requires stopping the app and restoring the pre-upgrade data backup with its matching image/chart, preserving newer writes separately first. No deployment-value change is required.

### Upgrading to 0.11.0

Version 0.11.0 adds unlinked issues, sidebar/Alt+N creation with optional project selection, and **All issues** with project and board-lane filters. Select issues in a list or open issue details to **Send to board**. Board cards can be reordered by dragging or with keyboard/mobile menu actions; order is shared and persistent. Projects now support editing names and descriptions without changing URLs. Cmd/Ctrl+Enter creates a draft from the create-issue dialog.

**API compatibility:** `Issue.projectId` can now be null. `GET /api/issues` returns all issues plus a `boards` map keyed by project ID. Board card arrays retain their shape but their per-lane order is now meaningful. Project metadata PATCH and new workspace issue/board placement/reorder routes are documented in [the API contract](api-contract.md).

Migrations v9 and v10 run once transactionally: v9 makes the project link nullable while preserving existing issues, comments, tags, and board memberships; v10 stores card positions initialized to each lane's previous issue-number order, including hidden/custom lanes. Back up all of `/data`, preserve the encryption-key Secret and existing deployment values, and select the published SHA image matching this chart's release commit. **Do not use automatic Helm rollback (`--atomic`) across these migrations.** Earlier releases do not support unlinked issues or maintain manual card order, and older board inserts are incompatible with the added position column. If recovery is needed, stop the application and restore the pre-upgrade data backup with its matching image/chart, preserving newer writes separately first. No deployment-value change is required.

### Upgrading to 0.10.0

Version 0.10.0 consistently calls issue tags **tags**, adds existing-tag autocomplete in Write and Markdown modes, and restricts board-card dragging to the handle while the rest of the card opens the issue. Create and save actions show keyboard shortcuts on hover: Cmd/Ctrl+N opens a new issue where the browser permits it, Alt+N is the fallback, and Cmd/Ctrl+S saves the focused issue or new draft.

No database migration, API field rename, or deployment-value change is added. Back up `/data`, preserve the encryption-key Secret and existing deployment values, and select the published image matching the release commit. Earlier migration and rollback restrictions still apply when upgrading from older versions.

### Upgrading to 0.9.0

Version 0.9.0 adds bulk hashtags from the issue list and board, with an atomic, idempotent `POST /api/projects/:slug/issues/labels` endpoint. Hashtags receive consistent inline styling in the rich editor and rendered Markdown. Permanent selection bars combine counts and bulk actions; board cards support Cmd/Ctrl-click toggling and Shift-click ranges. The create-issue dialog is simpler, and **View issue** opens the desktop sidebar without leaving the collection.

No database migration or deployment-value change is added in this release. Back up `/data`, preserve the encryption-key Secret and existing deployment values, and select the published image tag matching the release commit. Upgrades from versions older than 0.8.0 still run the earlier migrations and carry the rollback restrictions documented below.

### Upgrading to 0.8.0

Version 0.8.0 adds card kebab menus, board selection and bulk moves/removals (including dragging a selection), table Up/Down navigation and Shift range selection, bulk user tagging, and a cleaner issue view with a top breadcrumb and no separate properties/tag lists or empty discussion message.

Labels now come from hashtags in the saved issue body, not a separate form field. Code and links are excluded, comments do not contribute labels, and escaped Markdown hashes count semantically. Legacy API `labels` writes remain additive compatibility input converted into body hashtags. `POST /api/projects/:slug/issues/tag` atomically adds missing body mentions while preserving original content; repeat requests are idempotent. See [the API contract](api-contract.md).

Migration v8 runs once transactionally, adding missing legacy-label hashtags while preserving original content, stored titles, timestamps, lifecycle history, comments, and board placements. The original release used extended `#[percent-encoded-label]` syntax for spaces and punctuation; current kebab-tag rules no longer recognize it, and upgrades from pre-v8 data skip invalid legacy label names. Back up `/data`, preserve the encryption-key Secret, and verify the matching published image before upgrading. Avoid automatic Helm rollback across migrations: older releases do not maintain body-derived labels. If recovery is needed, stop the application and restore the pre-upgrade backup with its matching image/chart, preserving newer writes separately first.

### Upgrading to 0.7.0

Version 0.7.0 adds issue-list pagination, compact column-filter popovers, and bulk closing of selected open issues. Issue details keep the previous content visible but non-interactive while the next issue loads, with retry support for failed requests.

**API compatibility:** `Issue` responses no longer include `assigneeId`, and issue create/PATCH requests reject that field. Update API clients before upgrading. Existing assignment values remain in the database as legacy data; this release adds no database migration. User associations use `taggedUserIds` from mentions instead, without converting legacy assignments into mentions. See [the API contract](api-contract.md).

Back up `/data`, preserve the encryption-key Secret and existing deployment values, and select the published image tag matching this release. Upgrades from versions older than 0.6.0 still run the earlier migrations and carry the rollback restrictions documented below.

### Upgrading to 0.6.0

Version 0.6.0 adds the sortable, per-column-filterable issue table, `@` mentions in issues and comments, and repeat issue creation with a persistent **View issue** confirmation. Unassigned avatar placeholders are removed. `Issue` responses add `taggedUserIds`, a deduplicated union of the users mentioned in saved issue content and comments; comment mutation responses include the updated `issue`. Tagging records no role or relationship type and sends no notifications. See [the API contract](api-contract.md).

Migration v7 adds and backfills `issue_tagged_users` without modifying existing issue/comment content, timestamps, assignments, or board placements. Removing the last mention removes the association. Earlier application versions do not maintain this table, so running them against an upgraded database can leave associations stale after later re-upgrade.

Take a consistent `/data` backup before upgrading and preserve the encryption-key Secret. Avoid automatic Helm rollback (`--atomic`) across migrations. If recovery is necessary, stop the application and restore the pre-upgrade data backup with its matching image/chart, preserving any newer writes separately first. Upgrading from versions older than 0.5.0 also runs the migrations documented below.

### Upgrading to 0.5.0

Version 0.5.0 adds closing and reopening issues, archiving and restoring projects, and lane reordering. `Issue` responses now include `state`, `closedAt`, and `closedById`, and `Project` responses include `archivedAt` and `archivedById`. Issue PATCH accepts `state`, the new `PATCH /api/projects/:slug` archives or restores a project, and issue, comment, and board writes in an archived project return 409. Board PATCH now stores lanes in the submitted order, and `PATCH /api/projects/:slug/board/lanes/:lane` moves one lane. See [the API contract](api-contract.md).

Migration v6 adds nullable issue close and project archive columns, so existing issues stay open and projects stay active. Upgrading directly from 0.3.0 also runs migration v5, described below.

Take a consistent `/data` backup before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration:** earlier versions cannot create issues or projects against the migrated schema. If recovery is necessary, stop the application and restore the pre-upgrade data backup together with the previous image/chart and the same encryption-key Secret. Restoring that backup discards any writes made after it, so inspect and preserve newer data before recovery.

### Upgrading to 0.4.0

Version 0.4.0 adds project-specific custom board lanes and a resizable desktop issue panel. `BoardSettings` responses now include `customLanes`, and the board PATCH endpoint accepts optional new lane definitions; API clients must accept lane IDs other than `todo`, `in_progress`, and `done`. See [the API contract](api-contract.md).

Migration v5 adds an empty custom-lane list to each board and rebuilds board membership storage without the default-only lane check. Existing lane visibility and card placements are preserved.

Take a consistent `/data` backup before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration:** 0.3.0 cannot save board lane settings against the migrated schema and does not display cards in custom lanes. If recovery is necessary, stop the application and restore the pre-upgrade data backup together with the 0.3.0 image/chart and the same encryption-key Secret. Restoring that backup discards any writes made after it, so inspect and preserve newer data before recovery.

### Upgrading to 0.3.0

Version 0.3.0 moves workflow state into board-only lanes. Issue creation accepts only content and labels; clients sending issue status, priority, assignment, or `addToBoard` during creation must be updated. See [the API contract](api-contract.md) for the separate board placement endpoints.

Migration v4 preserves explicit board selections (Backlog becomes Todo). Former automatic/all-issues boards keep only Todo, In progress, and Done work; unselected issues remain in the list. Existing issue content, comments, uploads, and legacy status/priority values are retained.

Take a consistent `/data` backup before upgrading. **Do not use automatic Helm rollback (`--atomic`) across this migration:** old application versions expect the previous board schema. If recovery is necessary, stop the application and restore the pre-upgrade data backup together with the previous image/chart and the same encryption-key Secret. Restoring that backup discards any writes made after it, so inspect and preserve newer data before recovery.

- The Deployment is fixed at one replica and uses strategy `Recreate`; SQLite is not an HA database.
- The data claim uses `ReadWriteOnce`. `persistence.storageClass` defaults to empty, allowing the cluster default. Set `persistence.existingClaim` to reuse an operator-managed claim.
- A chart-created PVC has the `helm.sh/resource-policy: keep` annotation and remains after `helm uninstall`. An existing claim is never managed by the chart. Deleting a release therefore does not delete application data, but operators must also avoid deleting the retained claim or its backing volume.
- The pod runs as UID/GID 1000, with pod `fsGroup: 1000`, so the mounted volume must permit that ownership. An operator-managed volume may need its permissions fixed before installation.
- Back up all of `/data` consistently, including the SQLite database and uploads. Test restores. A volume snapshot should capture the filesystem atomically; otherwise stop the one replica while copying data.
- Keep `SETTINGS_ENCRYPTION_KEY` with the backup. Restoring data with a different key breaks encrypted settings.

Before an upgrade, read release notes, back up `/data`, and render the change:

```sh
helm lint charts/issue-tracker -f production-values.yaml
helm template issue-tracker charts/issue-tracker \
  --namespace issue-tracker \
  -f production-values.yaml > rendered.yaml
helm upgrade issue-tracker charts/issue-tracker \
  --namespace issue-tracker \
  -f production-values.yaml
```

## Health and troubleshooting

Kubernetes calls public endpoints on port 3000:

- `/healthz` is the liveness probe.
- `/readyz` is the readiness probe and should not succeed until dependencies such as storage are usable.

Useful read-only diagnostics:

```sh
kubectl -n issue-tracker get deployment,pod,service,pvc,ingress
kubectl -n issue-tracker logs deployment/issue-tracker
kubectl -n issue-tracker describe pod -l app.kubernetes.io/instance=issue-tracker
```

If a pod cannot write `/data`, verify the claim is bound and its filesystem supports UID/GID 1000 or `fsGroup` ownership. If encrypted settings fail after a restore, verify that the original data and encryption key were restored together.
