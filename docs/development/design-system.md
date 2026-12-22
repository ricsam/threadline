# Threadline design system

How the Threadline web app looks, and why: its tokens, its type and spacing, and every shared component with its states. The look is Threadline's own, the one it had before the Linear/shadcn redesign: Thread Violet for action and the brand, neutrals with a lavender tint, soft edges and gentle shadows, and a purple-black dark theme. The structure is today's: the two-bar collection header, the Display menu, the floating selection bar, the read-first issue page with its Details panel, and the phone layout.

| What | Where |
| --- | --- |
| Tokens for both themes: colour, type, radii, control sizes, elevation | `src/theme.css` |
| Base rules and shared components: buttons, fields, navigation, page header, board, list, comments, dialogs, panels | `src/styles.css` |
| The rules of one component or page | the `.css` file beside it in `src/components/` and `src/pages/` |
| The issue state icons and pills | `src/components/issue-state-icon.tsx`, `src/components/lifecycle.tsx` |
| The logo, the icons and the brand colours outside the app | `brand/`, described in [`brand/README.md`](https://github.com/ricsam/threadline/blob/main/brand/README.md) |

The values in the tables below are those of `src/theme.css`, which is the source of truth: a value changed there is changed here in the same commit.

Contents: [Goals](#1-goals-and-non-goals) · [Where it comes from](#2-where-it-comes-from) · [Principles](#3-principles) · [Layout](#4-layout-and-shell) · [Colour](#5-colour) · [Typography](#6-typography) · [Spacing](#7-spacing) · [Shape](#8-shape) · [Elevation](#9-elevation) · [Icons](#10-iconography) · [Components](#11-components) · [Dark mode](#12-dark-mode) · [Accessibility](#13-accessibility) · [Working with the system](#14-working-with-the-system) · [Decisions](#15-decisions)

## 1. Goals and non-goals

Goals

- An interface that feels like Threadline: warm, light and calm, with one colour, violet, for what you can act on and where you are.
- Soft edges. Things are set apart by lavender hairlines, 7 to 10 px corners and faint shadows; tinted wells hold cards.
- One token file that both themes and every component draw from.
- Compact controls: 32 px rows and buttons, so the collection header, the filter bar and the sidebar stay as dense as they are.

Non-goals

- No component library's look: no shadcn, Primer or Atlassian components, tokens or conventions. Icons are Lucide.
- Not a pixel copy of the interface before legacy PR #139. That interface had larger controls (40 px fields and buttons, 18 px icons) and a different structure; this system keeps today's structure and sizes and gives them the old look.

## 2. Where it comes from

The values come from the web app as it was at legacy commit `fcf7e18` (before PR #139, December 2026), where they sat inline in each stylesheet as light and dark pairs. They are gathered here into named roles. A few were adjusted so the interface meets WCAG 2.2 AA, which the old values did not everywhere:

- Muted text is `#6E677D` rather than `#817B8E`, so metadata keeps 4.5:1 on every light surface.
- Checkboxes and radios are drawn with a 3:1 edge (`#958AA6`, `#6B5F80` in dark), as dark as the native boxes they replace. Text fields keep the old soft `#DEDDE5` edge (see [section 13](#13-accessibility)).
- The focus ring is `#9478E0` rather than `#A48BE7`, for 3:1 against the page.
- Tag text is `#76608F` rather than `#9E87B5`.

The structures that arrived after PR #139 (the Display menu, the floating selection bar, bottom sheets, breadcrumbs, the Details panel, avatars) never existed in the old look; they are drawn in its language.

## 3. Principles

1. **Violet means action and place.** The primary button, links, checked boxes, the current navigation item, the chosen editor tab, focus and selection are violet. Nothing else is.
2. **Lavender, not grey.** Neutrals carry a faint violet tint: the sidebar, lanes, hovers, borders and quiet fills.
3. **Soft edges.** Hairlines in `--border`, corners of 7 px (controls), 8 px (cards, lanes), 10 px (boxes, menus) and 12 px (dialogs), and shadows only as a faint lift.
4. **State in words and tints.** Issue states are tinted pills with an icon and a word: green Open, violet Closed, grey Not planned and Duplicate, lavender-grey Draft.
5. **Today's sizes.** Controls are 32 px, 28 px compact and 24 px extra small; space is on a 4 px grid.
6. **One structure, two themes.** Dark changes surfaces and ink. Sizes, spacing and layout are identical.

## 4. Layout and shell

- **Sidebar.** 240 px wide (208 px in windows up to 1150 px), resizable from 200 to 420 px, on the lavender `--surface-sidebar` with a hairline on the right and a visible lavender handle at its edge. From the top: the logo and name, the workspace switcher, **Search** (a white row with its shortcut as quiet text) and **New issue** (a lavender button), the main destinations, the project list under a small capital **PROJECTS** label, settings, the account menu. Rows are 32 px, in secondary ink at 500; under the pointer they take the lavender hover, and the current item is violet on `--surface-current`. The list scrolls up and down, never sideways. Below 768 px the sidebar is a 260 px drawer.
- **Collection header** (a project, All issues, a saved view). 12 px above and below, 16 px gutters. The parent as a breadcrumb (violet links), then the title at 20/28 in 650 with the **List | Board** switch, the count and the owner (a view's visibility) on the same line, and the page's actions on the right: search, **Display**, **Request edit access** for a member who may ask for it, the primary **New issue**, the menu. A hairline closes the header and the filter bar follows. The header goes by what it holds, not by a set width: when the title line and the actions don't fit side by side (a small window, the column beside an open issue panel, a long title, one more action), the actions move to a row of their own 8 px under the title, where the search field takes up the room; in a column too narrow even for that row, the buttons that don't fit wrap under it, at the right. The owner or visibility line stays on one line: it gives way before the title does, ends in an ellipsis, and only its first 96 px count when the header decides whether the actions fit beside the title.
- **Other pages.** A title at 20/28 in 650, an optional line of description in muted ink, and the page's primary action on the right. A page that belongs to another one shows its parent as a breadcrumb.
- **Board.** Lanes at least 272 px wide, 8 px apart: lavender wells without an edge. Cards are 8 px apart.
- **List.** A table in a white box with a lavender edge and 10 px corners, 16 px from the collection's edges.
- **Issue.** A sticky 48 px header with the breadcrumbs ending in the key, and **Edit**, **Share** and the menu. The issue reads first: its Markdown, whose first heading is the title, then linked work and relations, the discussion and the change history. From 1100 px the state pill and the **Details** panel stay in view on the right; narrower windows, phones and the board's side panel show a strip of compact pickers under the header instead.
- **Settings and administration.** One column of white boxes, at most 960 px wide.
- **Sign-in.** Two halves: a lavender story panel with the logo, a line in small capitals, the headline and the thread motif; and the form on white.
- **Phones** (below 768 px). The collection header is a 48 px bar with the navigation button, the title and the actions, over a 40 px strip with the List/Board switch, **Filters** and **Display**, which open bottom sheets. Board lanes scroll sideways and snap; while selecting, a tap anywhere on a board or list card ticks its box instead of opening the issue, under a 40 px bar that stays for the whole select mode and counts the selection; the list becomes a stack of rows; creating an issue fills the screen.
- **Gutters.** 24 px on pages; 16 px in collections, with the issue panel open beside them or not, and in the side panel; 12 px on phones.

## 5. Colour

### Surfaces

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--surface-page` | `#FCFCFD` | `#17151D` | The page. |
| `--surface-sidebar` | `#F6F5F9` | `#282431` | The sidebar: a lavender column in light, a step above the page in dark. |
| `--surface-subtle` | `#F6F5F9` | `#282431` | Quiet panels: box headers, the notices, the sign-in icon tile, hovered toolbar rows. |
| `--surface-inset` | `#F5F2F8` | `#282431` | A well that holds cards: board lanes and the dependency canvas. |
| `--surface-panel` | `#FFFFFF` | `#211E29` | A static box: settings sections, the Details panel, the list, comments' editor. |
| `--surface-card` | `#FFFFFF` | `#211E29` | Board, project, view and canvas cards. |
| `--surface-card-hover` | `#FDFCFF` | `#262230` | A card or tile under the pointer, where it changes at all; the empty state's gradient. |
| `--surface-row-hover` | `#FCFAFF` | `#262230` | A table row under the pointer. |
| `--surface-table-header` | `#FAF8FD` | `#211E29` | The header row of a table. |
| `--surface-overlay` | `#FFFFFF` | `#211E29` | Menus, popovers, dialogs, toasts, bottom sheets. |
| `--surface-input` | `#FFFFFF` | `#211E29` | Text fields and the editor. |
| `--surface-hover` | `#EEEBF4` | `#342E41` | Navigation rows, quiet buttons and icon buttons under the pointer. |
| `--surface-active` | `#E7E2F0` | `#3A3349` | Their pressed state. |
| `--surface-current` | `#EAE4F8` | `#3C3054` | The current navigation item and the chosen option of a menu. |
| `--surface-selected` | `#F4EFFF` | `#2F2742` | A selected row or card: bulk selection, the issue open in the side panel. |
| `--surface-selected-hover` | `#ECE5FD` | `#3A3052` | Its hover. |

### Fills, tags and chips

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--fill-neutral` | `#6450961A` | `#C8B4FF18` | Counters, related-issue frames, quiet fills that sit on any surface (alpha). |
| `--fill-neutral-hover` | `#6450962B` | `#C8B4FF26` | Their hover; the track of a progress bar. |
| `--fill-neutral-pressed` | `#6450963B` | `#C8B4FF33` | Their pressed state; the dots of the canvas. |
| `--fill-disabled` | `#F1EFF5` | `#2B2734` | A disabled field. |
| `--segment-track` | `#F5F2F9` | `#282431` | The track of a segmented control (List and Board, Cards and Table). |
| `--segment-border` | `#E5DEEE` | `#40384D` | Its hairline frame. |
| `--segment-selected-bg` | `#FFFFFF` | `#211E29` | The chosen segment: a white tile. |
| `--segment-selected-shadow` | `0 1px 3px #32164315` | `0 1px 3px #00000030` | Its soft shadow. |
| `--tag-bg` | `#F3EFF8` | `#282431` | A tag: a small lavender chip. |
| `--tag-border` | `#ECE5F4` | `#40384D` | Its edge. |
| `--tag-fg` | `#76608F` | `#AFA3BF` | Its text. |
| `--tag-hover-bg` | `#E9E1F6` | `#342E41` | A clickable tag under the pointer. |
| `--tag-hover-border` | `#D2C3EA` | `#77658F` | Its edge then. |
| `--filter-chip-bg` | `#F2EDFC` | `#3C3054` | A filter in the filter bar. |
| `--filter-chip-border` | `#DDD5ED` | `#40384D` | Its edge. |
| `--filter-chip-fg` | `#594387` | `#CCC3D9` | Its text; the chosen side of the AND/OR switch. |
| `--filter-chip-hover` | `#E8DEF9` | `#45385F` | Its halves under the pointer; the switch's track. |
| `--chip-bg` | `#EDE9FE` | `#3C3054` | Mentions, hashtags and issue references in prose; completion menus' highlighted row. |
| `--chip-fg` | `#6D28D9` | `#BEA4FF` | Their text; the chosen editor tab. |
| `--quiet-accent-bg` | `#F2EDFC` | `#282431` | The sidebar's **New issue** button. |
| `--quiet-accent-border` | `#DED5F0` | `#40384D` | Its edge. |
| `--quiet-accent-fg` | `#6A4FB0` | `#AFA3BF` | Its label. |

### Controls and buttons

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--control-bg` | `#FFFFFF` | `#211E29` | A secondary button, picker or toolbar select: white. |
| `--control-bg-hover` | `#F6F5FA` | `#342E41` | Its hover. |
| `--control-bg-active` | `#EEEBF4` | `#3C3054` | Its pressed state. |
| `--control-border` | `#DEDDE5` | `#40384D` | Its edge. |
| `--control-fg` | `#494454` | `#EEEAF5` | Its label. |
| `--control-icon` | `#787383` | `#CCC3D9` | Icons of icon buttons and secondary buttons. |
| `--control-shadow` | `0 1px 2px #241b3510` | `0 1px 2px #00000030` | The soft shadow under a secondary button. |
| `--input-shadow` | `0 0 0 0 transparent` | same | Text fields have none. |
| `--button-primary-bg` | `#7050D9` | `#7954D5` | The primary button: Thread Violet. |
| `--button-primary-bg-hover` | `#6040C5` | `#825CDD` | Its hover. |
| `--button-primary-bg-active` | `#5838B4` | `#6A47C4` | Its pressed state. |
| `--button-primary-border` | `#6947D0` | `#77658F` | Its edge. |
| `--button-primary-fg` | `#FFFFFF` | same | Its label. |
| `--button-primary-shadow` | `0 1px 2px #3223691a` | `0 1px 2px #00000030` | Its soft shadow. |
| `--danger-solid` | `#B42340` | `#B3384F` | The danger button: solid red, only to confirm what cannot be undone. |
| `--danger-solid-hover` | `#9C1C35` | `#C2425A` | Its hover and pressed state. |
| `--danger-solid-border` | `#A11F39` | `#D4687C` | Its edge. |
| `--on-danger` | `#FFFFFF` | same | Its label. |

### Text

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--text-primary` | `#282735` | `#EEEAF5` | Titles, values, body. |
| `--text-prose` | `#3F3F46` | `#EEEAF5` | Long-form text in issues and comments. |
| `--text-secondary` | `#625970` | `#CCC3D9` | Navigation, secondary buttons' neighbours, column headers, help in notices. |
| `--text-muted` | `#6E677D` | `#AFA3BF` | Metadata, keys, placeholders, field labels in the Details panel, icons. |
| `--text-disabled` | `#A09AA9` | `#77658F` | Disabled text. |
| `--text-selected` | `#6447C4` | `#BEA4FF` | The current navigation item, in violet. |

### Borders

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--border` | `#E6E2ED` | `#40384D` | Boxes, cards, the list, buttons, table rules. |
| `--border-subtle` | `#EEE8F4` | `#40384DB3` | Rules inside a box or a menu, the header's hairline, comment dividers. |
| `--border-strong` | `#CBBCE7` | `#77658F` | A card or tile under the pointer; the resize handles. |
| `--border-input` | `#DEDDE5` | `#40384D` | Text fields, text areas and selects: the old soft edge. |
| `--border-check` | `#958AA6` | `#6B5F80` | Checkboxes, radios and the editor's task boxes: an edge kept at 3:1 against the page. |

### Brand and accent

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--brand-mark` | `#7050D9` | same | The logo tile in the sidebar and the app icon: Thread Violet. |
| `--brand-line` | `#7050D9` | `#A796FA` | The mark in the sign-in lockup: violet, Lilac on dark. |
| `--brand-wordmark` | `#09090B` | `#FAFAFA` | The wordmark in the lockup, in the logo's own ink. |
| `--brand-knot` | `#DDD5FE` | same | The knot on the tile. |
| `--accent` | `#7050D9` | `#BEA4FF` | Links, issue references in the interface, the violet bar of a selected row. |
| `--accent-hover` | `#6040C5` | `#D3BFFF` | Their hover. |
| `--accent-solid` | `#7050D9` | `#7954D5` | Checked boxes, the unread count, an included tag filter. |
| `--accent-solid-hover` | `#6040C5` | `#825CDD` | Their hover. |
| `--accent-surface` | `#F1EDFB` | `#2E2742` | The lavender tint of hovered menu items, the highlighted search result and pickers. |
| `--accent-border` | `#CBBCE7` | `#5E4D80` | Edge of an accent tint. |
| `--accent-emphasis-border` | `#7050D9` | `#BEA4FF` | The edge of a drop target. |
| `--on-accent` | `#FFFFFF` | same | Text and icons on violet. |
| `--focus-ring` | `#9478E0` | `#BD9CF4` | Focus outline, and a focused field's edge. |
| `--focus-glow` | `#7957D51F` | `#B38AF433` | The soft halo round a focused field or editor. |
| `--selection-bg` | `#7050D93D` | `#BEA4FF4D` | Selected text. |
| `--selection-fg` | `#282735` | `#FFFFFF` | Its ink. |
| `--prose-link` | `#7C3AED` | `#BEA4FF` | Links in rendered Markdown. |
| `--prose-quote-border` | `#C4B5FD` | `#40384D` | The rule beside a block quote. |
| `--prose-code-bg` | `#F1F1F4` | `#282431` | Inline code. |
| `--prose-pre-bg` | `#F4F4F6` | `#282431` | Code blocks. |
| `--prose-rule` | `#E4E4E7` | `#40384D` | Table cells, horizontal rules and the editor's frame. |
| `--prose-table-header` | `#FAFAFA` | `#211E29` | A Markdown table's header row. |
| `--editor-bar-bg` | `#FAFAFB` | `#211E29` | The editor's bar of tabs and tools, and its help strip. |
| `--editor-rule` | `#F0F0F3` | `#40384D` | The line under the toolbar. |
| `--story-surface` | `#F1EDF8` | `#282431` | The sign-in page's story panel. |
| `--story-ink` | `#4C395E` | `#EEEAF5` | Its headline. |
| `--scrollbar-thumb` | `#CBBCE7B3` | `#77658F99` | Scrollbars. |
| `--scrollbar-thumb-hover` | `#A48BE7` | `#8F7CAB` | Scrollbars under the pointer. |
| `--highlight-bg` | `#FDE8A8` | `#EFBF7959` | A search match inside text. |

### Semantic tones

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--status-success` | `#2F7A5F` | `#83D9B5` | Open issues and positive messages: text and icon. |
| `--status-success-dot` | `#8DBFA7` | `#83D9B5` | Its dot. |
| `--status-success-surface` | `#E8F5EF` | `#203A32` | The Open pill's tint. |
| `--status-success-border` | `#CFE9DD` | `#386452` | Its edge. |
| `--status-done` | `#6447C4` | `#BEA4FF` | Issues closed as completed, sub-issue progress: text. |
| `--status-done-dot` | `#A48BE7` | `#BEA4FF` | Progress bars. |
| `--status-done-surface` | `#F0EBFC` | `#2E2742` | The Closed pill's tint. |
| `--status-done-border` | `#DFD5F7` | `#4D3F6B` | Its edge. |
| `--status-warning` | `#A45B0F` | `#EFBF79` | Warnings. |
| `--status-warning-dot` | `#D5B576` | `#EFBF79` | Its dot. |
| `--status-warning-surface` | `#FCF3E6` | `#3D3020` | A warning's tint. |
| `--status-warning-border` | `#ECD3A8` | `#796039` | Its edge. |
| `--status-severe-dot` | `#E0A27A` | `#F0A77A` | High-priority lanes. |
| `--status-danger` | `#AB3548` | `#FF9AA9` | Errors, overdue deadlines, excluded filters. |
| `--status-danger-dot` | `#E3A3AD` | `#FF9AA9` | Urgent lanes. |
| `--status-danger-surface` | `#FFF3F3` | `#422730` | An error's tint. |
| `--status-danger-border` | `#F0C5C8` | `#824352` | Its edge. |
| `--status-info` | `#1756A9` | `#99C5FF` | Information, a negative rank. |
| `--status-info-dot` | `#93B4DD` | `#99C5FF` | Review lanes. |
| `--status-info-surface` | `#EAF2FF` | `#25364C` | Information's tint. |
| `--status-info-border` | `#C5D8F0` | `#41658A` | Its edge. |
| `--status-neutral` | `#59636E` | `#BDC6D2` | Not planned and duplicate issues. |
| `--status-neutral-dot` | `#B8ADCA` | `#77658F` | Lanes without a tone. |
| `--status-neutral-surface` | `#EFF1F3` | `#2D333D` | Their pill's tint. |
| `--status-neutral-border` | `#D8DEE4` | `#4A5462` | Its edge. |
| `--status-draft` | `#5E596B` | `#CCC3D9` | Drafts. |
| `--status-draft-surface` | `#F1EFF5` | `#282431` | The Draft pill's tint. |
| `--status-draft-border` | `#DDD9E5` | `#40384D` | Its edge. |
| `--lane-todo-dot` | `#AB96D0` | `#77658F` | The dot of a todo lane. |
| `--lane-progress-dot` | `#D5B576` | `#EFBF79` | The dot of an in-progress lane. |
| `--lane-done-dot` | `#8DBFA7` | `#83D9B5` | The dot of a done lane. |

### Accent tones

Six soft pairs for avatars and project icons. Each person and each project takes one from a stable hash of its id (`avatarTone` in `src/components/ui/avatar.tsx`), through the `data-tone` attribute (0 to 5). They carry no meaning and are never used for state.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--tone-violet-bg` | `#EFEBFA` | `#2E2742` | Avatar or project-icon fill. |
| `--tone-violet-fg` | `#6D55B8` | `#C4B5FD` | Initials or icon on it. |
| `--tone-blue-bg` | `#E7F1F6` | `#1F2E38` | Avatar or project-icon fill. |
| `--tone-blue-fg` | `#386A83` | `#9CC8DC` | Initials or icon on it. |
| `--tone-green-bg` | `#E5F3EC` | `#1D3229` | Avatar or project-icon fill. |
| `--tone-green-fg` | `#2F7A5F` | `#83D9B5` | Initials or icon on it. |
| `--tone-amber-bg` | `#F8EEE2` | `#382A1B` | Avatar or project-icon fill. |
| `--tone-amber-fg` | `#8A5A1F` | `#E8B878` | Initials or icon on it. |
| `--tone-rose-bg` | `#F9E9EF` | `#3A2230` | Avatar or project-icon fill. |
| `--tone-rose-fg` | `#A3405F` | `#F2A5BD` | Initials or icon on it. |
| `--tone-slate-bg` | `#ECEEF1` | `#2A2F37` | Avatar or project-icon fill. |
| `--tone-slate-fg` | `#59636E` | `#BDC6D2` | Initials or icon on it. |

### Elevation, overlay, tooltip and charts

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--elevation-raised` | `0 1px 3px #39204d0d` | `0 2px 3px #00000030` | Cards: a faint shadow under their edge. |
| `--elevation-hover` | `0 5px 18px #4c2a7610` | `0 5px 18px #00000040` | A project card under the pointer. |
| `--elevation-overlay` | `0 0 0 1px #ddd6e8, 0 10px 35px #20133326` | `0 0 0 1px #40384d, 0 10px 35px #00000066` | Menus, popovers, toasts, the selection bar: an edge and a soft lavender shadow. |
| `--elevation-dialog` | `0 24px 100px #20152d40` | `0 0 0 1px #40384d, 0 24px 100px #00000088` | Dialogs, the search dialog, bottom sheets. |
| `--overlay` | `#21172E65` | `#09060FB3` | The tinted blanket behind a dialog (it also blurs the page). |
| `--tooltip-surface` | `#172033` | `#EEEAF5` | Tooltip. |
| `--tooltip-text` | `#F8FAFC` | `#211E29` | Tooltip text. |
| `--tooltip-border` | `#46516A` | `#BCB1CC` | Tooltip edge. |
| `--chart-created` | `#7050D9` | `#BEA4FF` | Statistics: created. |
| `--chart-closed` | `#147D70` | `#83D9B5` | Statistics: closed. |
| `--chart-reopened` | `#B76510` | `#EFBF79` | Statistics: reopened. |
| `--card-title-weight` | `500` | same | Weight of card titles. |

`--select-chevron` is the chevron of a `select`, an embedded image drawn in each theme's lavender-grey.

## 6. Typography

The interface is set in **Inter**, which ships with the app, so every device shows it. `src/main.tsx` imports `@fontsource-variable/inter`, which registers *Inter Variable* in one file per script: a page loads only the Latin file (48 KB) unless it shows other scripts. The stack is `"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`; the system's own face (San Francisco on Apple systems, Segoe UI on Windows) stands in until Inter has loaded. Vite keeps the font files as files, so the server's `font-src 'self'` policy allows them. Code is set in `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`, which downloads nothing.

| Token | Size / line | Weight | Used for |
| --- | --- | --- | --- |
| `--font-title-large` | 26 / 34 | 650 | The issue title on its own page (20 / 28 in the side panel and on phones) |
| `--font-heading-large` | 20 / 28 | 650 | Page and collection titles, section headings on a page, empty states |
| `--font-heading-medium` | 16 / 24 | 600 | Small section headings, the compact empty state |
| `--font-heading-small` | 15 / 22 | 600 | Box headings |
| `--font-heading-xsmall` | 13 / 20 | 600 | Lane names, sub-headings |
| `--font-heading-xxsmall` | 11 / 16 | 600 | Small headings inside menus and panels |
| `--font-ui` | 13 / 20 | 550 | Buttons |
| `--font-body` | 14 / 20 | 400 | Body, navigation (in 500), table cells, card titles (in 500) |
| `--font-body-small` | 12 / 18 | 400 | Keys, counts, dates, help text |
| `--font-sans`, `--font-mono` | | | The two stacks |

- **Headings** draw in tight: titles at -0.5 px, section headings at -0.3 px, the sign-in headline at -2 px.
- **Small capitals** label sections: **PROJECTS** in the sidebar, **DETAILS** on the issue page, group labels in menus and search results. 10 / 16 at 600, uppercase, 1.2 to 1.65 px apart, in muted ink.
- **Prose** is 14 px at 1.75. Paragraphs are 12 apart; headings are 650 at 1.6, 1.35 and 1.15 em, without rules; links are `--prose-link`, underlined 3 px below the text; inline code is 12 px on `--prose-code-bg`; code blocks have 14 px of padding on `--prose-pre-bg` with 8 px corners; tables have hairline cells and a tinted header row; block quotes stand behind a 3 px violet rule. Mentions, hashtags and issue references are soft violet chips.
- **Keys** (`!685`) are 12 / 18 in muted ink. Numbers that line up (counts, ranks, dates) use tabular figures.
- Everything is sentence case, except the small-capital labels.

## 7. Spacing

The scale is 2, 4, 6, 8, 12, 16, 20, 24, 32, 40 and 48 px. Stylesheets write these values directly.

Rules of thumb: 4 between a label and its pill or between tags; 8 between cards, between buttons in a row and between an icon and its label; 16 inside boxes, between the fields of a form and for a collection's gutters; 20 inside settings boxes; 24 for page gutters and inside dialogs.

## 8. Shape

| Token | Radius | Used for |
| --- | --- | --- |
| `--radius-xs` | 4 px | Checkboxes, tags, deadlines, the segments of a switch |
| `--radius-sm` | 7 px | Buttons, fields, navigation rows, board cards, tooltips |
| `--radius-md` | 8 px | Board lanes, notices, project icons |
| `--radius-lg` | 10 px | Boxes, the list, the editor, the Details panel, project cards, menus, popovers, toasts |
| `--radius-xl` | 12 px | Dialogs, the search dialog, the top of a bottom sheet, the empty state |
| `--radius-full` | pill | State pills, the rank, the unread count. Avatars are circles. |

Control heights: `--control-height` is 32 px, `--control-height-compact` 28 px and `--control-height-xsmall` 24 px.

## 9. Elevation

| Level | Surface and edge | Used for |
| --- | --- | --- |
| Well | `--surface-inset`, no edge | Board lanes and the dependency canvas |
| Page | `--surface-page` | The page; boxes on it are white with a lavender edge |
| Card | `--surface-card` with a `--border` edge and `--elevation-raised` | Board, project, view and canvas cards; project cards lift (`--elevation-hover`) under the pointer |
| Overlay | `--surface-overlay` with `--elevation-overlay` (its edge is part of the shadow) | Menus, popovers, toasts, the selection bar |
| Dialog | `--surface-overlay` with `--elevation-dialog`, over a tinted, blurred blanket | Dialogs, the search dialog, bottom sheets |

In light, lanes are lavender wells under white cards. In dark the page is purple-black (`#17151D`), lanes and the sidebar a step lighter (`#282431`), and cards, boxes and overlays `#211E29`, so every layer stays apart by tone as well as by edge.

## 10. Iconography

- **Lucide.** 16 px in controls and navigation, 14 px in small controls and pills, 11 to 12 px inside tags.
- **Issue states** use Lucide's circles: **CircleDot** (open), **CircleCheck** (closed as completed), **CircleSlash** (not planned or duplicate) and **LockKeyhole** (draft), drawn by `IssueStateIcon` in `src/components/issue-state-icon.tsx`. They appear inside state pills and closed tags, and on their own in search results, the close menu and phone rows.
- Menus open from a vertical **⋮**.
- Icons take the ink of the text beside them, or muted ink in quiet controls. An icon never carries meaning alone: it has a label or an accessible name.
- Emoji in project names are the users' content and are left as they are.

## 11. Components

Sizes are in px. Focus is a ring in `--focus-ring`: 3 px, 2 px outside the element; 2 px and inside on navigation rows, table rows and menu items, whose scrolling boxes would clip it; 2 px outside checkboxes, radios and links in running text. Text fields and the editor take a violet edge and a 3 px `--focus-glow` halo instead.

### Button

`.btn` with `.btn-primary`, `.btn-secondary`, `.btn-ghost` or `.btn-danger`; `.is-compact` for the small size. In React, `Button` from `src/components/ui/primitives.tsx` with `variant`.

- 32 tall, 12 side padding, 8 between icon and label, radius 7, 13/20 at 550, 1 px edge. Small: 28 tall, 9 padding, 5 gap, 12/18.
- Primary: Thread Violet with a slightly darker edge, a white label and a soft shadow; hover and pressed step darker. One a view.
- Secondary: white (`--control-bg`) with a `--control-border` edge and a soft shadow, label in `--control-fg`; hover `--control-bg-hover`.
- Ghost: transparent, secondary ink; hover `--surface-hover`.
- Danger: solid red with a white label, only for the button that confirms what cannot be undone: deleting issues, a comment, a view or a lane, revoking an API key.
- Disabled: the button fades to 55 % and loses its shadow.
- Split button: two secondary buttons joined; the second holds the chevron.

### Icon button

`.icon-button`, `.is-compact`. 32 × 32 (28 × 28 small), radius 7, `--control-icon`; hover `--surface-hover` and secondary ink. It always has an accessible name and a tooltip.

### Link

`.link` in running text or beside a heading: `--accent`, underlined on hover. Breadcrumb links are violet too. Links in rendered Markdown are `--prose-link` and underlined.

### Text field, text area, select

32 tall, padding 5 × 12, radius 7, white, a 1 px `--border-input` edge, 14/20. Placeholder in muted ink. Focus: the edge turns `--focus-ring` with a 3 px `--focus-glow` halo. Disabled: `--fill-disabled` with a `--border` edge and disabled ink. Read-only: `--surface-subtle`. The label sits 8 above, 13/20 at 550. A search field has its icon 8 from the left and a clear button on the right. Selects carry a lavender chevron and look like the fields beside them, the filter and sort selects on the projects page included. On phones and touch devices fields are 16 px, so that iOS does not zoom.

### Checkbox and radio

16 × 16, radius 4 (round for a radio), 1 px `--border-check`, white. Hover: a violet edge. Checked: `--accent-solid` with a white tick; indeterminate: a white dash. Disabled at half opacity. Drawn by the stylesheet so both themes match; in forced-colours mode the native control returns. A checkbox with its label is `.checkbox-label`: 8 between box and text.

### Form

- `.form-stack` stacks fields 16 apart. A `fieldset` that is a `.form-stack` groups fields under a `legend` (13/20 at 600).
- Help text under a field or a group is 14/20 in muted ink (`p.muted`), or 12/18 where it belongs to one control (`.settings-help`).
- `.form-actions` holds the buttons. **In a dialog** they sit at the bottom right, 8 apart, with the primary last. **On a page** they sit under the fields at the left, with the primary first. The order in the markup is the order on screen.

### Segmented control and switch

- **Segmented control** (`.view-toggle`): the List and Board switch in the collection header, Active/Archived and Cards/Table on the projects page, All/Unread in notifications and the page size in the Display menu. A 32 px `--segment-track` in a hairline `--segment-border` frame, radius 7, 2 px inside it; segments are 12/18 at 500 in muted ink with 4 px corners; the chosen one is a white tile with `--segment-selected-shadow`, in secondary ink.
- **Editor tabs** (Write, Markdown, Preview) are quiet: the chosen tab is a white tile in violet.
- **Switch** (AND or OR between filters): a 34 × 20 lavender track with a 12 px violet knob, between its two labels, so neither position is "on".

### Filter chip

`.filter-chip`. A 28 px lavender box (`--filter-chip-bg`, `--filter-chip-border`, radius 6) whose label is 12/26 at 500 in `--filter-chip-fg`; the remove button is its 26 px right end. Both halves take `--filter-chip-hover` under the pointer. A tag filter that includes is violet; one that excludes is red. **Filter** and **Clear** are small ghost buttons. The filter editor is a 340 px popover.

### State pill (issue state)

`.state-badge`, drawn by `IssueStateBadge` in `src/components/lifecycle.tsx`: a pill with a 1 px edge in its tone, the state's icon and its name, 11/16 at 600.

| State | Text | Fill | Edge | Icon | Label |
| --- | --- | --- | --- | --- | --- |
| Open | `--status-success` | `--status-success-surface` | `--status-success-border` | CircleDot | Open |
| Closed as completed | `--status-done` | `--status-done-surface` | `--status-done-border` | CircleCheck | Closed |
| Closed as not planned | `--status-neutral` | `--status-neutral-surface` | `--status-neutral-border` | CircleSlash | Not planned |
| Closed as duplicate | `--status-neutral` | `--status-neutral-surface` | `--status-neutral-border` | CircleSlash | Duplicate |
| Draft | `--status-draft` | `--status-draft-surface` | `--status-draft-border` | LockKeyhole | Draft |

- 22 tall with a 14 px icon. Medium (`.is-medium`): 26 tall, 12 px text. Compact (`.is-compact`, rows that list issues): 20 tall, 10 px text, 12 px icon. Beside the Details panel the pill is 28 tall.
- As a control (`.state-badge-action`) the Open pill gains a chevron and opens the close menu; a closed pill reopens the issue. Under the pointer the edge takes the text colour.
- The list's State column shows the pill. Board cards show a closed issue with a **closed tag** among its tags: the same tint and icon in a 20 px tag.

### Tag, counter, deadline, key, rank

- **Tag** (`.tag`): 20 tall, 6 side padding, 1 px `--tag-border`, radius 4, `--tag-bg`, 11/18 at 500 in `--tag-fg`, at most 160 wide with an ellipsis. A clickable tag takes `--tag-hover-bg` and `--tag-hover-border`; included is solid violet with a white 600 label; excluded is the danger tint, struck through.
- **External link chip** (`.external-link`): a pull request, a session or a tool's link. A small chip with 5 px corners, outlined and coloured in its tone.
- **Counter** (`.count`): 18 tall, at least 20 wide, radius 6, `--fill-neutral` with a `--border-subtle` hairline, 11/16 at 500 in muted ink, tabular. The unread count in the sidebar is a violet pill.
- **Deadline** (`.deadline-badge`): a 20 px box outlined in its own colour, radius 4, 12/18 in secondary ink; overdue in red.
- **Key** (`.issue-number`): 12/18 in muted ink.
- **Rank** (`.issue-vote`): a 24 px white pill with a `--border` edge, the count (12/18 at 650) between up and down arrows. Under the pointer the up arrow takes the violet tint and the down arrow the blue one; a negative rank is blue.
- **Keyboard hint** (`kbd`): 10/15, 5 side padding, radius 4, a hairline box on `--surface-subtle`. In the sidebar the shortcuts are quiet text without a box.

### Avatar

`Avatar` and `AvatarStack` in `src/components/ui/avatar.tsx`; class `.avatar`. A circle with the initial at 600, on one of six soft tones: 20 (`.small`), 24 (the default), 40 (`.large`, beside comments). Each person and each project takes a tone from a stable hash of its id (`avatarTone`), so it keeps that colour everywhere; the tones carry no meaning. An unknown user is violet. A stack overlaps its avatars by 4 px, each ringed in the colour of the surface under it (`--avatar-ring`), and ends in a neutral **+N**.

### Sidebar item

`.nav-item`. A 32 px row, 8 side padding, 10 between icon and label, radius 7, 14/20 at 500 in secondary ink; the icon takes the same ink. Hover: `--surface-hover`. Current: `--surface-current` in `--text-selected`. Section labels are small capitals with a count on the right. A project row shows its menu on hover, inside the row at the right. **Search** is a white row with a `--border` edge; **New issue** is a lavender button (`--quiet-accent-*`); their shortcuts are quiet text.

### Page header and breadcrumbs

`.workspace-header-bar` on collections, `.page-heading` elsewhere. Breadcrumbs (`.breadcrumbs`) are 14/20: links in violet, "/" separators in muted ink, the current page in default ink at 600.

### Board column

`.board-column`. A lavender well (`--surface-inset`), no edge, radius 8, 8 side and bottom padding. The header is a 48 px row: the lane's dot, the name (13/20 at 600), then at the right its count, the add and **⋮** icon buttons. On hover, focus or while selecting, the dot gives way to a select-all checkbox. An empty lane shows one muted line. While a lane is dragged, the target takes the selected tint and a 3 px violet edge.

The **lane dot** (`.lane-dot`) is an 8 px filled circle in the lane's tone. By the lane's value, then its name: todo lavender (`--lane-todo-dot`), in progress amber (`--lane-progress-dot`), done and merged green (`--lane-done-dot`), review blue, high orange, urgent and p0 red, backlog and others lavender-grey.

### Board card

`.board-card`. White, a 1 px `--border` edge, radius 7, `--elevation-raised`.

1. **Top row** (`.board-card-toolbar`, 32 tall): the select box and the key on the left; the card's **actions**, the drag handle and the **⋮** menu (28 × 28), on the right. The select box, the handle and the menu appear when the card is pointed at or holds focus, and always on touch screens; the select box keeps its place while hidden, so the key never moves. On phones the select box shows only while selecting.
2. **Title**, 14/20 at 500, 12 from the edges.
3. **Tags**, 4 apart, 8 below the title, with the closed tag for a closed issue. Then the dependency bar if the issue has one: 8 tall, segmented, filled in `--status-done-dot`.
4. **Bottom row** (`.board-card-footer`, 24 tall): the comment count, then on the right the rank and the people tagged on the issue (up to three avatars, then "+N"; nothing when nobody is tagged).

States: a focus ring round the whole card; open in the side panel, `--surface-selected` with a 3 px violet bar at the left and a `--border-strong` edge; bulk-selected, `--surface-selected` with a `--focus-ring` edge and a ticked box; closed, the title in muted ink and the closed tag; dragging, 45 % opacity. Related issues are grouped in a `--fill-neutral` frame (radius 10) with a small heading.

### List (table row)

`.issue-table`, inside `.issue-table-scroll`: a white box with a 1 px `--border` edge and radius 10. The header row is 40 tall on `--surface-table-header`, without a rule; its headers are 13/20 at 600 in secondary ink and turn violet under the pointer. Cells are 14/20 with 8 × 12 padding and `--border-subtle` rules. The whole row is the link; the title is 14/20 at 500. A person in a cell is a 20 px avatar with the name. States: hover `--surface-row-hover`; open in the side panel, `--surface-selected` with a 3 px violet bar at the left; bulk-selected, the selected tint and a ticked box.

### Selection bar

`.bulk-command-dock`. When issues are selected, a bar floats 20 px above the bottom, centred in the collection: between the navigation and the window's edge, or the issue panel while it is open. Overlay surface, radius 12, a violet dot with the count and a clear button, then small ghost actions and a **More** menu. In a dialog it stays inside the dialog; on phones it spans the width.

### Issue page

- **Header.** Back button, breadcrumbs ending in the key, and **Edit**, **Share** and the **⋮** menu on the right; a hairline under it. In the board's side panel the header holds the key, the state pill and the rank instead of breadcrumbs.
- **Issue.** It opens read-first: the body's Markdown, whose first heading is the issue's title, set at `--font-title-large` on the page and 20/28 in the side panel. Editing replaces it with the editor and its **Discard**/**Save** buttons.
- **Details panel** (from 1100 px). The state pill (28 tall) and, under it, a white box with a `--border` edge and radius 10: a small-capital **DETAILS** heading, then rows of a 13 px muted label and its value: Project, Board lane, Deadline, Rank, Tags, Tagged, Created by, Created, Updated and Closed. Pickers read as values; under the pointer they take the lavender tint.
- **Strip** (narrower windows, phones and the side panel). Project, Board lane and Deadline as small white pickers with a leading icon and a chevron, then the creation date and author.
- **Relations** (Depends on, Blocks, Referenced by) follow the issue as sections with a 14/20 heading at 600, small ghost actions on the right and rows separated by `--border-subtle` rules.

### Comments

`.comments`: under a `--border` hairline, a **Discussion** heading at 15/22 in 650 with a counter. Each comment (`.comment`) is the author's 40 px avatar beside the comment: a header with the author at 600 and the time in muted 12 px, then the comment's prose, then **Edit comment** and **Delete comment** as small ghost buttons that turn violet under the pointer. Comments are divided by `--border-subtle` rules. The composer closes the discussion: the editor, then the close control and **Post comment** at the right.

### Editor

`.rich-editor`. A white box with a 1 px `--prose-rule` frame and radius 10; focus turns the frame violet with the 3 px halo. Its 40 px bar on `--editor-bar-bg` holds the Write, Markdown and Preview tabs and, on the right, attach and (when editing an issue) Discard and Save. The toolbar under it is a row of 28 × 28 tools that turn violet on the lavender chip tint. The Markdown source is set in the monospace stack at 13 px. Completion menus for `@`, `#` and `!` are overlay menus at the caret, with the highlighted option on `--chip-bg`.

### Menu

`.dropdown-menu`, `.action-menu`, `.board-actions-menu`. `--surface-overlay`, radius 10, `--elevation-overlay`, 6 padding. Items are 32 tall with 6 × 10 padding, radius 5, 13 px, a 16 px icon in muted ink. Highlighted: the lavender `--accent-surface`. The chosen option of a picker is violet on `--surface-current` or carries a check. Disabled: disabled ink. Destructive: danger ink, and the danger tint when highlighted. Group labels are small capitals; separators are 1 px `--border-subtle` across the full width. On touch devices items are 44 tall.

### Dialog

`.dialog-content`; in React, `Modal` from `src/components/ui/primitives.tsx`. `--surface-overlay`, radius 12, `--elevation-dialog`, up to 640 wide, 24 padding (28 for creating an issue). The title opens it at 20/28 in 600 with the close icon button at the top right; the description and the form follow, and the closing buttons sit at the bottom right. The blanket is `--overlay` with a 3 px blur. On phones the create-issue dialog fills the screen.

### Bottom sheet

`.sheet-content`. On phones, Filters and Display open from the bottom: overlay surface, 12 px radius on the top corners, `--elevation-dialog`, a grabber, a 16/24 title with a close button over a hairline, then the content. At most 82 % of the screen's height.

### Popovers

Share, the project and lane pickers, the filter editor, the Display menu, the notification list, the close menu and the issue preview are popovers: `--surface-overlay`, radius 10, `--elevation-overlay`, 16 padding (6 to 8 where the content is a list of options).

### Search dialog

`.global-search`. 680 wide near the top of the window, overlay surface, radius 12, `--elevation-dialog`. The field is a 48 px row without an edge of its own, 16 px text. Results are grouped under small-capital labels; a result is the state icon, the title, the key and project at the right, and up to two lines of the match. The highlighted result is `--accent-surface`; matched words are marked with `--highlight-bg`.

### Notifications

`.notifications-list`, in a 400 px popover beside the sidebar and in a box on its own page. A row is a 24 px avatar, a sentence with the actor's name, the issue's title, up to two lines of the comment in 12/18, and the age; an unread row has an 8 px violet dot. Rows take the lavender tint under the pointer and show a button to mark them read or unread. All and Unread are a small segmented control.

### Tooltip

`.styled-tooltip`. `--tooltip-surface` (navy in light, pale lavender in dark), 12/18 text in `--tooltip-text`, centred, 4 × 8 padding, radius 7, at most 250 wide, no arrow.

### Toast

`.notification`. `--surface-overlay`, radius 10, `--elevation-overlay`, 380 wide at the bottom right: an 18 px icon in the success or danger tone, the message at 14/20, an optional small action below, a 24 px dismiss button.

### Empty state

`.empty-state`. Centred in a dashed `--border` frame with radius 12 and a white-to-lavender gradient: an icon in a lavender tile (`.empty-icon`), a 20/28 heading at 650 (16/24 in the compact form), a line of muted text (at most 480 wide), then a button.

### Notices

`.read-only-note` and `.archived-notice`: a quiet `--surface-subtle` box with a `--border` edge, radius 8 to 10, an icon in muted ink and text in secondary ink. `.error`: the danger tint with a `--status-danger-border` edge and red text.

### Section panel

`.settings-card`, `.workspace-card`, `.access-panel`. White, a 1 px `--border` edge, radius 10, 20 padding, 22 apart. The heading is 15/22 at 600 with an optional icon in muted ink; a description follows in muted ink. Lists inside a panel (members, editors, invitations, keys) are rows separated by `--border-subtle`. An aside beside a form (`.recovery-note`) is a `--surface-subtle` box with an icon, a short title and a paragraph.

### Projects and views

Project and view cards are white tiles (radius 10) with a `--border` edge; the name is 16/24 at 600 in default ink. Under the pointer the edge strengthens to `--border-strong` and the card lifts (`--elevation-hover`). Project icons are 32 px tiles in the project's tone. The projects table sits in a white box with a tinted header row.

### Statistics

The page is built from white boxes. A metric is a label in muted ink, a 32/40 figure at 650 and a 12/18 note, with a 32 px icon tile in one of three tones (violet, green, amber). Charts draw their series in `--chart-created` (violet), `--chart-closed` (teal) and `--chart-reopened` (amber), with gridlines in `--border`.

### Dependency canvas

`.canvas-surface` is a lavender well with a dotted ground. Issue cards on it are white with a `--border` edge, with a state pill; a selected card has a violet edge; a completed prerequisite is tinted with the done surface. Arrows are in muted ink and turn violet when active.

### Sign-in

`.auth-layout`. Two halves. On the left, the story panel on `--story-surface`: the logo, a small-capital line, the headline at 650 with -2 px tracking in `--story-ink`, a paragraph in muted ink, the thread motif (`ThreadlineStoryMotif` in `src/components/brand.tsx`) and a footnote. On the right, the form on white, at most 365 wide: a lavender icon tile, a 25 px heading, the fields, a full-width violet **Sign in**, a footnote and the **Appearance** picker. On phones the story panel gives way to the form, with the logo above it.

## 12. Dark mode

Dark is a purple-black theme with the same structure:

- **Surfaces.** The page `#17151D`; the sidebar, lanes and quiet panels `#282431`; cards, boxes, fields and overlays `#211E29`; hover `#342E41`; the current item `#3C3054`.
- **Borders** are `#40384D`, fields included; strong edges `#77658F`; checkboxes and radios keep 3:1 with `#6B5F80`.
- **Ink** is `#EEEAF5` for text, `#CCC3D9` secondary and `#AFA3BF` muted.
- **Violet.** Links, the current item and the chosen tab are `#BEA4FF`; the primary button, checked boxes and the unread count are `#7954D5`; focus is `#BD9CF4`.
- **States and tones** are lighter on dark tints: open `#83D9B5`, closed `#BEA4FF`, not planned `#BDC6D2`.
- **Tooltips** turn pale lavender with dark text.
- Structure, sizes and spacing do not change between themes.

The theme is the `data-theme` attribute on the root element. `public/theme.js` sets it before the first paint from the saved choice (System, Light or Dark), and the Appearance menu changes it.

## 13. Accessibility

Contrast ratios (WCAG 2.2: 4.5:1 for text, 3:1 for the boundaries of controls, focus indicators and large text), computed from the token values with translucent colours laid over the surface they sit on, and rounded down:

| Pair | Light | Dark |
| --- | --- | --- |
| Primary text on the page / a lane / a card | 14.3 / 13.2 / 14.6 | 15.2 / 12.7 / 13.8 |
| Muted text on the page / a lane / a card | 5.2 / 4.8 / 5.3 | 7.5 / 6.3 / 6.8 |
| Muted text on a hovered row / a table header | 5.1 / 5.1 | 6.5 / 6.8 |
| Muted text on a selected row | 4.7 | 5.9 |
| Secondary text on the sidebar / the current item | 6.0 / 5.2 | 8.9 / 5.7 |
| Link on the page / in prose | 5.3 / 5.5 | 8.5 / 8.5 |
| White on the primary button: rest / hover / pressed | 5.4 / 6.9 / 7.9 | 5.1 / 4.6 / 6.3 |
| White on the danger button / its hover | 6.4 / 7.9 | 5.8 / 4.9 |
| State pills: Open / Closed / Not planned / Draft | 4.6 / 5.5 / 5.3 / 5.9 | 7.3 / 6.6 / 7.3 / 8.9 |
| Tag text on its chip / filter text on its chip | 4.8 / 7.0 | 6.3 / 7.1 |
| Mention or hashtag text on its chip | 5.9 | 5.7 |
| Counter text on its fill | 4.5 | 6.3 |
| Text on an error / a warning / an information notice | 5.8 / 4.6 / 6.3 | 6.6 / 7.5 / 6.8 |
| Tooltip text | 15.5 | 13.8 |
| Focus ring against the page | 3.4 | 7.9 |
| Checkbox and radio boundary against the page | 3.1 | 3.0 |
| Text field edge against the page (below 3:1, see below) | 1.3 | 1.6 |
| Avatar initials on the six tones | 4.5 to 5.2 | 7.5 to 8.1 |

- **Focus** is visible on every interactive element: a lavender ring outside most controls, inside rows and menu items, or the field's own violet edge and halo.
- **Text fields** keep the old soft edge, which is below 3:1 against the page: the owner chose the old look for them on 12 December. Each field is named by its visible label, or in a toolbar by its placeholder and icon, and a focused field's violet edge meets 3:1.
- **Colour is never the only signal.** State pills say the state in words and carry an icon of their own shape; a closed card carries a closed tag; an excluded tag is struck through; the selected row and card have a bar; the current sidebar item and segment are set apart by a tint as well as by colour.
- **Targets.** 32 px controls; 28 and 24 px in dense rows, which meet the 24 px minimum; 44 px menu items on touch devices.
- **Order.** Where buttons are laid out primary first, they are in that order in the markup too, so the tab order follows the eye. A board card's actions come before its title in the markup, as they do on screen.
- Reduced-motion and forced-colours preferences are respected, the board and the table can be used from the keyboard, and the page starts with a skip link.

## 14. Working with the system

- **Use a token for every colour.** Component stylesheets hold no colour values of their own. A new colour is a new role: add it to both themes in `src/theme.css` and to the tables above. Do not add a token for a single use that an existing role covers.
- **Stay on the scales.** Type sizes, spacing, radii and control heights come from sections 6 to 8.
- **Pick the surface by what the thing is.** A lavender well for what holds cards, a white card for what moves or opens, an overlay for what floats, a white box with a hairline for a static section.
- **Reuse the shared classes** in section 11 before writing new rules. Tailwind is still imported, but only two of its utilities are used, `sr-only` and `animate-spin`; new markup uses the classes of this system.
- **Check both themes**, at a desktop width, beside an open issue panel and on a phone.
- **The brand kit** (`brand/`) mirrors these roles in `brand/tokens/`; it keeps the logo's own colours (Thread Violet, Lilac on dark, the knot and the logo's ink).

Two checks that catch the usual slips, run from `src/`:

```sh
# Colour values outside the token file (the only match is a mask in board-dependency-progress.css)
grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(' --include=*.css . | grep -v '^./theme.css'

# Custom properties that are used but not defined in theme.css
# (the remaining names are set by components themselves or by Radix)
comm -23 <(grep -rhoE 'var\(--[a-z0-9-]+' --include=*.css --include=*.tsx . | sed 's/var(//' | sort -u) \
         <(grep -oE '^\s*--[a-z0-9-]+' theme.css | tr -d ' ' | sort -u)
```

## 15. Decisions

Decided by the project's owner on 12 December 2026, when the interface returned from GitHub's look to its own:

1. The interface takes back the look it had before legacy PR #139: Thread Violet, lavender-tinted neutrals, soft edges and the purple-black dark theme, in both themes.
2. Everything else stays: the structure and behaviour from PR #139 on (the two-bar header, the Display menu, the filter strip, the floating selection bar, the read-first issue page, the Details panel, breadcrumbs, the phone layout).
3. Pieces that came with the Atlassian and GitHub looks go back to their earlier forms: the issue page and its comments, lane dots instead of status rings, state pills instead of state icons, the List/Board switch instead of underline tabs, and lavender tag chips.
4. Today's sizes stay: 32 px controls, today's spacing and icon sizes.
5. The logo and the brand kit are Thread Violet again, as on 7 December 2026.
6. Later that day, after seeing the restored look on a phone: Inter ships with the app, so every device shows the font the old design names, and text fields, text areas and selects take the old soft edge again. The 3:1 boundary for text fields that came with the Atlassian look is retired; checkboxes and radios keep a 3:1 edge.

Still in force from earlier decisions: a board card's actions (select, drag, menu) sit in its top row and the rank in its footer (10 December); a card shows the people tagged on the issue, up to three avatars and a count (9 December); a collection keeps 16 px gutters and 12 px above the header whether or not the issue panel is open, and the selection bar sits between the navigation and the panel (11 December); the base size is 14 px; Tailwind stays for now.

Settled while building it:

- Muted ink, the focus ring and tag text are a shade deeper than before PR #139, to meet WCAG 2.2 AA, and checkboxes and radios have a 3:1 edge (see [section 2](#2-where-it-comes-from)).
- The sign-in page has its two halves again, with the brand kit's thread motif.
- The Details panel also lists the people tagged on the issue.
- Closed issues show a closed tag on board cards; the list shows the state in its State column only.
- Menus open from a vertical ⋮, as before.
