# Threadline design system

How the Threadline web app looks, and why: its tokens, its type and spacing, and every shared component with its states. Light mode follows the Atlassian Design System (ADS), the look of Jira. Dark mode follows Linear: near-black neutral layers rather than an inverted light theme. The brand colour is Atlassian blue in both.

| What | Where |
| --- | --- |
| Tokens for both themes: colour, type, radii, elevation | `src/theme.css` |
| Base rules and shared components: buttons, fields, navigation, page header, board, list, dialogs, panels | `src/styles.css` |
| The rules of one component or page | the `.css` file beside it in `src/components/` and `src/pages/` |
| The logo, the icons and the brand colours outside the app | `brand/`, described in [`brand/README.md`](https://github.com/ricsam/threadline/blob/main/brand/README.md) |

The values in the tables below are those of `src/theme.css`, which is the source of truth: a value changed there is changed here in the same commit.

Contents: [Goals](#1-goals-and-non-goals) · [References](#2-references) · [Principles](#3-principles) · [Layout](#4-layout-and-shell) · [Colour](#5-colour) · [Typography](#6-typography) · [Spacing](#7-spacing) · [Shape](#8-shape) · [Elevation](#9-elevation) · [Icons](#10-iconography) · [Components](#11-components) · [Dark mode](#12-dark-mode) · [Accessibility](#13-accessibility) · [Working with the system](#14-working-with-the-system) · [Decisions](#15-decisions)

## 1. Goals and non-goals

Goals

- A clean interface that looks like a tracker people already know: Jira in light mode.
- A dark mode with the polish of Linear: near-black neutral layers, not an inverted light theme.
- Fewer borders. Hierarchy comes from surface, weight and colour instead of an outline around everything.
- One token file that both themes and every component draw from.
- Familiar controls, used the same way on every page.

Non-goals

- No visual theme of its own: no tinted grounds, no coloured rail, no dyed lanes, no decorative marks, no display typeface. The line, thread and knot of the logo belong to the logo and are not drawn into the interface.
- No Atlassian or Linear code or assets. Only their published token values and conventions are used.

## 2. References

### Atlassian Design System and Jira (light mode)

Taken, with exact values from `@atlaskit/tokens`:

- **Elevation model.** Surface `#FFFFFF`, sunken `#F7F8F9` for board lanes, raised cards with the two-part shadow `0 1px 1px #091E4240, 0 0 1px #091E424F` instead of an outline, and an overlay shadow for anything that floats.
- **Neutrals.** Text `#172B4D`, subtle `#44546F`, subtlest `#626F86`; neutral fills as alpha of `#091E42` (6, 14 and 31 %); border `#091E4224`; input border `#8590A2`.
- **Brand.** Blue in the brand roles: `#0C66E4` for the primary button, links and selected text, `#0055CC` on hover, `#09326C` pressed, `#E9F2FF` behind a selection (`#CCE0FF` on hover), `#388BFF` for the focus ring.
- **Semantic colours.** Success, warning, danger and information, each as text, icon and subtle background.
- **Component conventions.** A filled neutral default button, a solid brand primary, subtle buttons; white fields with a 2 px focus; lozenges for status; tabs with a 2 px underline; breadcrumbs above a 24 px title; a Details panel beside the issue; a sunken column with raised cards on the board.
- **Scales.** Type 24/28, 20/24, 16/20, 14/20, 12/16; spacing from 2 to 48 on an 8 px grid; radii 2, 4, 6, 8, 12.

The colour values are the generation ADS shipped through 2024 (`@atlaskit/tokens` 2.0.0), which is the Jira most people picture. The current package has moved to charcoal neutrals (`#292A2E`) and a different blue (`#1868DB`). The 2024 values were chosen: the blue-grey ink is what makes a screen read as Jira. The type, spacing and radius scales are the same in both generations.

### Linear (dark mode)

Taken, with values from the public stylesheet of linear.app:

- **Layers.** `#08090A` (level 0), `#0F1011` (level 1), `#141516` (level 2), `#1C1C1F` for raised and floating surfaces. Each step is small; depth comes from the step plus a hairline.
- **Ink.** `#F7F8F8` primary, `#D0D6E0` for long text, `#8A8F98` for metadata, `#62666D` disabled.
- **Borders as translucent white**, so one value holds on every layer.
- **Restraint with colour.** The brand colour appears on the primary button, links, the focus ring, checked boxes and whatever is selected. Nothing else is coloured except state.

### Not taken

- From Atlassian: the fonts (Atlassian Sans, Charlie), the top navigation bar, the uppercase lozenges of older Jira, the ADS dark theme, the ADS icon set, and the "discovery" purple (the interface has no violet).
- From Linear: its indigo, its light theme, the inset content panel, the 13 px base size.

## 3. Principles

1. **Surface, not outline.** A thing is separated by the surface it sits on or by a shadow. Borders are for text fields, checkboxes, rules between rows, and static panels.
2. **One brand colour, for action and selection.** The primary button, links, focus, checked boxes, the selected item. Never decoration.
3. **Hierarchy by weight and ink.** 600 for headings, 500 for controls and navigation, 400 for content; three levels of ink. Size changes only on the type scale.
4. **An 8 px grid.** Controls are 32 px tall, 24 px in dense rows. Insets are 4, 8, 12, 16 or 24.
5. **Familiar controls only.** Buttons, fields, tabs, menus and tables that work the way they do everywhere else.
6. **State is said, not only coloured.** A lozenge names its state, an excluded tag is struck through, a selected row has a bar as well as a tint.
7. **One structure, two themes.** Dark changes surfaces and ink. Sizes, spacing and layout are identical.

## 4. Layout and shell

- **Sidebar.** 240 px wide (208 px in windows up to 1150 px), resizable from 200 to 420 px. It has the page colour in light, with a hairline on the right, and is one level darker than the page in dark. From the top: logo and name, workspace switcher, search, New issue, the main destinations, the project list, settings, the account menu. Rows are 32 px. Below 768 px it is a 260 px drawer that opens over the page.
- **Collection header** (a project, All issues, a saved view). 16 px above, 24 px gutters. The parent as a breadcrumb (14/20, muted), then the title at 24/28 with its count and owner, with the page's actions on the right, level with the title. The view tabs (List, Board) sit on the header's bottom hairline, and the filter bar is a 48 px row below. The header measures its own width: under 720 px (a small window, or the column beside an open issue panel) the actions move to a row of their own under the title.
- **Other pages.** A title at 24/28, an optional line of description in secondary ink, and the page's primary action on the right. A page that belongs to another one (project settings, a member's permissions, the administration pages, a saved board or canvas) shows its parent as a breadcrumb above the title, not as a "Back" link.
- **Board.** Lanes at least 272 px wide, 12 px apart, with 8 px inner padding and an 8 px radius. Cards are 8 px apart.
- **List.** A table on the page surface with 24 px gutters and no outer box.
- **Issue.** A sticky 48 px header with breadcrumbs that end in the key. The issue and its discussion are in the main column. From 1100 px a 320 px Details panel stays in view on the right; below that, and in the board's side panel, the fields are a strip of compact pickers under the header.
- **Settings and administration.** One column of outlined panels, at most 960 px wide, 24 px apart.
- **Phones** (below 768 px). The collection header is a 48 px bar with the navigation button, the title and the actions, over a 40 px strip with the view switch, Filters and Display, which open bottom sheets. Board lanes scroll sideways and snap; the list becomes a stack of rows without a table; creating an issue fills the screen.
- **Gutters.** 24 px on pages, 16 px in the side panel, 12 px on phones.

## 5. Colour

### Surfaces

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--surface-page` | `#FFFFFF` | `#0F1011` | Page. ADS `elevation.surface`; Linear level 1. |
| `--surface-sidebar` | `#FFFFFF` | `#08090A` | Sidebar. Same as the page in light; Linear level 0 in dark. |
| `--surface-subtle` | `#F7F8F9` | `#141516` | Sunken or quiet surface: board lanes, the canvas, code blocks, the sign-in background. ADS `elevation.surface.sunken`; Linear level 2. |
| `--surface-panel` | `#FFFFFF` | `#1C1C1F` | Raised surface: board cards, project cards, view cards; also the fill of an outlined panel. ADS `elevation.surface.raised`. |
| `--surface-panel-hover` | `#F1F2F4` | `#232326` | Raised surface on hover. ADS `elevation.surface.raised.hovered`. |
| `--surface-overlay` | `#FFFFFF` | `#1C1C1F` | Menus, popovers, dialogs, toasts, bottom sheets. ADS `elevation.surface.overlay`; Linear `bg-secondary`. |
| `--surface-input` | `#FFFFFF` | `#FFFFFF0A` | Text fields, the editor and unchecked boxes. ADS `color.background.input`. |
| `--surface-hover` | `#F1F2F4` | `#FFFFFF0F` | Hover of rows and items that lie on a surface. ADS `elevation.surface.hovered`. |
| `--surface-active` | `#DCDFE4` | `#FFFFFF1A` | Pressed; also the fill of the "+N" avatar. ADS `elevation.surface.pressed`. |
| `--surface-selected` | `#E9F2FF` | `#579DFF24` | A selected row, card, sidebar item or menu option. ADS `color.background.selected`. |
| `--surface-selected-hover` | `#CCE0FF` | `#579DFF33` | Its hover. ADS `color.background.selected.hovered`. |

### Neutral fills

Alpha colours, so a button or a tag looks right on the page, in a lane and on a card.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--fill-neutral` | `#091E420F` | `#FFFFFF0F` | Default button, tag, chip, count, the track of a segmented control. ADS `color.background.neutral`. |
| `--fill-neutral-hover` | `#091E4224` | `#FFFFFF1A` | Their hover. ADS `color.background.neutral.hovered`. |
| `--fill-neutral-pressed` | `#091E424F` | `#FFFFFF29` | Their pressed state. ADS `color.background.neutral.pressed`. |
| `--fill-disabled` | `#091E4208` | `#FFFFFF08` | Disabled button or field. ADS `color.background.disabled`. |
| `--segment-selected-bg` | `#FFFFFF` | `#FFFFFF1A` | The selected segment of a segmented control. |
| `--segment-selected-shadow` | `0 1px 1px #091E4240, 0 0 1px #091E424F` | `0 0 0 0 transparent` | Its lift: a raised shadow in light, none in dark. |

### Text

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--text-primary` | `#172B4D` | `#F7F8F8` | Titles, values, body. ADS `color.text`; Linear `text-primary`. |
| `--text-prose` | `#172B4D` | `#D0D6E0` | Long-form description text. Same as primary in light; Linear `text-secondary` in dark. |
| `--text-secondary` | `#44546F` | `#C2C7D0` | Navigation labels, field labels, table headers, descriptions. ADS `color.text.subtle`. |
| `--text-muted` | `#626F86` | `#8A8F98` | Metadata, issue keys, placeholders, icons. ADS `color.text.subtlest`; Linear `text-tertiary`. |
| `--text-disabled` | `#091E424F` | `#62666D` | Disabled text. ADS `color.text.disabled`; Linear `text-quaternary`. |
| `--text-selected` | `#0C66E4` | `#579DFF` | Text and icon of a selected item: sidebar row, tab, menu option. ADS `color.text.selected`. |

### Borders

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--border` | `#091E4224` | `#FFFFFF14` | Dividers, table rules, the outline of a panel. ADS `color.border`. |
| `--border-subtle` | `#091E4214` | `#FFFFFF0D` | Quiet dividers between rows inside a panel or menu. |
| `--border-input` | `#8590A2` | `#FFFFFF5C` | Text fields and the editor. ADS `color.border.input`; in dark 36 % white, which is 3.3:1 on the page. |
| `--border-strong` | `#758195` | `#FFFFFF5C` | Checkboxes and radios; any boundary that must reach 3:1. ADS `color.border.bold`. |

### Brand

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--accent-solid` | `#0C66E4` | `#0C66E4` | Primary button, checked boxes, the unread count. ADS `color.background.brand.bold`. |
| `--accent-solid-hover` | `#0055CC` | `#1A6FEA` | Primary hover. |
| `--accent-solid-pressed` | `#09326C` | `#0055CC` | Primary pressed. |
| `--on-accent` | `#FFFFFF` | `#FFFFFF` | Text and icons on the solid brand colour. |
| `--accent` | `#0C66E4` | `#579DFF` | Links, issue references, the selected tab's underline, small marks such as the unread dot. ADS `color.link`. |
| `--accent-hover` | `#0055CC` | `#85B8FF` | Link hover. |
| `--accent-surface` | `#E9F2FF` | `#579DFF24` | Tint behind brand text that is not a selection: an included filter chip, the hover of an issue reference. |
| `--accent-border` | `#85B8FF` | `#579DFF57` | Outline of a bulk-selected card and of a drop target. |
| `--focus-ring` | `#388BFF` | `#579DFF` | Focus ring, 2 px. ADS `color.border.focused`. |
| `--selection-bg` | `#CCE0FF` | `#0C66E499` | Selected text. |
| `--selection-fg` | `#172B4D` | `#FFFFFF` | Its ink. |
| `--brand-mark` | `#0C66E4` | `#0C66E4` | The logo tile in the sidebar. |
| `--brand-knot` | `#CCE0FF` | `#CCE0FF` | The knot on the tile. |
| `--brand-line` | `#0C66E4` | `#579DFF` | The mark in the logo lockup on the sign-in page. |
| `--brand-wordmark` | `#172B4D` | `#F7F8F8` | The wordmark in the lockup. |

The primary button is the same `#0C66E4` under white text in both themes. In dark, text-coloured uses of the brand (links, selected text, focus) lift to `#579DFF`, and the tint behind a selection is that blue at 14 %.

### Semantic tones

Each tone has a text colour, an icon colour and a subtle surface. Lozenges, notices and lane dots use these and nothing else does.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--status-success` | `#216E4E` | `#7EE2B8` | Text. The Open lozenge, done lanes, positive messages. |
| `--status-success-dot` | `#22A06B` | `#4BCE97` | Icon or dot. |
| `--status-success-surface` | `#DCFFF1` | `#4BCE9729` | Subtle surface: a lozenge or a notice. |
| `--status-neutral` | `#44546F` | `#C2C7D0` | Text. The Closed, Draft, Not planned and Duplicate lozenges; lanes without a tone. |
| `--status-neutral-dot` | `#8590A2` | `#8A8F98` | Icon or dot. |
| `--status-neutral-surface` | `#091E420F` | `#FFFFFF14` | Subtle surface: a lozenge or a notice. |
| `--status-info` | `#0055CC` | `#85B8FF` | Text. Read-only notices; in-progress and in-review lanes. |
| `--status-info-dot` | `#1D7AFC` | `#579DFF` | Icon or dot. |
| `--status-info-surface` | `#E9F2FF` | `#579DFF29` | Subtle surface: a lozenge or a notice. |
| `--status-warning` | `#A54800` | `#F5CD47` | Text. The archived notice, warnings; high-priority lanes. |
| `--status-warning-dot` | `#E56910` | `#E2B203` | Icon or dot. |
| `--status-warning-surface` | `#FFF7D6` | `#F5CD4729` | Subtle surface: a lozenge or a notice. |
| `--status-danger` | `#AE2E24` | `#FD9891` | Text. Errors, overdue deadlines, excluded filters; urgent lanes. |
| `--status-danger-dot` | `#C9372C` | `#F87168` | Icon or dot. |
| `--status-danger-surface` | `#FFECEB` | `#F8716829` | Subtle surface: a lozenge or a notice. |

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--danger-solid` | `#C9372C` | `#C9372C` | Destructive button. ADS `color.background.danger.bold`. |
| `--danger-solid-hover` | `#AE2E24` | `#D0443A` | Its hover. |
| `--on-danger` | `#FFFFFF` | `#FFFFFF` | Its text. |

### Accent tones

Six fixed pairs from the ADS accent palette, for avatars and project icons. Each person and each project takes one tone from a stable hash of its id (`avatarTone` in `src/components/ui/avatar.tsx`), so it keeps that colour everywhere. The tones carry no meaning and are never used for state. An element takes its tone from the `data-tone` attribute (0 to 5).

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--tone-blue-bg` | `#CCE0FF` | `#09326C` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-blue-fg` | `#09326C` | `#CCE0FF` | Initials on it (ADS accent text, bolder). |
| `--tone-blue-icon` | `#0055CC` | `#85B8FF` | Icon on it (ADS accent text). |
| `--tone-teal-bg` | `#C6EDFB` | `#164555` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-teal-fg` | `#164555` | `#C6EDFB` | Initials on it (ADS accent text, bolder). |
| `--tone-teal-icon` | `#206A83` | `#9DD9EE` | Icon on it (ADS accent text). |
| `--tone-green-bg` | `#BAF3DB` | `#164B35` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-green-fg` | `#164B35` | `#BAF3DB` | Initials on it (ADS accent text, bolder). |
| `--tone-green-icon` | `#216E4E` | `#7EE2B8` | Icon on it (ADS accent text). |
| `--tone-lime-bg` | `#D3F1A7` | `#37471F` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-lime-fg` | `#37471F` | `#D3F1A7` | Initials on it (ADS accent text, bolder). |
| `--tone-lime-icon` | `#4C6B1F` | `#B3DF72` | Icon on it (ADS accent text). |
| `--tone-orange-bg` | `#FEDEC8` | `#702E00` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-orange-fg` | `#702E00` | `#FEDEC8` | Initials on it (ADS accent text, bolder). |
| `--tone-orange-icon` | `#A54800` | `#FEC195` | Icon on it (ADS accent text). |
| `--tone-magenta-bg` | `#FDD0EC` | `#50253F` | Avatar or project-icon fill (ADS accent, subtler). |
| `--tone-magenta-fg` | `#50253F` | `#FDD0EC` | Initials on it (ADS accent text, bolder). |
| `--tone-magenta-icon` | `#943D73` | `#F797D2` | Icon on it (ADS accent text). |

### Elevation, overlay and tooltip

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--elevation-raised` | `0 1px 1px #091E4240, 0 0 1px #091E424F` | `0 0 0 1px #FFFFFF12, 0 1px 2px #00000066` | Cards. ADS `elevation.shadow.raised`; a hairline ring with a short shadow in dark. |
| `--elevation-overlay` | `0 8px 12px #091E4226, 0 0 1px #091E424F` | `0 0 0 1px #FFFFFF1A, 0 8px 24px #00000080, 0 2px 6px #00000066` | Menus, popovers, dialogs, toasts. ADS `elevation.shadow.overlay`; a stronger ring with a deep shadow in dark. |
| `--overlay` | `#091E427D` | `#000000A6` | The blanket behind a dialog. ADS `color.blanket`. |
| `--tooltip-surface` | `#44546F` | `#28282C` | Tooltip. ADS `color.background.neutral.bold`. |
| `--tooltip-text` | `#FFFFFF` | `#F7F8F8` | Tooltip text. |
| `--tooltip-border` | `transparent` | `#FFFFFF1A` | A hairline around the tooltip in dark, where it would otherwise merge with the page. |

### Other

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--highlight-bg` | `#F8E6A0` | `#F5CD4740` | A search match inside text. |
| `--chart-created` | `#0C66E4` | `#579DFF` | Statistics: created. |
| `--chart-closed` | `#22A06B` | `#4BCE97` | Statistics: closed. |
| `--chart-reopened` | `#E56910` | `#E2B203` | Statistics: reopened. |
| `--scrollbar-thumb` | `#091E4233` | `#FFFFFF24` | Scrollbar. |
| `--scrollbar-thumb-hover` | `#091E4257` | `#FFFFFF42` | Scrollbar, hovered. |
| `--card-title-weight` | `400` | `450` | Weight of card and row summaries (see [Typography](#6-typography)). |

`--select-chevron` is the chevron of a `select`, an embedded image drawn in each theme's secondary or muted ink.

## 6. Typography

**Inter** for the whole interface. Atlassian Sans is Atlassian's own derivative of Inter, and Linear's interface is set in Inter, so the face the app bundles serves both references. The system font stack would look different on every machine. **JetBrains Mono** is used for code only: code blocks, inline code and the Markdown source editor.

| Token | Size / line | Weight | Used for |
| --- | --- | --- | --- |
| `--font-heading-large` | 24 / 28 | 600, tracking −0.012em | Page title, issue title |
| `--font-heading-medium` | 20 / 24 | 600, tracking −0.008em | Dialog title, section heading on a page, H1 inside prose |
| `--font-heading-small` | 16 / 20 | 600 | Panel heading, card title, H2 inside prose |
| `--font-heading-xsmall` | 14 / 20 | 600 | Sub-heading inside a panel, the Details heading, H3 inside prose |
| `--font-heading-xxsmall` | 12 / 16 | 600 | Lane names, table headers, field labels, section labels in the sidebar and in menus |
| `--font-ui` | 14 / 20 | 500 | Buttons, navigation rows, tabs, names |
| `--font-body` | 14 / 20 | 400 | Body, card summaries, table cells. Prose is 14 / 22. |
| `--font-body-small` | 12 / 16 | 400 | Keys, counts, dates, tags, help text |
| `--font-sans`, `--font-mono` | | | The two families |

- **Issue keys** (`!685`) are set in Inter at the metadata size and colour, with tabular figures, as Jira sets its keys.
- **Card and row summaries** are 400 in light and 450 in dark (`--card-title-weight`), because light text on a dark ground reads thinner.
- Numbers that line up (counts, ranks, dates) use tabular figures.
- Everything is sentence case. No label is set in capitals.
- Sizes outside the scale are rare and deliberate: 11 px for keyboard hints and avatar initials (10 px in the 20 px avatar), and 28 / 32 for the figures on the statistics page.

## 7. Spacing

The scale is 2, 4, 6, 8, 12, 16, 20, 24, 32, 40 and 48 px, the ADS space scale. Stylesheets write these values directly.

Rules of thumb: 4 between a label and its field or between tags; 8 between cards, between buttons in a row and between an icon and its label; 12 inside cards and between lanes; 16 between the fields of a form; 24 for page gutters, panel padding and dialog padding.

## 8. Shape

| Token | Radius | Used for |
| --- | --- | --- |
| `--radius-xs` | 2 px | Checkbox |
| `--radius-sm` | 4 px | Buttons, fields, the editor, lozenges, tags, chips, navigation rows, menu items, tooltips, notices |
| `--radius-md` | 6 px | Board cards, canvas cards |
| `--radius-lg` | 8 px | Lanes, panels, project and view cards, menus, popovers, toasts |
| `--radius-xl` | 12 px | Dialogs, the search dialog, the top of a bottom sheet |
| `--radius-full` | pill | Counts, switches, progress tracks. Avatars are circles. |

Control heights: `--control-height` is 32 px and `--control-height-compact` is 24 px.

## 9. Elevation

| Level | Surface and shadow | Used for |
| --- | --- | --- |
| Sunken | `--surface-subtle` | Board lanes, the dependency canvas, code blocks, the background of the sign-in page |
| Surface | `--surface-page` | The page and its tables; the sidebar is the page colour in light and one step darker in dark |
| Raised | `--surface-panel` with `--elevation-raised` | Things that move or open: board cards, project cards, view cards, canvas cards, the sign-in card |
| Overlay | `--surface-overlay` with `--elevation-overlay` | Menus, popovers, dialogs, toasts, bottom sheets, the selection bar |

In light, lanes sit below the page and cards above it, as in Jira. In dark a near-black page cannot go meaningfully darker, so lanes step up one level and cards one more, which is how Linear separates panels. In dark the two shadows become hairline rings with a short or a deep shadow.

A **static panel** (a section of a settings page, a panel of the statistics page, the Details panel, the notification list) is not raised. It has the panel surface and one hairline in `--border`. Nothing has both an outline and a shadow.

## 10. Iconography

- **Lucide.** 16 px in controls and navigation, 14 px in compact controls, 12 px inside 20 to 24 px chips. Stroke 1.75 (2 at 12 px).
- Icons take the muted ink in navigation and the text colour inside buttons. An icon never carries meaning alone: it has a label or an accessible name.
- There are no decorative icons: none before "Owner" or "Editors", none on project cards, none inside lozenges.
- Emoji in project names are the users' content and are left as they are.

## 11. Components

Sizes are in px. Focus is always the same: a 2 px ring in `--focus-ring`, 2 px away from the control (text fields and the editor instead turn their border to the ring colour and gain a second pixel inside).

### Button

`.btn` with `.btn-primary`, `.btn-secondary` (the default), `.btn-ghost` (subtle) or `.btn-danger`; `.is-compact` for dense rows. In React, `Button` from `src/components/ui/primitives.tsx` with `variant`.

- 32 tall, 12 side padding, 6 between icon and label, radius 4, 14/20 at 500, no border. Compact: 24 tall, 8 padding, 12/16.
- Primary: `--accent-solid`, hover `--accent-solid-hover`, pressed `--accent-solid-pressed`, white label. One a view.
- Default: `--fill-neutral`, hover `--fill-neutral-hover`, pressed `--fill-neutral-pressed`, primary ink.
- Subtle: transparent, hover `--fill-neutral`, pressed `--fill-neutral-hover`; secondary ink that turns primary on hover.
- Danger: `--danger-solid`, hover `--danger-solid-hover`, white label. Only for the button that confirms something that cannot be undone: deleting issues, a comment, a view or a lane, revoking an API key.
- Disabled: `--fill-disabled` with `--text-disabled`, whatever the variant.
- Split button: two default buttons joined; the second holds the chevron.

### Icon button

`.icon-button`, `.is-compact`. 32 × 32 (24 × 24 compact), radius 4, secondary ink; hover `--fill-neutral` and primary ink; pressed `--fill-neutral-hover`. It always has an accessible name and a tooltip.

### Link

A link in running text, or beside a heading, has the class `.link`: `--accent`, underlined on hover in `--accent-hover`. Links inside rendered Markdown are underlined at rest as well. A link that is the whole of a row or a card (an issue in the list, a project card) keeps the text colour.

### Text field, text area

32 tall, padding 5 × 8, radius 4, `--surface-input`, 1 px `--border-input`, 14/20. Placeholder in muted ink. Hover: `--surface-subtle`. Focus: the border turns `--focus-ring` and gains a second pixel inside. Disabled: `--fill-disabled`, no border, disabled ink. Read-only: `--surface-subtle`. The label sits 4 above, 12/16 at 600 in secondary ink. A search field has its icon 8 from the left and a clear button on the right. On phones and touch devices fields are 16 px, so that iOS does not zoom the page on focus.

### Select

A text field with a 16 px chevron (`--select-chevron`).

### Checkbox and radio

16 × 16, radius 2 (round for a radio), 1 px `--border-strong`, `--surface-input`. Hover: `--surface-subtle`. Checked: `--accent-solid` with a white tick; indeterminate: a white dash; checked and hovered: `--accent-solid-hover`. Disabled at half opacity. They are drawn by the stylesheet so both themes match; in forced-colours mode the native control returns. A checkbox with its label is `.checkbox-label`: 8 between box and text, 14/20.

### Form

- `.form-stack` stacks fields 16 apart. A `fieldset` that is a `.form-stack` groups fields under a `legend` (14/20 at 600).
- Help text under a field or a group is 14/20 in secondary ink (`p.muted`), or 12/16 where it belongs to one control (`.settings-help`).
- `.form-actions` holds the buttons. **In a dialog** they sit at the bottom right, 8 apart, with the primary last. **On a page** they sit under the fields at the left, with the primary first. The order in the markup is the order on screen.

### Segmented control and tabs

- **Tabs** (`.page-tabs`) switch the view of a page (List, Board). 14/20 at 500 in secondary ink, with a 2 px underline: none at rest, `--border` on hover, `--accent` when selected. The selected label takes `--text-selected`.
- **Segmented control** (`.view-toggle`) switches a filter or a layout inside a page (Active and Archived, Cards and Table). A 32 px track in `--fill-neutral` with 2 px padding; segments 28 tall; the selected one is `--segment-selected-bg` with `--segment-selected-shadow` and primary ink. The compact form, with 24 px segments, is used for All and Unread in notifications, for Write, Markdown and Preview in the editor, and for the page size in the Display menu.
- **Switch** (AND or OR between filters). A 28 × 16 pill in `--border-strong` with a 12 px knob in the page colour. It chooses between two labelled values, so neither position is "on".

### Filter chip

`.filter-chip`. 24 tall, radius 4, `--fill-neutral`, label 12 at 500, with a 24 × 24 remove button. Each half darkens to `--fill-neutral-hover` on hover. A tag filter that includes takes `--accent-surface` and `--accent`; one that excludes takes the danger surface and text. "Filter" and "Clear" are compact subtle buttons. The filter editor is a 340 px popover on the overlay surface.

### Lozenge (issue state)

`.state-badge`. 20 tall, 6 side padding, radius 4, 12/16 at 600, sentence case, no icon and no border.

| State | Tone | Label |
| --- | --- | --- |
| Open | Success | Open |
| Closed as completed | Neutral | Closed |
| Closed as not planned | Neutral | Not planned |
| Closed as duplicate | Neutral | Duplicate |
| Draft | Neutral | Draft |

Open is the one state with a colour, so what still needs work stands out. As a control (`.state-badge-action`, which opens the close menu or reopens the issue) the lozenge gains a 12 px chevron and darkens on hover. At the top of the Details panel it is 32 tall with 14/20 text.

### Tag, count, deadline, key

- **Tag** (`.tag`): 20 tall, 6 side padding, radius 4, `--fill-neutral`, 12/16 in secondary ink, at most 160 wide with an ellipsis. A clickable tag darkens on hover; included is solid brand with a white 600 label; excluded is the danger tint, struck through.
- **External link chip** (`.external-link`): a tag that links to a pull request or another tool. Neutral fill; the tone of its state colours only the icon and the status text.
- **Count** (`.count`): a pill at least 24 wide, `--fill-neutral`, 12/16 with tabular figures. The unread count in the sidebar is solid brand.
- **Deadline** (`.deadline-badge`): a tag; overdue takes the danger tone.
- **Key** (`.issue-number`): Inter 12/16 at 500, muted ink, tabular figures; 14/20 in the table and the breadcrumb.
- **Keyboard hint** (`kbd`): 11/16 at 500, 4 side padding, radius 4, a 1 px inner line.

### Avatar

`Avatar` and `AvatarStack` in `src/components/ui/avatar.tsx`; class `.avatar`. A circle with the initial at 600: 20 (`.small`: cards, cells), 24 (the default: navigation, lists of people), 32 (`.large`: comments). The fill is one of the six accent tones; an unknown user is neutral. A stack overlaps its avatars by 4 px, each ringed in the colour of the surface under it (`--avatar-ring`), and ends in a neutral "+N" when there are more than it shows.

### Sidebar item

`.nav-item`. A 32 px row, 8 side padding, 8 between icon and label, radius 4, 14/20 at 500 in secondary ink, icon in muted ink. Hover: `--surface-hover`. Selected: `--surface-selected` with label and icon in `--text-selected`; hovered while selected, `--surface-selected-hover` with the label in `--accent-hover`. Section labels are 12/16 at 600 in muted ink with a count on the right. A project row shows its menu on hover, inside the row at the right.

Search is drawn as a field (a hairline border and the shortcut hint) and New issue as a full-width default button, so the page's own primary button stays the only primary on screen.

### Page header and breadcrumbs

`.workspace-header-bar` on collections, `.page-heading` elsewhere. Breadcrumbs (`.breadcrumbs`) are 14/20 in muted ink with "/" separators; links underline on hover; the current page, when shown, is in secondary ink. A project page shows "Projects"; an issue shows "Projects / project / key".

### Board column

`.board-column`. `--surface-subtle`, radius 8, 8 padding, no border. The header is a 32 px row: an 8 px dot in the lane's tone, the name (12/16 at 600, secondary ink), the count (12/16, muted), then the add and menu icon buttons. On hover the dot gives way to a select-all checkbox. An empty lane shows one muted line. While a lane is dragged, the target takes the selected tint and a 3 px brand edge.

The dot is the only colour on a lane: red for p0 and urgent, orange for high, blue for in progress and in review, green for done, grey otherwise.

### Board card

`.board-card`. `--surface-panel`, radius 6, `--elevation-raised`, no border, 12 padding.

1. Summary, 14/20.
2. Tags, 4 apart, 8 below the summary. Then the dependency bar if the issue has one.
3. Footer, a 24 px row: the key and the comment count, then on the right the rank control and the people tagged on the issue (up to three avatars, then "+N"; nothing when nobody is tagged). The checkbox, the drag handle and the menu appear in the footer on hover, so nothing covers the summary.

States: hover `--surface-panel-hover` with the controls shown; a focus ring on the whole card; open in the side panel, a 2 px brand ring; bulk-selected, the selected tint over the card with a brand outline and a ticked box; closed, the summary in muted ink; dragging, 45 % opacity. Related issues are grouped in a `--fill-neutral` box (radius 8) with a 12/16 heading.

### List (table row)

`.issue-table`. On the page surface, no outer box. Header cells are 12/16 at 600 in secondary ink with a sort icon, over a 2 px rule. Cells are 14/20 with 10 × 12 padding and 1 px rules. The whole row is the link. A person in a cell is a 20 px avatar with the name; several people are an avatar stack, so every row keeps one height. States: hover `--surface-hover`; open in the side panel, the selected tint with a 2 px brand bar at the left; bulk-selected, the selected tint and a ticked box. On the selected tint, metadata takes the secondary ink (the row sets `--text-muted` to `--text-secondary`), because the muted ink would fall below 4.5:1 there.

### Selection bar

`.bulk-command-dock`. When issues are selected, a bar floats at the bottom centre of the collection: overlay surface, radius 8, the count with a clear button, then 28 px subtle actions and a More menu. On phones it spans the width.

### Issue page and Details panel

- **Header.** Back button, breadcrumbs ending in the key, and Edit, Share and the menu on the right.
- **Main column.** Title (24/28), description, linked work and relations, discussion, history.
- **Details panel.** At the top the state as a 32 px lozenge button. Below it one outlined group (1 px `--border`, radius 8) headed "Details" (14/20 at 600). Rows are on a grid of a 104 px label (14/20, secondary ink) and a value: Project, Board lane, Deadline, Rank, Tags, Created by, Created, Updated, and Closed when it applies. Pickers look like values and show a `--fill-neutral` background on hover.
- **Prose.** 14/22, at most 76 characters wide. Inline code is mono 12 on `--fill-neutral`; code blocks sit on `--surface-subtle`; tables have a 2 px rule under the header and 1 px rules between rows, no vertical rules; links are brand and underlined; issue references are brand and tint on hover; hashtags and mentions are neutral chips.
- **Relations** (Depends on, Blocks, Referenced by). A 14/20 heading with a count, compact subtle actions on the right, then rows with a checkbox, a lozenge, the key and the title, separated by 1 px rules.

### Comments and activity

A 32 px avatar, then the name (14/20 at 500) and the time (12/16, muted) on one line, then the body as prose. Edit and Delete are compact subtle buttons in muted ink under the comment. Comments are separated by space, not rules.

### Editor

`.rich-editor`. The editor is a text field: `--surface-input`, 1 px `--border-input`, radius 4, and the field's focus. Its top bar holds the Write, Markdown and Preview segments and, on the right, attach and (when editing an issue) Discard and Save. The toolbar under it is a row of 24 × 24 icon buttons. The Markdown source is set in JetBrains Mono 14/22. Completion menus for `@`, `#` and `!` are overlay menus at the caret.

### Menu

`.dropdown-menu`, `.action-menu`, `.board-actions-menu`. `--surface-overlay`, radius 8, `--elevation-overlay`, 4 padding. Items are 32 tall with 6 × 8 padding, radius 4, 14/20, a 16 px icon in muted ink. Highlighted: `--surface-hover`. The chosen option of a picker takes `--text-selected`. Disabled: disabled ink. Destructive: danger ink, and the danger tint when highlighted. Group labels are 12/16 at 600 in muted ink; separators are 1 px. On touch devices items are 44 tall.

### Dialog

`.dialog-content`; in React, `Modal` from `src/components/ui/primitives.tsx`. `--surface-overlay`, radius 12, `--elevation-overlay`, 24 padding, up to 640 wide. Title 20/24 at 600, description 14/20 in muted ink, a close icon button at the top right, the form 16 below, and the actions at the bottom right. The blanket is `--overlay`, flat, without blur. On phones the create-issue dialog fills the screen.

### Bottom sheet

`.sheet-content`. On phones, Filters and Display open from the bottom: overlay surface, 12 px radius on the top corners, a grabber, a 16/20 title with a close button, then the content. At most 82 % of the screen's height.

### Popovers

Share, the project and lane pickers, the filter editor, the Display menu, the notification list and the issue preview are popovers: `--surface-overlay`, radius 8, `--elevation-overlay`, 16 padding (4 where the content is a list of options), no border.

### Search dialog

`.global-search`. 680 wide near the top of the window, overlay surface, radius 12. The field is a 48 px row without a border of its own, 16 px text. Results are grouped under 12/16 labels; a result is the title (14/20 at 500), the key and project at the right, and up to two lines of the match in 12/16. The highlighted result is `--surface-hover`; matched words are marked with `--highlight-bg`.

### Notifications

`.notifications-list`, in a 400 px popover beside the sidebar and on its own page. A row is a 24 px avatar, a sentence with the actor's name at 500 (600 while unread), the issue's title, up to two lines of the comment in 12/16, and the age. An unread row has an 8 px brand dot at the left. Rows highlight on hover and show a button to mark them read or unread.

### Tooltip

`.styled-tooltip`. `--tooltip-surface`, 12/16 text in `--tooltip-text`, 4 × 8 padding, radius 4, at most 240 wide, no arrow.

### Toast

`.notification`. `--surface-overlay`, radius 8, `--elevation-overlay`, 380 wide at the bottom right. An 18 px icon in the success or danger tone, the message at 14/20, an optional compact action below, a 24 px dismiss button.

### Empty state

`.empty-state`. Centred: an icon on a `--fill-neutral` tile (radius 12), a 20/24 heading (16/20 in the compact form used inside a page), one or two lines of 14/20 in secondary ink (at most 420 wide), then a default button. No dashed outline.

### Notices

`.read-only-note` (information), `.archived-notice` (warning), `.error` (danger). The tone's subtle surface, radius 4, 12 × 16 padding, 14/20 text, no border.

### Section panel

`.settings-card`, `.workspace-card`, `.access-panel`. The static container of settings, administration and access pages: `--surface-panel`, 1 px `--border`, radius 8, 24 padding, 24 between panels. The heading is 16/20 at 600 with an optional icon in muted ink; a description follows in 14/20 secondary ink; sub-headings are 14/20 at 600. Lists inside a panel (members, editors, invitations, keys) are rows separated by `--border-subtle`, without boxes of their own. An aside beside a form (`.recovery-note`) is a `--fill-neutral` block with an icon, a short title and a paragraph.

A person in such a list (`.people-row`) is a checkbox, a 24 px avatar, the name (14/20 at 500) over the email and details (12/16, muted), and a link to their page at the right.

### Statistics

The page is built from outlined panels. A metric is a label (14/20 at 500), a 28/32 figure and a 12/16 note, with a 32 px icon tile in one of three accents (brand, success, warning). Charts draw their series in `--chart-created`, `--chart-closed` and `--chart-reopened`, with gridlines in `--border`.

### Dependency canvas

`.canvas-surface` is a sunken surface with a dotted ground. Issue cards on it are raised like board cards (radius 6); a selected card has a 2 px brand ring; a completed prerequisite is tinted with the success surface. Arrows are in muted ink and turn brand when active.

### Sign-in

`.auth-layout`. One raised card, 400 wide, centred on the sunken surface: the logo, a 20/24 title, a line of secondary text, the fields, and a full-width primary button. On phones the card is the page.

## 12. Dark mode

Dark is designed, not derived:

- **Layers go up, not down.** Sidebar `#08090A`, page `#0F1011`, lanes and code `#141516`, cards and anything floating `#1C1C1F`. A floating surface adds a stronger ring and a deep shadow.
- **Borders and neutral fills are translucent white**, so one token is right on every layer.
- **Shadows become rings.** A raised card has a 7 % white ring and a short shadow; an overlay a 10 % ring and a deep shadow.
- **Ink** follows Linear: off-white titles, a slightly dimmer tone for long text, grey metadata.
- **Brand.** The solid blue is the same `#0C66E4` under white text; links, focus and selected text lift to `#579DFF`; a selection is tinted with that blue at 14 %.
- **Semantic tones** are the light hues lifted (success text is `#7EE2B8`, for example) on a 16 % tint of the same hue.
- **Text fields** keep a border of 36 % white: a field's boundary must be visible on its own.
- Structure, sizes and spacing do not change between themes.

The theme is the `data-theme` attribute on the root element. `public/theme.js` sets it before the first paint from the saved choice (System, Light or Dark), and the Appearance menu changes it.

## 13. Accessibility

Contrast ratios (WCAG 2.2: 4.5:1 for text, 3:1 for the boundaries of controls and for large text), computed from the token values with translucent colours laid over the surface they sit on, and rounded down:

| Pair | Light | Dark |
| --- | --- | --- |
| Primary text on the page / a lane / a card | 14.1 / 13.2 / 14.1 | 17.9 / 17.1 / 15.9 |
| Long text (prose) on the page | 14.1 | 13.0 |
| Secondary text on the page / a lane / a card | 7.6 / 7.1 / 7.6 | 11.2 / 10.7 / 10.0 |
| Muted text on the page / a lane / a card | 5.0 / 4.7 / 5.0 | 5.8 / 5.6 / 5.2 |
| Muted text on a hovered row | 4.5 | 5.1 |
| Metadata on a selected row / on its hover (secondary ink there) | 6.7 / 5.7 | 9.2 / 8.2 |
| Placeholder in a text field | 5.0 | 5.3 |
| Link on the page / in a dialog or menu | 5.2 / 5.2 | 6.9 / 6.2 |
| Selected item in the sidebar: at rest / hovered | 4.6 / 4.9 | 6.1 / 7.4 |
| White on the primary button: rest / hover / pressed | 5.2 / 6.6 / 12.4 | 5.2 / 4.6 / 6.6 |
| White on the danger button: rest / hover | 5.1 / 6.5 | 5.1 / 4.5 |
| Lozenge on a card: Open / Closed | 5.7 / 6.8 | 7.9 / 8.0 |
| Tag text on a tag, on the page / on a card | 6.8 / 6.8 | 9.8 / 8.5 |
| Error text on an error notice | 5.7 | 7.3 |
| Text on a search match, in the search dialog | 11.2 | 8.4 |
| Avatar initials on the six tones | 7.9 to 9.3 | 7.9 to 9.3 |
| Tooltip text | 7.6 | 13.8 |
| Focus ring against the page | 3.3 | 6.9 |
| Checkbox and radio boundary against the page | 3.9 | 3.3 |
| Text field boundary against the page | 3.2 | 3.3 |

- **Focus** is visible on every interactive element: a 2 px ring, 2 px away, or the field's own focus border.
- **Muted ink is for the page, lanes, cards and panels.** On a tinted surface (a selected row or card, a neutral chip inside a lane) text takes the secondary ink instead.
- **Colour is never the only signal.** Lozenges carry their state in words; an excluded tag is struck through; the selected row has a bar; the selected tab has an underline; an unread notification is also set in a heavier weight.
- **Targets.** 32 px controls; 24 px in dense rows, which meets the 24 px minimum; 44 px menu items on touch devices.
- **Order.** Where buttons are laid out primary first, they are in that order in the markup too, so the tab order follows the eye.
- Reduced-motion and forced-colours preferences are respected, the board and the table can be used from the keyboard, and the page starts with a skip link.

## 14. Working with the system

- **Use a token for every colour.** Component stylesheets hold no colour values of their own. A new colour is a new role: add it to both themes in `src/theme.css` and to the table above. Do not add a token for a single use that an existing role covers.
- **Stay on the scales.** Type sizes, spacing, radii and control heights come from sections 6 to 8.
- **Pick the elevation by what the thing is.** Sunken for a ground that holds cards, raised for something that moves or opens, overlay for something that floats, a hairline for a static panel.
- **Reuse the shared classes** in section 11 before writing new rules. Tailwind is still imported, but only two of its utilities are used, `sr-only` and `animate-spin`; new markup uses the classes of this system, not utility classes.
- **Check both themes**, at a desktop width, beside an open issue panel and on a phone. Most surfaces change with the tokens alone; a rule that needs a different value per theme takes it from a token.
- **Keep the brand kit in step.** `brand/src/tokens.mjs` repeats the brand colours, the neutrals and the dark surfaces for the logo files, the icons and the social cards. When one of those values changes in `src/theme.css`, change it there too and run `node brand/build.mjs`.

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

Decided by the project's owner on 9 December 2026:

1. The brand colour is Atlassian blue in the ADS brand roles, and the logo is blue as well. No violet remains in the interface.
2. A board card shows the people tagged on the issue (up to three avatars, then a count), not its author.
3. The neutrals are the blue-grey of the 2024 Atlassian Design System (the `#172B4D` family).
4. Text-field borders in dark meet 3:1.
5. Issue keys are set in Inter; lozenges are sentence case without icons; a lane keeps a small dot as its only colour; "Owner" and "Editors" have no icon; the base size is 14 px; Tailwind stays for now.

Settled while building it:

- Without violet, the ADS "discovery" purple has no place: a closed issue's lozenge is neutral grey and says how it closed, lanes in review take the blue dot, and the sixth avatar tone is lime.
- In dark, a selected item takes a blue tint and `#579DFF` text, like every other selection, instead of a neutral lift.
- Static panels are outlined and not raised; the raised shadow is for cards.
- The list shows the creator and the tagged users as avatars, so rows keep one height.
- Spacing is a scale written directly in the stylesheets, not a set of custom properties.
