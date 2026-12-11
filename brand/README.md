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

Blue for the brand and for action. The logo, the app icon and the primary buttons are Blue. Everything else takes GitHub's look: the app's neutrals, borders, links and state colours come from GitHub's Primer design system (see [the design system](../docs/development/design-system.md)), and the kit uses the same greys, so its Ink and Night are GitHub's text colour and dark page. The logo keeps its own ink.

| Name | Hex | Role |
| --- | --- | --- |
| Blue | `#0C66E4` | Brand: the logo, the app icon, primary buttons (5.2:1 on white) |
| Blue 400 | `#579DFF` | The mark on dark surfaces (6.9:1 on Night) |
| Knot | `#CCE0FF` | The knot inside the app icon |
| Ink | `#1F2328` | The kit's text: GitHub's text colour (15.7:1 on white) |
| Logo ink | `#172B4D` | The wordmark and the one-colour logo (14.1:1 on white) |
| Paper | `#FFFFFF` | Light surfaces |
| Night | `#0D1117` | The kit's dark background: GitHub's dark page |

On dark backgrounds the mark takes Blue 400 and the wordmark `#F7F8F8`. In the app, the primary button stays `#0C66E4` with a white label in both themes, and links, focus and selection take GitHub's accent blue (`#0969DA`, `#4493F8` on dark).

The blue scale, Primer's neutral scales (Ink for light, Night for dark), GitHub's state colours and the contrast of every recommended pairing are in the brand sheet and in `tokens/`. The app has its own tokens in `src/theme.css`, which `tokens/tokens.css` mirrors; [`docs/development/design-system.md`](../docs/development/design-system.md) describes every token and component.

![Colour palette, scales and accessible pairings](preview/color.png)

## Type

- **Inter Variable** for the brand: the wordmark is Inter Display (`opsz 32`) at weight 650, and this kit and the social cards are set in Inter.
- **JetBrains Mono Variable** for code in the kit.

Both are open source (SIL Open Font License). The app itself is set in GitHub's system font stacks (San Francisco on Apple systems, Segoe UI on Windows) and downloads no fonts; see [the design system](../docs/development/design-system.md#6-typography).

![Type specimen and scale](preview/type.png)

## Design language

Familiar, GitHub-style surfaces and controls. The interface takes its look from GitHub in light and dark mode, and it is built from standard parts used the same way everywhere. [The design system](../docs/development/design-system.md) has the details.

- **Surfaces.** Boxes and hairlines: boxes, cards, lanes and fields have a 1 px border and 6 px corners. Board lanes are bordered wells and their cards bordered boxes, as in GitHub Projects. Menus, popovers and dialogs float at 12 px corners.
- **Buttons.** One primary button a view, in Blue. The default button is a light fill with a border, the invisible button has no fill until hovered, and the danger button is red text that turns solid red to confirm something irreversible.
- **State, tags and people.** An issue's state is a pill with an icon, as on GitHub: Open is green, Closed purple, Not planned and Duplicate grey. Tags are neutral outlined pills, and people are round avatars with initials. A lane is marked by a small status ring.
- **Blue means brand or act.** Primary buttons are Blue; links, focus and selection take GitHub's accent blue.

The mark's line, thread and knot belong to the logo. They are not drawn into the interface as connectors, dividers or decoration.

![Design language: surfaces, shape, state labels, controls and the board in light and dark](preview/language.png)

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
| App theme tokens | `src/theme.css` | Blue `#0C66E4` for the primary button and the sidebar tile, the logo's own colours for the sign-in lockup (`--brand-*`), and Primer's neutrals, which `tokens/tokens.css` mirrors |
| Docs | `docs/logo/`, `docs/favicon.svg`, `docs/docs.json` | `logo/threadline-logo.svg`, `-dark.svg`, `favicon/favicon.svg`, `#0C66E4` / `#579DFF` / `#0055CC` |
| macOS app | `macos/scripts/generate-icons.swift`, `macos/Sources/Threadline/BrandMark.swift` | The mark's three shapes on `#0C66E4` with `#CCE0FF` knot, monochrome menu-bar template and toolbar mark |
| Repository README | `README.md` | `logo/threadline-logo.svg`, `-dark.svg` |

## Changing the kit

Everything here is generated from [`src/`](src), so the files cannot drift apart:

- [`src/logo.mjs`](src/logo.mjs): the mark's geometry and the lockups.
- [`src/tokens.mjs`](src/tokens.mjs): colours, type, radii, shadows, motion. Keep them equal to `src/theme.css`, which the app reads.
- [`src/sheet.mjs`](src/sheet.mjs), [`src/social.mjs`](src/social.mjs): the brand sheet and the social cards.
- [`src/icons.mjs`](src/icons.mjs): the issue state icons and the few Lucide icons that the sheet and the social cards draw.
- [`src/wordmark.json`](src/wordmark.json): the wordmark's outline, written by [`tools/outline-wordmark.py`](tools/outline-wordmark.py).

```sh
node brand/build.mjs --svg   # vector files, tokens and index.html; no dependencies
node brand/build.mjs         # also PNG, ICO, social cards and previews
```

The full build renders with Chromium through Playwright, which is not a dependency of the app. Install it without saving it (`bun add --no-save playwright-core && bunx playwright-core install chromium`), and run `bun install` first so the build finds Inter and JetBrains Mono.

## Licence

The brand files are part of the project and under its [MIT licence](../LICENSE). Inter and JetBrains Mono are under the SIL Open Font License.
