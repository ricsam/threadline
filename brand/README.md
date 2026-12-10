<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/threadline-logo-dark.svg">
    <img src="logo/threadline-logo.svg" alt="Threadline" height="44">
  </picture>
</p>

# Threadline brand kit

The logo, colours, type and design language of Threadline, with every file you need to use them.

Open [`index.html`](index.html) in a browser for the full brand sheet. This page is the short version.

![Cover of the brand sheet](preview/cover.png)

## The idea: a line, a thread, a knot

The mark is a capital T built from the three things Threadline holds together:

- **The line** is the plan: straight, level and shared. Projects, boards and lanes.
- **The thread** is the conversation: it leaves the line and turns as the work does.
- **The knot** is the outcome: every thread ends tied off. Decided, shipped, closed.

It is drawn on a 48-unit grid with a 6-unit module (`u`): one stroke weight (1u), round ends, a quarter-circle turn of radius 2u and a knot 2u across. The wordmark is Inter Display at weight 650, shipped as outlines.

![Logo construction, suite, clear space and misuse](preview/logo.png)

## Which file

| Use | File |
| --- | --- |
| The logo on a light background | [`logo/threadline-logo.svg`](logo/threadline-logo.svg) |
| The logo on a dark background | [`logo/threadline-logo-dark.svg`](logo/threadline-logo-dark.svg) |
| One colour only (print, engraving, on photos) | [`logo/threadline-logo-ink.svg`](logo/threadline-logo-ink.svg), [`-white.svg`](logo/threadline-logo-white.svg) |
| Narrow or square spaces | [`logo/threadline-logo-stacked.svg`](logo/threadline-logo-stacked.svg), [`-stacked-dark.svg`](logo/threadline-logo-stacked-dark.svg) |
| The mark alone, where Threadline is already named nearby | [`logo/threadline-mark.svg`](logo/threadline-mark.svg), [`-dark`](logo/threadline-mark-dark.svg), [`-ink`](logo/threadline-mark-ink.svg), [`-white`](logo/threadline-mark-white.svg), [`-currentcolor`](logo/threadline-mark-currentcolor.svg) |
| Anywhere a platform asks for a square icon | [`icon/threadline-icon.svg`](icon/threadline-icon.svg) and the PNGs beside it; [`-square.svg`](icon/threadline-icon-square.svg) where the platform masks the corners itself |
| Browser tabs and installed web apps | [`favicon/`](favicon) |
| Link previews | [`social/og-card.png`](social/og-card.png) (1200 × 630), [`social/github-social-preview.png`](social/github-social-preview.png) (1280 × 640) |
| Colours, type and spacing in code | [`tokens/tokens.css`](tokens/tokens.css), [`tokens/tokens.json`](tokens/tokens.json) |

PNG versions of the logos and marks are in [`logo/png/`](logo/png). Prefer the SVGs.

### Rules

- Keep clear space of at least the knot's diameter (a third of the mark's height) on every side.
- Minimum size: the logo 16 px high, the mark 12 px, the app icon 16 px (below 48 px use `favicon/favicon.svg`, which draws the mark larger).
- Don't stretch, rotate or recolour it, don't retype the wordmark, don't drop or move the knot, and don't place it on busy or low-contrast backgrounds.
- The knot is light blue only inside the app icon. Everywhere else the mark is a single colour.

## Colour

Blue for action, blue-grey for everything else. The light theme follows the Atlassian Design System: white work surfaces, blue-grey ink and one brand blue. Blue is what you can act on or where you are: the primary button, a link, the selected item, focus. Semantic colours (green, orange, red, blue) say what state something is in, and nothing else is coloured.

| Name | Hex | Role |
| --- | --- | --- |
| Blue | `#0C66E4` | Brand, primary buttons, links, selection (5.2:1 on white) |
| Blue 400 | `#579DFF` | Blue on dark surfaces: links, focus, the logo (6.9:1 on Night) |
| Knot | `#CCE0FF` | The knot inside the app icon |
| Ink | `#172B4D` | Text (14.1:1 on white) |
| Paper | `#FFFFFF` | Light surfaces |
| Night | `#0F1011` | The dark page; the sidebar is darker, cards and menus lighter |

Dark mode is composed, not inverted: near-black neutral layers in the manner of Linear, borders in low-alpha white, and Blue 400 where the light theme uses Blue. The primary button stays `#0C66E4` with a white label in both themes.

The full blue and ink scales, the status colours and the contrast of every recommended pairing are in the brand sheet and in `tokens/`. The app reads its own copy of these values from `src/theme.css`; [`docs/development/design-system.md`](../docs/development/design-system.md) describes every token and component.

![Colour palette, scales and accessible pairings](preview/color.png)

## Type

- **Inter Variable** for the whole interface: 14 px body, 12 px metadata, headings at 16, 20 and 24 px in weight 600. Issue keys such as `!128` are set in Inter, in the muted text colour. The Display optical size (`opsz 32`) at weight 650 is kept for the logo, this kit and social cards.
- **JetBrains Mono Variable** for code only: code blocks, inline code and the Markdown source editor.

Both are open source (SIL Open Font License) and already ship with the app, so a self-hosted instance looks the same as the docs.

![Type specimen and scale](preview/type.png)

## Design language

Clean surfaces, familiar controls. The interface follows the Atlassian Design System in light mode and Linear's near-black layering in dark mode, and it is built from standard parts used the same way everywhere.

- **Surfaces.** The page is white. Board lanes are a sunken grey, and the cards on them are raised with a soft two-part shadow instead of an outline. Menus, popovers and dialogs float on the overlay shadow. Static sections use one hairline; tables use rules between rows.
- **Shape.** Controls, tags and lozenges are 4 px, cards 6 px, panels and menus 8 px, dialogs 12 px. Spacing follows an 8 px grid. Controls are 32 px high, 24 px in dense rows.
- **Buttons.** One primary button a view, in blue. The default button is a neutral fill, the subtle button has no fill until hovered, and red is kept for confirming something irreversible.
- **State, tags and people.** An issue's state is a lozenge in sentence case (Open is green, Closed is neutral grey), tags are neutral chips, and people are round avatars with initials. A lane is marked by a small dot, never by a coloured column.
- **Blue means act or here.** Primary buttons, links, the selected item and focus. Hierarchy comes from weight, colour and space, not from boxes.

The mark's line, thread and knot belong to the logo. They are not drawn into the interface as connectors, dividers or decoration.

![Surfaces, shape, controls and interface samples](preview/language.png)

## Voice

Plain, brief, calm. Threadline says the plain thing, says it once, and tells you what happens next.

- **Name**: Threadline, one word, capital T. Lowercase only in code: `threadline`.
- **Tagline**: Great work starts with a clear thread.
- **Descriptor**: A small, self-hosted issue tracker for projects, conversations and progress.

![Voice principles and examples](preview/voice.png)

## Snippets

Favicon and app icons (copy the files from `favicon/` to the site root):

```html
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0C66E4">
```

Web app manifest icons:

```json
{
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

The logo in a README, following the reader's theme:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo/threadline-logo-dark.svg">
  <img src="brand/logo/threadline-logo.svg" alt="Threadline" height="44">
</picture>
```

The mark inline, taking the surrounding text colour:

```html
<svg viewBox="0 0 48 48" width="20" height="20" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" aria-hidden="true">
  <path d="M9 9H39"/><path d="M24 9V24A12 12 0 0 0 36 36"/><circle cx="36" cy="36" r="6" fill="currentColor" stroke="none"/>
</svg>
```

In a terminal:

```text
 ━━┳━━
   ┃     Threadline
   ╰━●
```

## In use

![Favicon, app icon, sign-in, social card and terminal](preview/in-use.png)

Where the kit is applied across the product:

| Surface | Files | Assets used |
| --- | --- | --- |
| App sidebar and sign-in | `src/components/brand.tsx`, `src/App.tsx`, `src/pages/auth.tsx` | App icon tile (sidebar), horizontal logo lockup (sign-in) |
| App favicon, manifest and link previews | `index.html`, `public/` | `favicon/` (`favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, PWA icons), `social/og-card.png` |
| App theme tokens | `src/theme.css` | Blue `#0C66E4`, Blue 400 `#579DFF` on dark, the blue-grey neutrals and the dark surfaces (`tokens/tokens.css`) |
| Docs | `docs/logo/`, `docs/favicon.svg`, `docs/docs.json` | `logo/threadline-logo.svg`, `-dark.svg`, `favicon/favicon.svg`, `#0C66E4` / `#579DFF` / `#0055CC` |
| macOS app | `macos/scripts/generate-icons.swift`, `macos/Sources/Threadline/BrandMark.swift` | The mark's three shapes on `#0C66E4` with `#CCE0FF` knot, monochrome menu-bar template and toolbar mark |
| Repository README | `README.md` | `logo/threadline-logo.svg`, `-dark.svg` |

## Changing the kit

Everything here is generated from [`src/`](src), so the files cannot drift apart:

- [`src/logo.mjs`](src/logo.mjs): the mark's geometry and the lockups.
- [`src/tokens.mjs`](src/tokens.mjs): colours, type, radii, shadows, motion. Keep them equal to `src/theme.css`, which the app reads.
- [`src/sheet.mjs`](src/sheet.mjs), [`src/social.mjs`](src/social.mjs): the brand sheet and the social cards.
- [`src/wordmark.json`](src/wordmark.json): the wordmark's outline, written by [`tools/outline-wordmark.py`](tools/outline-wordmark.py).

```sh
node brand/build.mjs --svg   # vector files, tokens and index.html; no dependencies
node brand/build.mjs         # also PNG, ICO, social cards and previews
```

The full build renders with Chromium through Playwright, which is not a dependency of the app. Install it without saving it (`bun add --no-save playwright-core && bunx playwright-core install chromium`), and run `bun install` first so the build finds Inter and JetBrains Mono.

## Licence

The brand files are part of the project and under its [MIT licence](../LICENSE). Inter and JetBrains Mono are under the SIL Open Font License.
