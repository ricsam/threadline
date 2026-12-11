# Threadline design system

How the Threadline web app looks, and why: its tokens, its type and spacing, and every shared component with its states. Both themes take their look from GitHub: the values of its Primer design system (Primer light and Primer dark) and the way GitHub lays out issues, lists, boards and settings. Primary buttons keep Threadline's own blue.

| What | Where |
| --- | --- |
| Tokens for both themes: colour, type, radii, control sizes, elevation | `src/theme.css` |
| Base rules and shared components: buttons, fields, navigation, page header, board, list, comments, dialogs, panels | `src/styles.css` |
| The rules of one component or page | the `.css` file beside it in `src/components/` and `src/pages/` |
| The issue state icons | `src/components/issue-state-icon.tsx` |
| The logo, the icons and the brand colours outside the app | `brand/`, described in [`brand/README.md`](https://github.com/ricsam/threadline/blob/main/brand/README.md) |

The values in the tables below are those of `src/theme.css`, which is the source of truth: a value changed there is changed here in the same commit.

Contents: [Goals](#1-goals-and-non-goals) · [References](#2-references) · [Principles](#3-principles) · [Layout](#4-layout-and-shell) · [Colour](#5-colour) · [Typography](#6-typography) · [Spacing](#7-spacing) · [Shape](#8-shape) · [Elevation](#9-elevation) · [Icons](#10-iconography) · [Components](#11-components) · [Dark mode](#12-dark-mode) · [Accessibility](#13-accessibility) · [Working with the system](#14-working-with-the-system) · [Decisions](#15-decisions)

## 1. Goals and non-goals

Goals

- An interface that reads like GitHub, which most people who track issues already know: its neutrals, borders, buttons, tabs, labels and state pills, in light and in dark.
- Boxes and hairlines. Things are set apart by a 1 px border and 6 px corners, as on GitHub; shadows are kept for what floats and for cards that move.
- One token file that both themes and every component draw from.
- Familiar controls, used the same way on every page.

Non-goals

- No GitHub code or assets: no Primer packages, no Octicons, no GitHub marks. Only Primer's published token values and conventions are used. Icons are Lucide, and the issue state icons are drawn in `src/components/issue-state-icon.tsx`.
- Not a copy of GitHub. Threadline keeps its own structure (the sidebar, the board, the side panel), its logo and its blue primary button.

## 2. References

### Primer and GitHub

Taken, with exact values from `@primer/primitives` (the functional tokens of the light and dark default themes):

- **Neutrals.** Text `#1F2328`, muted `#59636E`; page `#FFFFFF`, muted surface `#F6F8FA`; border `#D1D9E0`. In dark: text `#F0F6FC`, muted `#9198A1`, page `#0D1117`, muted surface `#151B23`, inset `#010409`, border `#3D444D`.
- **Accent.** `#0969DA` for links, focus, checked boxes and selection (`#4493F8` and `#1F6FEB` in dark), with `#DDF4FF` behind a selection.
- **State.** Open issues green (`#1A7F37` text, `#1F883D` fill), issues closed as completed purple (`#8250DF`), not planned, duplicate and draft grey (`#59636E`), each with Primer's dark counterpart.
- **Component conventions.** Default buttons filled `#F6F8FA` with a border and a 1 px shadow; invisible buttons; danger buttons that are red text until pointed at; text fields with an inset shadow and a 2 px focus outline; the UnderlineNav with its coral bar under the current tab; the SegmentedControl's raised knob; outlined Labels and neutral Counters; StateLabels with their icons; the NavList with a blue bar beside the current item; overlays at 12 px radius; dialogs with a header and a footer set off by hairlines; Flash notices; lists in a bordered box with a muted header row; issues with the title over a state line, the description and comments as boxes on a timeline and a sidebar of sections; GitHub Projects' bordered columns and cards.
- **Scales.** Radii 3, 6 and 12 px and full; controls 32, 28 and 24 px tall; type 12, 14, 16, 20 and 32 px; space on a 4 px grid.

### Not taken

- **The green primary button.** Primary buttons keep the brand blue `#0C66E4` (see [Decisions](#15-decisions)); green stays the colour of open issues and success.
- **Primer's text-field border** `#D1D9E0` (1.4:1 against the page). Fields take `borderColor-emphasis` (`#818B98`, `#656C76` in dark), so their boundary meets 3:1.
- **Coloured labels.** GitHub lets people colour each label; Threadline's tags have no colour of their own, so they are neutral outlined pills.
- GitHub's header bar (Threadline keeps its sidebar), Octicons, the Mona Sans display face, and pull-request states (merged, for example): those belong to plugins, which colour links by their own tones.

## 3. Principles

1. **Boxes and hairlines.** A box, a card, a lane or a field has a 1 px border and 6 px corners. Shadows are for overlays, plus a resting shadow under cards that can be moved.
2. **Two blues, two jobs.** The brand blue fills primary buttons. GitHub's accent blue is for links, focus, checked boxes, the current-item bar and selection.
3. **State in GitHub's colours, and in words and shapes.** Green open, purple closed as completed, grey not planned, duplicate or draft. Every state has its own icon shape, and labels say the state in words.
4. **Hierarchy by weight and two inks.** 600 for headings and the current item, 500 for buttons and labels, 400 for content; default ink for what you read, muted ink for metadata.
5. **Primer's sizes.** Controls are 32 px, 28 px small and 24 px extra small. Space is on a 4 px grid: 4, 8, 12, 16, 24, 32.
6. **Familiar controls only.** Buttons, fields, tabs, menus and tables that work the way they do on GitHub.
7. **One structure, two themes.** Dark changes surfaces and ink. Sizes, spacing and layout are identical.

## 4. Layout and shell

- **Sidebar.** 240 px wide (210 px in windows up to 1150 px), resizable from 200 to 420 px, on the page colour with a hairline on the right. From the top: logo and name, workspace switcher, search (drawn as a field) and New issue (a default button), the main destinations, the project list, settings, the account menu. The destinations and the project list scroll up and down, never sideways. Items follow GitHub's NavList: 32 px rows in default ink, a quiet hover, and the current item on a neutral tint, set in 600, with a 4 × 24 px blue bar 8 px to its left. Below 768 px the sidebar is a 260 px drawer that opens over the page.
- **Collection header** (a project, All issues, a saved view). 12 px above (and below, when it has no view tabs), 16 px gutters, whether or not the issue panel is open beside it. The parent as a breadcrumb (accent links), then the title at 20/28 in 600 with its counter and owner, and the page's actions on the right: search, Display, the primary New issue, the menu. The view tabs (List, Board) are GitHub's UnderlineNav on the header's bottom line, and the filter bar is a 48 px row below. The header measures its own width: under 720 px (a small window, or the column beside an open issue panel) the actions move to a row of their own under the title.
- **Other pages.** A title at 20/28 in 600, an optional line of description in muted ink, and the page's primary action on the right. A page that belongs to another one shows its parent as a breadcrumb above the title.
- **Board.** GitHub Projects' columns: lanes at least 272 px wide, 8 px apart, each a bordered well, 16 px from the collection's edges. Cards are 8 px apart.
- **List.** A table in a bordered box with a muted header row, 16 px from the collection's edges.
- **Issue.** A sticky 48 px header with breadcrumbs that end in the key. Then GitHub's issue header: the title and key, and a line with the state and who opened the issue when, over a hairline. From 1100 px the page has two columns: the description, linked work, relations, discussion and history on the left, and a 296 px sidebar of fields on the right; the content is centred at most 1232 px wide. Below 1100 px, and in the board's side panel, the fields are a strip of compact pickers under the title.
- **Settings and administration.** One column of bordered boxes, at most 960 px wide, 24 px apart.
- **Phones** (below 768 px). The collection header is a 48 px bar with the navigation button, the title and the actions, over a 40 px strip with the view switch, Filters and Display, which open bottom sheets. Board lanes scroll sideways and snap; the list becomes a stack of rows without a table; creating an issue fills the screen.
- **Gutters.** 24 px on pages; 16 px in collections (a project, All issues, a saved view), with the issue panel open beside them or not, and in the side panel; 12 px on phones.

## 5. Colour

### Surfaces

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--surface-page` | `#FFFFFF` | `#0D1117` | Page, and the fill of the issue list and static boxes' surroundings. Primer `bgColor-default`. |
| `--surface-sidebar` | `#FFFFFF` | `#0D1117` | Sidebar. The page colour, set off by a hairline. |
| `--surface-subtle` | `#F6F8FA` | `#151B23` | Muted surface: box headers (comments, the list's header row), code blocks, hovered rows, the sign-in page. Primer `bgColor-muted`. |
| `--surface-inset` | `#F6F8FA` | `#010409` | A well that holds cards: board lanes and the dependency canvas. Primer `bgColor-inset`. |
| `--surface-panel` | `#FFFFFF` | `#0D1117` | Fill of a static box: settings sections, comments, the description, notices' surroundings. Primer `bgColor-default`. |
| `--surface-card` | `#FFFFFF` | `#151B23` | Board, project, view and canvas cards. Primer `card-bgColor`: white in light, a step above the page in dark. |
| `--surface-card-hover` | `#F6F8FA` | `#1B222C` | A card under the pointer. |
| `--surface-overlay` | `#FFFFFF` | `#151B23` | Menus, popovers, dialogs, toasts, bottom sheets. Primer `overlay-bgColor` in light; `bgColor-muted` in dark. |
| `--surface-input` | `#FFFFFF` | `#0D1117` | Text fields and the editor. Primer `bgColor-default`. |
| `--surface-hover` | `#818B981A` | `#656C7633` | Hover of rows, menu items and quiet buttons on any surface. Primer `control-transparent-bgColor-hover`. |
| `--surface-active` | `#818B9826` | `#656C7640` | Their pressed state. Primer `control-transparent-bgColor-active`. |
| `--surface-current` | `#818B9826` | `#656C7633` | The current item of a navigation list or menu. Primer `control-transparent-bgColor-selected`. |
| `--surface-selected` | `#DDF4FF` | `#388BFD1A` | A selected row or card: bulk selection, the issue open in the side panel. Primer `bgColor-accent-muted`. |
| `--surface-selected-hover` | `#CAECFF` | `#388BFD26` | Its hover. |

### Neutral fills

Alpha colours, so a counter or a token looks right on the page, in a lane and on a card.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--fill-neutral` | `#818B981F` | `#656C7633` | Counters, filter tokens, inline code, the frame of related issues. Primer `bgColor-neutral-muted`. |
| `--fill-neutral-hover` | `#818B982E` | `#656C7647` | Their hover; the track of a progress bar. |
| `--fill-neutral-pressed` | `#818B983D` | `#656C7659` | Their pressed state; the dots of the canvas. |
| `--fill-disabled` | `#EFF2F5` | `#212830` | A disabled button or field. Primer `bgColor-disabled`. |
| `--segment-track` | `#E6EAEF` | `#010409` | The track of a segmented control. Primer `controlTrack-bgColor-rest`. |
| `--segment-selected-bg` | `#FFFFFF` | `#262C36` | Its chosen segment. Primer `controlKnob-bgColor-rest`. |
| `--segment-selected-border` | `#D1D9E0` | `#3D444D` | The chosen segment's edge. Primer `controlKnob-borderColor-rest`. |
| `--segment-selected-shadow` | `0 1px 0 0 #1f23280a` | `0 0 0 0 transparent` | Its resting shadow in light; none in dark. |

### Controls and buttons

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--control-bg` | `#F6F8FA` | `#212830` | A default button, picker or toolbar select. Primer `control-bgColor-rest`. |
| `--control-bg-hover` | `#EFF2F5` | `#262C36` | Its hover. Primer `control-bgColor-hover`. |
| `--control-bg-active` | `#E6EAEF` | `#2A313C` | Its pressed or chosen state. Primer `control-bgColor-active`. |
| `--control-border` | `#D1D9E0` | `#3D444D` | Its edge. Primer `control-borderColor-rest`. |
| `--control-fg` | `#25292E` | `#F0F6FC` | Its label. Primer `control-fgColor-rest`. |
| `--control-icon` | `#59636E` | `#9198A1` | Its icon, and the icon of quiet icon buttons. Primer `control-iconColor-rest`. |
| `--button-primary-bg` | `#0C66E4` | `#0C66E4` | The primary button: the brand blue, not GitHub's green (see [Decisions](#15-decisions)). |
| `--button-primary-bg-hover` | `#0055CC` | `#1A6FEA` | Its hover. |
| `--button-primary-bg-active` | `#09326C` | `#0055CC` | Its pressed state. |
| `--button-primary-bg-disabled` | `#85B2F1` | `#0C3B7D` | A disabled primary button. |
| `--button-primary-border` | `#1F232826` | `#FFFFFF26` | Its translucent edge. Primer `borderColor-translucent`. |
| `--button-primary-fg` | `#FFFFFF` | `#FFFFFF` | Its label. |
| `--button-primary-fg-disabled` | `#FFFFFFCC` | `#FFFFFF66` | The label of a disabled primary button. |
| `--button-danger-fg` | `#D1242F` | `#FA5E55` | The label of a danger button at rest. Primer `button-danger-fgColor-rest`. |

### Text

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--text-primary` | `#1F2328` | `#F0F6FC` | Titles, values, body. Primer `fgColor-default`. |
| `--text-prose` | `#1F2328` | `#F0F6FC` | Long-form text in issues and comments. The same as primary, as on GitHub. |
| `--text-secondary` | `#59636E` | `#9198A1` | Kept for older rules: the muted ink. Primer has one secondary ink. |
| `--text-muted` | `#59636E` | `#9198A1` | Metadata, keys, placeholders, field and section headings, icons. Primer `fgColor-muted`. |
| `--text-disabled` | `#818B98` | `#656C76` | Disabled text. Primer `fgColor-disabled`. |
| `--text-selected` | `#1F2328` | `#F0F6FC` | The current item of a list or tab, set in 600: default ink, as GitHub marks it by weight. |

### Borders

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--border` | `#D1D9E0` | `#3D444D` | Boxes, cards, lanes, table rules, buttons. Primer `borderColor-default`. |
| `--border-subtle` | `#D1D9E0B3` | `#3D444DB3` | Rules inside a box or a menu, the header's hairlines. Primer `borderColor-muted`. |
| `--border-strong` | `#818B98` | `#656C76` | Checkboxes and radios; a card or tile under the pointer. Primer `borderColor-emphasis`. |
| `--border-input` | `#818B98` | `#656C76` | Text fields and the editor: `borderColor-emphasis`, not Primer's lighter field edge, so a field keeps a 3:1 boundary. |

### Accent and brand

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--accent` | `#0969DA` | `#4493F8` | Links, issue references, breadcrumb links. Primer `fgColor-accent`. |
| `--accent-hover` | `#0550AE` | `#79B8FF` | Kept for hovers that need a step; links themselves only underline. |
| `--accent-solid` | `#0969DA` | `#1F6FEB` | Checked boxes, the unread count, an included tag filter. Primer `bgColor-accent-emphasis`. |
| `--accent-solid-hover` | `#0860CA` | `#2A7AEF` | Their hover. Primer `control-checked-bgColor-hover`. |
| `--accent-surface` | `#DDF4FF` | `#388BFD1A` | Tint behind accent text that is not a selection: an included filter token, the hover of an issue reference. Primer `bgColor-accent-muted`. |
| `--accent-border` | `#54AEFF66` | `#388BFD66` | Edge of an accent tint. Primer `borderColor-accent-muted`. |
| `--accent-emphasis-border` | `#0969DA` | `#1F6FEB` | The edge of a selected card, a drop target and the selected row's bar. Primer `borderColor-accent-emphasis`. |
| `--on-accent` | `#FFFFFF` | `#FFFFFF` | Text and icons on a solid colour. Primer `fgColor-onEmphasis`. |
| `--focus-ring` | `#0969DA` | `#1F6FEB` | Focus outline, 2 px. Primer `focus-outlineColor`. |
| `--selection-bg` | `#0969DA33` | `#1F6FEBB3` | Selected text. Primer `selection-bgColor`. |
| `--selection-fg` | `#1F2328` | `#FFFFFF` | Its ink. |
| `--underline-nav-active` | `#FD8C73` | `#F78166` | The bar under the current tab. Primer `underlineNav-borderColor-active`. |
| `--nav-current-indicator` | `#0969DA` | `#1F6FEB` | The bar beside the current sidebar item. Primer `borderColor-accent-emphasis`. |
| `--brand-mark` | `#0C66E4` | `#0C66E4` | The logo tile in the sidebar. |
| `--brand-knot` | `#CCE0FF` | `#CCE0FF` | The knot on the tile. |
| `--brand-line` | `#0C66E4` | `#579DFF` | The mark in the logo lockup on the sign-in page: the logo's Blue, and Blue 400 on dark. |
| `--brand-wordmark` | `#172B4D` | `#F7F8F8` | The wordmark in the lockup, in the logo's own ink, as in the brand kit's logo files. |

The primary button is the brand blue `#0C66E4` under white text in both themes; GitHub's accent blue is for everything else that is blue.

### Semantic tones

Each tone has a text colour, an icon colour and a subtle surface; notices add an edge and state labels a fill. Labels, notices, lane rings and state icons use these and nothing else does.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--status-success` | `#1A7F37` | `#3FB950` | Open issues, positive messages, the Todo lane. Primer `success`/`open`. Text. |
| `--status-success-dot` | `#1F883D` | `#3FB950` | Icon, dot or lane ring. |
| `--status-success-surface` | `#DAFBE1` | `#2EA04326` | Subtle surface: a notice, a lane ring's fill. |
| `--status-success-emphasis` | `#1F883D` | `#238636` | Fill of a state label. |
| `--status-done` | `#8250DF` | `#AB7DF8` | Issues closed as completed, the Done lane, sub-issue progress. Primer `done`. Text. |
| `--status-done-dot` | `#8250DF` | `#AB7DF8` | Icon, dot or lane ring. |
| `--status-done-surface` | `#FBEFFF` | `#AB7DF826` | Subtle surface: a notice, a lane ring's fill. |
| `--status-done-border` | `#C297FF66` | `#AB7DF866` | Edge of a notice. |
| `--status-done-emphasis` | `#8250DF` | `#8957E5` | Fill of a state label. |
| `--status-warning` | `#9A6700` | `#D29922` | Warnings, the archived notice, the In progress lane. Primer `attention`. Text. |
| `--status-warning-dot` | `#BF8700` | `#D29922` | Icon, dot or lane ring. |
| `--status-warning-surface` | `#FFF8C5` | `#BB800926` | Subtle surface: a notice, a lane ring's fill. |
| `--status-warning-border` | `#D4A72C66` | `#BB800966` | Edge of a notice. |
| `--status-severe-dot` | `#BC4C00` | `#DB6D28` | High-priority lanes. Primer `severe`. Icon, dot or lane ring. |
| `--status-severe-surface` | `#FFF1E5` | `#DB6D281A` | Subtle surface: a notice, a lane ring's fill. |
| `--status-danger` | `#D1242F` | `#F85149` | Errors, overdue deadlines, excluded filters, urgent lanes. Primer `danger`. Text. |
| `--status-danger-dot` | `#CF222E` | `#F85149` | Icon, dot or lane ring. |
| `--status-danger-surface` | `#FFEBE9` | `#F851491A` | Subtle surface: a notice, a lane ring's fill. |
| `--status-danger-border` | `#FF818266` | `#F8514966` | Edge of a notice. |
| `--status-info` | `#0969DA` | `#4493F8` | Information notices, the In review lane. Primer `accent`. Text. |
| `--status-info-dot` | `#0969DA` | `#4493F8` | Icon, dot or lane ring. |
| `--status-info-surface` | `#DDF4FF` | `#388BFD1A` | Subtle surface: a notice, a lane ring's fill. |
| `--status-info-border` | `#54AEFF66` | `#388BFD66` | Edge of a notice. |
| `--status-neutral` | `#59636E` | `#9198A1` | Not planned, duplicate and draft issues; lanes without a tone. Primer `neutral`. Text. |
| `--status-neutral-dot` | `#818B98` | `#9198A1` | Icon, dot or lane ring. |
| `--status-neutral-surface` | `#818B981F` | `#656C7633` | Subtle surface: a notice, a lane ring's fill. |
| `--status-neutral-emphasis` | `#59636E` | `#656C76` | Fill of a state label. |

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--danger-solid` | `#CF222E` | `#DA3633` | A danger button under the pointer. Primer `bgColor-danger-emphasis`. |
| `--danger-solid-hover` | `#A40E26` | `#B62324` | Its pressed state. |
| `--on-danger` | `#FFFFFF` | `#FFFFFF` | Its label then. |

### Accent tones

Six fixed pairs from Primer's display colours, for avatars and project icons. Each person and each project takes one tone from a stable hash of its id (`avatarTone` in `src/components/ui/avatar.tsx`), so it keeps that colour everywhere. The tones carry no meaning and are never used for state. An element takes its tone from the `data-tone` attribute (0 to 5).

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--tone-blue-bg` | `#D1F0FF` | `#001A47` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-blue-fg` | `#005FCC` | `#4DA0FF` | Initials on it (Primer display colour, text). |
| `--tone-blue-icon` | `#005FCC` | `#4DA0FF` | Icon on it. |
| `--tone-teal-bg` | `#C7F5EF` | `#041F25` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-teal-fg` | `#106E75` | `#1CB0AB` | Initials on it (Primer display colour, text). |
| `--tone-teal-icon` | `#106E75` | `#1CB0AB` | Icon on it. |
| `--tone-green-bg` | `#CAF7CA` | `#122117` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-green-fg` | `#2B6E3F` | `#41B445` | Initials on it (Primer display colour, text). |
| `--tone-green-icon` | `#2B6E3F` | `#41B445` | Icon on it. |
| `--tone-lime-bg` | `#FFEC9E` | `#2E1A00` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-lime-fg` | `#805900` | `#D3910D` | Initials on it (Primer display colour, text). |
| `--tone-lime-icon` | `#805900` | `#D3910D` | Icon on it. |
| `--tone-orange-bg` | `#FFE7D1` | `#311708` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-orange-fg` | `#A24610` | `#ED8326` | Initials on it (Primer display colour, text). |
| `--tone-orange-icon` | `#A24610` | `#ED8326` | Icon on it. |
| `--tone-magenta-bg` | `#FFE5F1` | `#2D1524` | Avatar or project-icon fill (Primer display colour, muted). |
| `--tone-magenta-fg` | `#B12F79` | `#E57BB2` | Initials on it (Primer display colour, text). |
| `--tone-magenta-icon` | `#B12F79` | `#E57BB2` | Icon on it. |
| `--avatar-border` | `#1F232826` | `#FFFFFF26` | The hairline ring of an avatar. Primer `avatar-borderColor`. |

### Elevation, overlay and tooltip

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--elevation-raised` | `0 1px 1px 0 #1f23280a, 0 1px 2px 0 #1f232808` | `0 1px 1px 0 #01040999, 0 1px 3px 0 #01040999` | Cards: a resting shadow under their border. Primer `shadow-resting-small`. |
| `--elevation-overlay` | `0 0 0 1px #d1d9e080, 0 6px 12px -3px #25292e0a, 0 6px 18px 0 #25292e1f` | `0 0 0 1px #3d444d, 0 6px 12px -3px #01040966, 0 6px 18px 0 #01040966` | Menus, popovers, toasts, the selection bar. Primer `shadow-floating-small` with the overlay edge. |
| `--elevation-dialog` | `0 0 0 1px #d1d9e080, 0 40px 80px 0 #25292e3d` | `0 0 0 1px #3d444d, 0 24px 48px 0 #010409` | Dialogs, the search dialog, bottom sheets. Primer `shadow-floating-large`. |
| `--overlay` | `#1F232866` | `#010409A6` | The blanket behind a dialog. |
| `--control-shadow` | `0 1px 0 0 #1f23280a` | `0 0 0 0 transparent` | The resting shadow under a button. Primer `button-default-shadow-resting`. |
| `--input-shadow` | `inset 0 1px 0 0 #1f23280a` | `inset 0 1px 0 0 #0104093d` | The inset shadow of a text field. Primer `shadow-inset`. |
| `--tooltip-surface` | `#25292E` | `#3D444D` | Tooltip. Primer `tooltip-bgColor`. |
| `--tooltip-text` | `#FFFFFF` | `#FFFFFF` | Tooltip text. |
| `--tooltip-border` | `transparent` | `transparent` | A ring round the tooltip (none). |

### Other

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--highlight-bg` | `#FFF8C5` | `#D2992266` | A search match inside text. Primer `highlight-neutral-bgColor`. |
| `--chart-created` | `#1A7F37` | `#3FB950` | Statistics: created (opened). |
| `--chart-closed` | `#8250DF` | `#AB7DF8` | Statistics: closed. |
| `--chart-reopened` | `#BC4C00` | `#DB6D28` | Statistics: reopened. |
| `--scrollbar-thumb` | `#818B9866` | `#656C7680` | Scrollbar. |
| `--scrollbar-thumb-hover` | `#818B98A6` | `#656C76CC` | Scrollbar, hovered. |
| `--card-title-weight` | `500` | `500` | Weight of card titles. |

`--select-chevron` is the chevron of a `select`, an embedded image drawn in each theme's muted ink.

## 6. Typography

GitHub's **system font stacks**: `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif` for the interface (San Francisco on Apple systems, Segoe UI on Windows), and `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` for code. Nothing is downloaded.

| Token | Size / line | Weight | Used for |
| --- | --- | --- | --- |
| `--font-title-large` | 32 / 40 | 400 | The issue title on its page (24 / 32 in the side panel and on phones) |
| `--font-heading-large` | 20 / 28 | 600 | Page and collection titles, section headings on a page, empty states |
| `--font-heading-medium` | 16 / 24 | 600 | Dialog titles, small section headings, the compact empty state |
| `--font-heading-small` | 16 / 24 | 600 | Box headings, card headings |
| `--font-heading-xsmall` | 14 / 20 | 600 | Field labels, lane names, table headers, sub-headings |
| `--font-heading-xxsmall` | 12 / 18 | 600 | Section labels in the sidebar, menus and the issue sidebar |
| `--font-ui` | 14 / 20 | 500 | Buttons and controls |
| `--font-body` | 14 / 20 | 400 | Body, navigation, table cells, card titles (in 500) |
| `--font-body-small` | 12 / 18 | 400 | Keys, counts, dates, help text |
| `--font-sans`, `--font-mono` | | | The two stacks |

- **Prose** follows GitHub's markdown: 14 px at 1.5, headings in 600 at 2, 1.5 and 1.25 em, with a hairline under H1 and H2, and code at 85 % of the text size.
- **Keys** (`!685`) are 12 / 18 in muted ink beside other metadata, and the issue title's key is in muted ink at weight 300.
- Numbers that line up (counts, ranks, dates) use tabular figures.
- Everything is sentence case.

## 7. Spacing

The scale is Primer's: 2, 4, 6, 8, 12, 16, 20, 24, 32, 40 and 48 px. Stylesheets write these values directly.

Rules of thumb: 4 between a label and its pill or between tags; 8 between cards, between buttons in a row and between an icon and its label; 16 inside boxes and comments, between the fields of a form and for a collection's gutters; 24 for page gutters and between boxes.

## 8. Shape

| Token | Radius | Used for |
| --- | --- | --- |
| `--radius-xs` | 3 px | Checkboxes |
| `--radius-sm` | 6 px | Buttons, fields, navigation rows, menu items, tooltips, notices |
| `--radius-md` | 6 px | Cards |
| `--radius-lg` | 6 px | Boxes, lanes, comments, the list, the editor |
| `--radius-xl` | 12 px | Menus, popovers, dialogs, the search dialog, toasts, the top of a bottom sheet |
| `--radius-full` | pill | Labels, counters, filter tokens, state labels, the rank, progress bars. Avatars are circles. |

Control heights: `--control-height` is 32 px, `--control-height-compact` 28 px (Primer's small) and `--control-height-xsmall` 24 px.

## 9. Elevation

| Level | Surface and edge | Used for |
| --- | --- | --- |
| Inset | `--surface-inset` with a border | Board lanes and the dependency canvas: wells that hold cards |
| Page | `--surface-page` | The page; boxes on it have the same fill and a border |
| Muted | `--surface-subtle` | Box headers, code, hovered rows |
| Card | `--surface-card` with a border and `--elevation-raised` | Things that move or open: board, project, view and canvas cards |
| Overlay | `--surface-overlay` with `--elevation-overlay` | Menus, popovers, toasts, the selection bar |
| Dialog | `--surface-overlay` with `--elevation-dialog` | Dialogs, the search dialog, bottom sheets |

In light, lanes are a muted well under white cards, as in GitHub Projects. In dark the well goes darker than the page (`#010409`) and cards go lighter (`#151B23`). A static box (a settings section, a comment, the notification list) has a border and no shadow.

## 10. Iconography

- **Lucide.** 16 px in controls and navigation, 14 px in small controls, 12 px inside 20 px pills. Kebab menus use the horizontal **⋯**, as on GitHub.
- **Issue states** have their own icons, drawn on a 16 px grid in `src/components/issue-state-icon.tsx`: a ring with a dot (open), a ring with a tick (closed as completed), a ring with a slash (not planned or duplicate) and a dashed ring (draft).
- Icons take the muted ink in navigation and controls. An icon never carries meaning alone: it has a label or an accessible name.
- Emoji in project names are the users' content and are left as they are.

## 11. Components

Sizes are in px. Focus is always the same: a 2 px outline in `--focus-ring`, inset on buttons, rows and menu items (`outline-offset: -2px`), and 2 px outside checkboxes, radios and links in running text. Text fields and the editor turn their border to the ring colour and add the outline on it.

### Button

`.btn` with `.btn-primary`, `.btn-secondary` (the default), `.btn-ghost` (invisible) or `.btn-danger`; `.is-compact` for the small size. In React, `Button` from `src/components/ui/primitives.tsx` with `variant`.

- 32 tall, 12 side padding, 8 between icon and label, radius 6, 14/20 at 500, 1 px border. Small: 28 tall, 8 padding, 4 gap, 12/18.
- Default: `--control-bg` with a `--control-border` edge and `--control-shadow`, label in `--control-fg`, icons in `--control-icon`. Hover `--control-bg-hover`, pressed `--control-bg-active`.
- Primary: the brand blue with a translucent edge and a white label; hover and pressed step darker. One a view.
- Invisible: transparent, default ink, muted icons; hover `--surface-hover`, pressed `--surface-active`.
- Danger: a default button with red text that turns solid red with a white label under the pointer. Only for the button that confirms something that cannot be undone: deleting issues, a comment, a view or a lane, revoking an API key.
- Disabled: `--fill-disabled`, a quiet edge and disabled ink; a disabled primary button is a pale blue with a translucent label.
- Split button: two default buttons joined; the second holds the chevron.

### Icon button

`.icon-button`, `.is-compact`. 32 × 32 (28 × 28 small), radius 6, `--control-icon`; hover `--surface-hover` and default ink; pressed `--surface-active`. It always has an accessible name and a tooltip.

### Link

A link in running text, or beside a heading, has the class `.link`: `--accent`, underlined on hover. Links inside rendered Markdown and breadcrumbs are accent too, underlined in prose. A link that is the whole of a row or a card keeps the text colour; card and row titles turn accent under the pointer.

### Text field, text area

32 tall, padding 5 × 12, radius 6, `--surface-input`, 1 px `--border-input`, `--input-shadow`, 14/20. Placeholder in muted ink. Focus: the border turns `--focus-ring` and a 2 px outline in the same colour sits on it. Disabled: `--fill-disabled`, a border, disabled ink. Read-only: `--surface-subtle`. The label sits 8 above, 14/20 at 600 in default ink. A search field has its icon 8 from the left and a clear button on the right. On phones and touch devices fields are 16 px, so that iOS does not zoom the page on focus.

### Select

A text field with a 16 px chevron (`--select-chevron`). Toolbar selects (filters and sort on the projects page) look like default buttons.

### Checkbox and radio

16 × 16, radius 3 (round for a radio), 1 px `--border-strong`, `--surface-input`. Hover: a darker edge. Checked: `--accent-solid` with a white tick; indeterminate: a white dash; checked and hovered: `--accent-solid-hover`. Disabled at half opacity. They are drawn by the stylesheet so both themes match; in forced-colours mode the native control returns. A checkbox with its label is `.checkbox-label`: 8 between box and text, 14/20.

### Form

- `.form-stack` stacks fields 16 apart. A `fieldset` that is a `.form-stack` groups fields under a `legend` (14/20 at 600).
- Help text under a field or a group is 14/20 in muted ink (`p.muted`), or 12/18 where it belongs to one control (`.settings-help`).
- `.form-actions` holds the buttons. **In a dialog** they close it: at the bottom right, 8 apart, with the primary last, in a footer under a hairline. **On a page** they sit under the fields at the left, with the primary first. The order in the markup is the order on screen.

### Tabs and segmented control

- **Tabs** (`.page-tabs`) switch the view of a page (List, Board): GitHub's UnderlineNav. 48 px tall; each tab is 32 tall with 8 side padding, radius 6, 14/20 in default ink with a muted icon, and `--fill-neutral` on hover. The current tab is set in 600 over a 2 px `--underline-nav-active` bar that covers the header's bottom line.
- **Segmented control** (`.view-toggle`) switches a filter or a layout inside a page (Active and Archived, Cards and Table). A 32 px `--segment-track` with radius 6; segments are 14/20 at 400; the chosen one is a `--segment-selected-bg` knob with a `--segment-selected-border` edge, set in 600. The small form, 28 tall with 12/18 text, is used for All and Unread in notifications, for Write, Markdown and Preview in the editor, and for the page size in the Display menu.
- **Switch** (AND or OR between filters). A 28 × 16 pill in `--border-strong` with a 12 px knob in the page colour. It chooses between two labelled values, so neither position is "on".

### Filter token

`.filter-chip`, Primer's Token. A 24 px pill in `--fill-neutral` with a `--border-subtle` edge, the label 12/18 at 500 (underlined on hover), and a 16 px round remove button. A tag filter that includes takes `--accent-surface` with an accent edge and text; one that excludes takes the danger tint. "Filter" and "Clear" are small invisible buttons. The filter editor is a 340 px popover on the overlay surface.

### State label (issue state)

`.state-badge`, Primer's StateLabel: a pill in the state's fill with its icon and a white label in 600.

| State | Fill | Icon | Label |
| --- | --- | --- | --- |
| Open | `--status-success-emphasis` | Ring with a dot | Open |
| Closed as completed | `--status-done-emphasis` | Ring with a tick | Closed |
| Closed as not planned | `--status-neutral-emphasis` | Ring with a slash | Not planned |
| Closed as duplicate | `--status-neutral-emphasis` | Ring with a slash | Duplicate |
| Draft | `--status-neutral-emphasis` | Dashed ring | Draft |

- Small: 24 tall, 8 side padding, 12/16, 14 px icon (side panel, previews, the canvas). Medium: 32 tall, 12 side padding, 14/16, 16 px icon (the issue page).
- As a control (`.state-badge-action`) the Open label gains a chevron and opens the close menu; a closed label reopens the issue. Both lighten under the pointer.
- **Inline** (`.is-inline`), for the State column of a table: the coloured icon and the state in words in default ink.
- **Icon** alone, with the state as its accessible name: on board cards, before titles in lists, in relation lists, previews, search and the close menu. Icons take `--status-success`, `--status-done` and `--status-neutral`.

### Tag, counter, deadline, key, rank

- **Tag** (`.tag`): Primer's Label. 20 tall, 7 side padding, 1 px `--border`, radius full, 12/18 at 500 in default ink, at most 160 wide with an ellipsis. A clickable tag shows a darker edge and the hover tint; included is solid accent with a white 600 label; excluded is the danger tint, struck through.
- **External link chip** (`.external-link`): an outlined chip that links to a pull request or another tool; a pill on cards and rows. The tone of its state colours only the icon and the status text.
- **Counter** (`.count`): a pill 18 tall, at least 20 wide, `--fill-neutral`, 12/18 at 500 with tabular figures. The unread count in the sidebar is solid accent.
- **Deadline** (`.deadline-badge`): a Label; overdue takes the danger edge and text.
- **Key** (`.issue-number`): 12/18 in muted ink; 14/20 in the table; 14/20 at 600 in the issue header.
- **Rank** (`.issue-vote`): up and down arrows round the count, 24 tall; once the rank is not zero it is a pill with a `--border` edge on `--surface-subtle`, like a reaction.
- **Keyboard hint** (`kbd`): 11/16, 4 side padding, radius 6, a 1 px inner line.

### Avatar

`Avatar` and `AvatarStack` in `src/components/ui/avatar.tsx`; class `.avatar`. A circle with the initial at 600 and a 1 px `--avatar-border` ring: 20 (`.small`: cards, cells, comment headers in narrow columns), 24 (the default: navigation, lists of people), 40 (`.large`: beside comments). The fill is one of the six accent tones; an unknown user is neutral. A stack overlaps its avatars by 4 px, each ringed in the colour of the surface under it (`--avatar-ring`), and ends in a neutral "+N" when there are more than it shows.

### Sidebar item

`.nav-item`, GitHub's NavList item. A 32 px row, 8 side padding, 8 between icon and label, radius 6, 14/20 in default ink, the icon in muted ink. Hover: `--surface-hover`. Current: `--surface-current`, the label in 600, and a 4 × 24 bar in `--nav-current-indicator` 8 px to the left of the row. Section labels are 12/18 at 600 in muted ink with a count on the right. A project row shows its menu on hover, inside the row at the right.

### Page header and breadcrumbs

`.workspace-header-bar` on collections, `.page-heading` elsewhere. Breadcrumbs (`.breadcrumbs`) are 14/20: links in accent, "/" separators in muted ink, the current page in default ink at 600. A project page shows "Projects"; an issue shows "Projects / project / key".

### Board column

`.board-column`, a GitHub Projects column. `--surface-inset`, 1 px `--border`, radius 6, 8 side and bottom padding. The header is a 48 px row: the lane's status ring, the name (14/20 at 600), a counter, then the add and **⋯** icon buttons. On hover the ring gives way to a select-all checkbox. An empty lane shows one muted line. While a lane is dragged, the target takes the selected tint and a 3 px accent edge.

The **status ring** (`.lane-dot`) is a 14 px circle: a 2 px ring in the tone's `-dot` colour over its surface. By the lane's value, then its name: Todo green, In progress yellow, In review blue, Done and Merged purple, High orange, Urgent and P0 red, Backlog and others grey.

### Board card

`.board-card`, a GitHub Projects card. `--surface-card`, 1 px `--border`, radius 6, `--elevation-raised`.

1. **Top row** (`.board-card-toolbar`, 32 tall): the state icon and the key on the left; the card's **actions** on the right, the drag handle and the **⋯** menu (28 × 28). The actions appear when the card is pointed at or holds focus, and always on touch screens; the select checkbox then takes the place of the state icon, so nothing moves.
2. **Title**, 14/20 at 500, 12 from the edges; accent under the pointer.
3. **Tags**, 4 apart, 8 below the title. Then the dependency bar if the issue has one: 8 tall, rounded, filled in the done colour.
4. **Bottom row** (`.board-card-footer`, 24 tall): the comment count, then on the right the rank and the people tagged on the issue (up to three avatars, then "+N"; nothing when nobody is tagged).

States: hover `--surface-card-hover` with the actions shown; a focus ring on the whole card; open in the side panel, an accent edge doubled by a 1 px ring; bulk-selected, the selected tint over the card with an accent edge and a ticked box; closed, the title in muted ink and the closed state's icon; dragging, 45 % opacity. Related issues are grouped in a `--fill-neutral` frame (radius 6) with a 12/18 heading.

### List (table row)

`.issue-table`, inside `.issue-table-scroll`: a box with a 1 px `--border` and radius 6. The header row is 40 tall on `--surface-subtle`, with 14/20 headers at 600 in muted ink and a sort icon, over a 1 px rule. Cells are 14/20 with 8 × 12 padding and `--border-subtle` rules. The whole row is the link; the title is 14/20 at 600 and turns accent under the pointer, and it leads with the issue's state icon unless the State column is shown. A person in a cell is a 20 px avatar with the name; several people are an avatar stack, so every row keeps one height. States: hover `--surface-subtle`; open in the side panel, the selected tint with a 2 px accent bar at the left; bulk-selected, the selected tint and a ticked box.

### Selection bar

`.bulk-command-dock`. When issues are selected, a bar floats 20 px above the bottom, centred in the collection: between the navigation and the window's edge, or the issue panel while it is open. In a collection narrower than the bar, the bar starts 16 px inside the collection and runs over the panel's edge, never the navigation. With the navigation closed the bar keeps 64 px from the window's edges, clear of the button that reopens the navigation. Overlay surface, radius 12, the count with a clear button, then small invisible actions and a More menu. In a dialog it stays inside the dialog; on phones it spans the width.

### Issue page and sidebar

- **Header.** Back button, breadcrumbs ending in the key, and Edit, Share and the menu on the right.
- **Title block.** The title at 32/40 in 400 with the key after it in muted ink at 300; then the state label (medium) beside a 14/20 line in muted ink: who opened the issue and when, who closed it and when, the duplicate it points to, and the number of comments, with names in default ink at 600. A hairline closes the block. The title is the issue's derived title; when the body opens with that heading, the description below leaves the heading out.
- **Description.** The first box of the timeline: a 40 px avatar, 16 px away, beside a box (1 px `--border`, radius 6) whose 40 px header on `--surface-subtle` names the author, with the description below at 16 px padding. An empty description reads "No description provided." in muted italics. While editing, the editor takes the box's place.
- **Sidebar** (from 1100 px). 296 px wide, 32 from the main column, and it stays in view. Each field is a section: a 12/18 heading at 600 in muted ink over its value, 16 of space and a `--border-subtle` hairline under it: Project, Board lane, Deadline, Rank, Tags, Tagged and Updated. Pickers read as values and take `--surface-hover` under the pointer.
- **Strip** (narrower windows, phones and the board's side panel). Project, Board lane and Deadline as small default buttons with a leading icon and a chevron, under the title block.
- **Prose.** GitHub's markdown: 14 px at 1.5, paragraphs 16 apart; headings in 600 at 2, 1.5 and 1.25 em, H1 and H2 over a hairline; inline code in the monospace stack at 85 % on `--fill-neutral`; code blocks at 16 padding on `--surface-subtle`; tables in a grid of 1 px rules with every other row on `--surface-subtle`; block quotes behind a 0.25 em rule in muted ink; links accent and underlined; mentions in default ink at 600; hashtags neutral chips; issue references accent, tinted on hover.
- **Relations** (Depends on, Blocks, Referenced by). Bordered boxes with a 14/20 heading and a count, small invisible actions on the right, then rows with a checkbox, the state icon, the key and the title, separated by `--border-subtle` rules.

### Comments and timeline

`.comment`. Each comment is a box like the description's: the 40 px avatar beside it, a 40 px muted header with the author at 600, "commented on" and the date in muted ink, and Edit and Delete as small icon buttons at the right of the header; the body at 16 px padding. Comments are 16 apart, joined by a 2 px `--border-subtle` line 16 px inside the boxes' left edge. The composer closes the discussion under a 2 px `--border` rule: the reader's avatar beside the editor, then the close control and **Post comment** at the right. In narrow columns (the side panel, phones) the big avatars give way to 20 px avatars inside the headers.

### Editor

`.rich-editor`, GitHub's comment box. A field with a 1 px `--border-input` edge and radius 6, and the field's focus. Its 44 px header on `--surface-subtle` holds the Write, Markdown and Preview segments and, on the right, attach and (when editing an issue) Discard and Save. The toolbar under it is a row of 28 × 28 icon buttons. The Markdown source is set in the monospace stack at 14/22. Completion menus for `@`, `#` and `!` are overlay menus at the caret.

### Menu

`.dropdown-menu`, `.action-menu`, `.board-actions-menu`. `--surface-overlay`, radius 12, `--elevation-overlay`, 8 padding. Items are 32 tall with 6 × 8 padding, radius 6, 2 apart, 14/20, a 16 px icon in muted ink. Highlighted: `--surface-hover`. The chosen option of a picker is set in 600 or carries a check. Disabled: disabled ink. Destructive: danger ink, and the danger tint when highlighted. Group labels are 12/18 at 600 in muted ink; separators are 1 px `--border-subtle` across the full width. On touch devices items are 44 tall.

### Dialog

`.dialog-content`; in React, `Modal` from `src/components/ui/primitives.tsx`. `--surface-overlay`, radius 12, `--elevation-dialog`, up to 640 wide. The title row is the header: 16/24 at 600, 16 padding, a `--border-subtle` hairline under it and a close icon button at the top right. The description and the form follow at 16 padding, and the closing buttons form a footer at the bottom right under a hairline. The blanket is `--overlay`, flat. On phones the create-issue dialog fills the screen.

### Bottom sheet

`.sheet-content`. On phones, Filters and Display open from the bottom: overlay surface, 12 px radius on the top corners, `--elevation-dialog`, a grabber, a 16/24 title with a close button over a hairline, then the content. At most 82 % of the screen's height.

### Popovers

Share, the project and lane pickers, the filter editor, the Display menu, the notification list, the close menu and the issue preview are popovers: `--surface-overlay`, radius 12, `--elevation-overlay`, 16 padding (8 where the content is a list of options), no border.

### Search dialog

`.global-search`. 680 wide near the top of the window, overlay surface, radius 12, `--elevation-dialog`. The field is a 48 px row without a border of its own, 16 px text. Results are grouped under 12/18 labels; a result is the state icon, the title (14/20 at 500), the key and project at the right, and up to two lines of the match in 12/18. The highlighted result is `--surface-hover`; matched words are marked with `--highlight-bg`.

### Notifications

`.notifications-list`, in a 400 px popover beside the sidebar and in a box on its own page, whose toolbar is the box's muted header. A row is a 24 px avatar, a sentence with the actor's name at 500 (600 while unread), the issue's title, up to two lines of the comment in 12/18, and the age. An unread row has an 8 px accent dot at the left. Rows highlight on hover and show a button to mark them read or unread. All and Unread are a small segmented control.

### Tooltip

`.styled-tooltip`. `--tooltip-surface`, 12/18 text in `--tooltip-text`, centred, 4 × 8 padding, radius 6, at most 250 wide, no arrow.

### Toast

`.notification`. `--surface-overlay`, radius 12, `--elevation-overlay`, 380 wide at the bottom right. An 18 px icon in the success or danger tone, the message at 14/20, an optional small action below, a 24 px dismiss button.

### Empty state

`.empty-state`, GitHub's Blankslate. Centred: a muted icon, a 20/28 heading at 600 (16/24 in the compact form used inside a page), one or two lines of 14/20 in muted ink (at most 480 wide), then a button.

### Notices

`.read-only-note` (information), `.archived-notice` (warning), `.error` (danger): GitHub's Flash. The tone's subtle surface with a 1 px edge in the tone (`--status-*-border`), radius 6, 16 padding, 14/20 text in default ink, and the icon in the tone's text colour.

### Section panel

`.settings-card`, `.workspace-card`, `.access-panel`: a Primer Box. `--surface-panel`, 1 px `--border`, radius 6, 16 padding, 24 between panels. The heading is 16/24 at 600 with an optional icon in muted ink; a description follows in 14/20 muted ink; sub-headings are 14/20 at 600. Lists inside a panel (members, editors, invitations, keys) are rows separated by `--border-subtle`, without boxes of their own. An aside beside a form (`.recovery-note`) is a `--surface-subtle` box with an icon, a short title and a paragraph.

A person in such a list (`.people-row`) is a checkbox, a 24 px avatar, the name (14/20 at 500) over the email and details (12/18, muted), and a link to their page at the right.

### Projects and views

Project and view cards are bordered boxes on `--surface-card` (radius 6) whose names are accent links, 16/24 at 600, underlined when the card is pointed at; the border darkens to `--border-strong`. The projects table sits in a bordered box with a muted header row; its names are accent at 600.

### Statistics

The page is built from bordered boxes. A metric is a label (14/20 at 600 in muted ink), a 32/40 figure and a 12/18 note, with a 32 px icon tile in one of three accents (accent, success, warning). Section headings are 20/28 over a hairline. Charts draw their series in `--chart-created` (green), `--chart-closed` (purple) and `--chart-reopened` (orange), with gridlines in `--border`.

### Dependency canvas

`.canvas-surface` is a bordered `--surface-inset` well with a dotted ground. Issue cards on it are bordered like board cards (radius 6) with a small state label; a selected card has an accent edge; a completed prerequisite is tinted with the done surface. Arrows are in muted ink and turn accent when active.

### Sign-in

`.auth-layout`, GitHub's sign-in. The logo over a 24/32 title at 300, a line of muted text, then a 340 px box with a hairline edge holding the fields and a full-width primary button. In light the page is `--surface-subtle` and the box white; in dark the page is the page colour and the box `--surface-subtle`. On phones the box is the page.

## 12. Dark mode

Dark is Primer's dark default theme:

- **Surfaces.** The page and sidebar `#0D1117`; box headers, code and hovered rows `#151B23`; lanes and the canvas go darker, `#010409`; cards and overlays go lighter, `#151B23`, with a `#3D444D` ring.
- **Borders** are `#3D444D`, and neutral fills are a translucent grey, so one token is right on every layer.
- **Ink** is `#F0F6FC` for text and `#9198A1` for metadata.
- **Accent.** Links `#4493F8`; focus, checked boxes and selection `#1F6FEB`; a selection is tinted with that blue at 10 %.
- **State and tones** are Primer's lifted dark values: open `#3FB950` on a `#238636` fill, closed as completed `#AB7DF8` on `#8957E5`, grey `#9198A1` on `#656C76`.
- **Buttons.** Default buttons are `#212830` with a `#3D444D` edge and no shadow; the primary button keeps the brand blue `#0C66E4` under white text.
- **Text fields** keep a 3:1 boundary with `#656C76`.
- Structure, sizes and spacing do not change between themes.

The theme is the `data-theme` attribute on the root element. `public/theme.js` sets it before the first paint from the saved choice (System, Light or Dark), and the Appearance menu changes it.

## 13. Accessibility

Contrast ratios (WCAG 2.2: 4.5:1 for text, 3:1 for the boundaries of controls and for large text), computed from the token values with translucent colours laid over the surface they sit on, and rounded down:

| Pair | Light | Dark |
| --- | --- | --- |
| Primary text on the page / a lane / a card | 15.7 / 14.8 / 15.7 | 17.3 / 18.8 / 15.9 |
| Muted text on the page / a lane / a card | 6.1 / 5.7 / 6.1 | 6.4 / 7.0 / 5.9 |
| Muted text on a hovered row / a box header | 5.7 / 5.7 | 5.9 / 5.9 |
| Muted text on a selected row | 5.3 | 5.7 |
| Placeholder in a text field | 6.1 | 6.4 |
| Link on the page / in a menu | 5.1 / 5.1 | 6.1 / 5.5 |
| White on the primary button: rest / hover / pressed | 5.2 / 6.6 / 12.4 | 5.2 / 4.6 / 6.6 |
| Button text on a default button | 13.7 | 13.6 |
| Danger text on a danger button / white on its hover | 4.9 / 5.3 | 4.8 / 4.6 |
| White on the state labels: Open / Closed / Not planned | 4.5 / 5.0 / 6.1 | 4.6 / 4.6 / 5.3 |
| State icons on a card: open / completed / not planned | 5.0 / 5.0 / 6.1 | 6.8 / 5.7 / 5.9 |
| Tag text on the page / a card | 15.7 / 15.7 | 17.3 / 15.9 |
| Counter text on its fill | 13.9 | 14.4 |
| Text on an error, a warning and an information notice | 13.7 / 14.6 / 13.8 | 15.7 / 14.6 / 15.4 |
| Text on a search match, in the search dialog | 14.6 | 7.4 |
| Avatar initials on the six tones | 4.9 to 5.3 | 6.1 to 6.3 |
| Tooltip text | 14.6 | 9.8 |
| Focus ring against the page | 5.1 | 4.0 |
| Checkbox and radio boundary against the page | 3.4 | 3.5 |
| Text field boundary against the page | 3.4 | 3.5 |
| Current-tab underline against the page | 2.2 | 7.4 |

- **Focus** is visible on every interactive element: a 2 px ring, inside controls and rows, outside checkboxes and links in text, or the field's own focus border and outline.
- **The current tab's coral bar** is 2.2:1 against the white page, so it is not the only signal: the current tab is also set in 600.
- **Colour is never the only signal.** State labels say the state in words and every state icon has its own shape; an excluded tag is struck through; the selected row has a bar; the current sidebar item and tab are set in 600; an unread notification is also set in a heavier weight.
- **Targets.** 32 px controls; 28 and 24 px in dense rows, which meet the 24 px minimum; 44 px menu items on touch devices.
- **Order.** Where buttons are laid out primary first, they are in that order in the markup too, so the tab order follows the eye. A board card's actions come before its title in the markup, as they do on screen.
- Reduced-motion and forced-colours preferences are respected, the board and the table can be used from the keyboard, and the page starts with a skip link.

## 14. Working with the system

- **Use a token for every colour.** Component stylesheets hold no colour values of their own. A new colour is a new role: add it to both themes in `src/theme.css`, with the Primer token it comes from, and to the tables above. Do not add a token for a single use that an existing role covers.
- **Stay on the scales.** Type sizes, spacing, radii and control heights come from sections 6 to 8.
- **Pick the surface by what the thing is.** A well for what holds cards, a bordered card for what moves or opens, an overlay for what floats, a bordered box for a static section.
- **Reuse the shared classes** in section 11 before writing new rules. Tailwind is still imported, but only two of its utilities are used, `sr-only` and `animate-spin`; new markup uses the classes of this system, not utility classes.
- **Check both themes**, at a desktop width, beside an open issue panel and on a phone. Most surfaces change with the tokens alone; a rule that needs a different value per theme takes it from a token.
- **The brand kit** (`brand/`) has its own tokens for the logo files, the icons and the social cards. The logo and the brand blue are unchanged by this system.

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

Decided by the project's owner on 10 December 2026, when the interface moved from the Atlassian and Linear look to GitHub's:

1. The interface takes its look from GitHub, in both themes: Primer's values and GitHub's conventions.
2. Primary buttons keep the brand blue, `#0C66E4`, rather than GitHub's green.
3. Issue states follow GitHub: green for open, purple for closed as completed, grey for not planned, duplicate and draft, in labels with an icon. This replaces the neutral, icon-less lozenges and the "no violet" rule of 9 December.
4. The interface is set in GitHub's system font stacks; Inter and JetBrains Mono are no longer bundled with the app.
5. Dark mode follows GitHub's dark theme.
6. Navigation stays in the left sidebar, styled as GitHub's side navigation.
7. Tags are neutral outlined labels; they have no colour of their own.
8. A board card's actions (select, drag, menu) sit at the top of the card, not in its footer. The rank stays in the footer.
9. The brand kit takes the same look: its design-language sheet and social cards are drawn after GitHub, and its ink and dark background are GitHub's. The logo keeps its colours, in the kit and in the app.

Decided by the project's owner on 11 December 2026: a collection keeps the compact spacing it had beside the issue panel (16 px gutters, 12 px above the header) whether or not the panel is open, and the selection bar sits between the navigation and the panel.

Still in force from 9 December 2026: the logo is blue; a board card shows the people tagged on the issue (up to three avatars, then a count), not its author; text fields meet 3:1 against the page (now in both themes); the base size is 14 px; Tailwind stays for now.

Settled while building it:

- The title stands above the issue, as on GitHub, so the description box leaves out the heading the title came from; editing shows the whole body, heading included.
- A card's checkbox takes the place of its state icon on hover, so the top row never shifts.
- The list shows the state icon before each title unless its State column is shown, which then says the state with its icon and in words.
- Lane rings take GitHub Projects' defaults by name: Todo green, In progress yellow, Done purple.
- The danger button is GitHub's: red text that turns solid red under the pointer.
- Comment actions (Edit, Delete) are small icon buttons in the comment's header.
- Sub-issue progress is drawn in the done colour, as GitHub draws it.
