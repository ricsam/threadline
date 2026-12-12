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
- The knot is pale violet only inside the app icon. Everywhere else the mark is a single colour.

## Colour

One violet and a lot of quiet. Thread Violet is the brand and the colour of action: the logo, the app icon, primary buttons, links, the current selection and focus. Everything else stays quiet: neutrals with a lavender tint on a near-white page, a purple-black page in dark mode, and soft state colours that carry meaning only. The kit's Ink and Night are the app's own neutrals; the logo keeps its own ink.

| Name | Hex | Role |
| --- | --- | --- |
| Thread Violet | `#7050D9` | Brand: the logo, the app icon, primary buttons, links and focus (5.4:1 on white) |
| Lilac | `#A796FA` | The mark on dark surfaces (7.2:1 on Night) |
| Knot | `#DDD5FE` | The knot inside the app icon |
| Ink | `#282735` | The app's text (14.6:1 on white) |
| Paper | `#FFFFFF` | Cards and panels |
| Night | `#17151D` | The app's dark page |
| Logo ink | `#09090B` | The wordmark and the one-colour logo (19.8:1 on white) |

On dark backgrounds the mark takes Lilac and the wordmark `#FAFAFA`. In the app, the primary button is Thread Violet with a white label (`#7954D5` in dark mode), and links, focus and selection are violet: `#7050D9` on light, `#BEA4FF` on dark. The page is `#FCFCFD`, cards and panels white, and the sidebar and board lanes a pale lavender; in dark mode the page is `#17151D`, with cards at `#211E29` and the sidebar and lanes at `#282431`.

The violet scale, the app's neutrals (Ink for light, Night for dark, named by what they do), the state colours and the contrast of every recommended pairing are in the brand sheet and in `tokens/`. The app has its own tokens in `src/theme.css`; the semantic roles in `tokens/tokens.css` mirror them role for role, under the same names. [`docs/development/design-system.md`](../docs/development/design-system.md) describes every token and component.

![Colour palette, scales and accessible pairings](preview/color.png)

## Type

- **Inter** for the brand and the app. The wordmark is Inter Display (`opsz 32`) at weight 650, and this kit and the social cards are set in Inter Variable.
- **JetBrains Mono Variable** for code in the kit.

Both are open source (SIL Open Font License). The app ships Inter as well (Inter Variable, from the same `@fontsource-variable/inter` package), so it is set in Inter on every device, with the system's own face (San Francisco on Apple systems, Segoe UI on Windows) standing in until it loads and the system monospace for code. Its scale is short, 11 to 26 px with weights from 400 to 650, and hierarchy comes from weight before size; see [the design system](../docs/development/design-system.md).

![Type specimen and scale](preview/type.png)

## Design language

Soft surfaces, one violet. The interface is calm and a little warm: lavender-tinted neutrals, white cards with soft borders, rounded corners and gentle shadows, in light mode and in a purple-black dark mode. [The design system](../docs/development/design-system.md) has the details.

- **Surfaces.** Cards and boxes are white with a 1 px lavender border and 7 px corners; the board's lanes are lavender wells with 8 px corners that hold the cards. Shadows are soft and tinted violet: faint under cards, deeper under menus, popovers and toasts, which float at 10 px corners, and deepest under dialogs, the search dialog and bottom sheets, at 12 px.
- **Buttons and fields.** One primary button a view, in Thread Violet with a white label. Secondary buttons are white with a soft border, quiet buttons have no fill until hovered, and the solid red button is kept for what cannot be undone. List and Board are a segmented switch. Fields have a soft lavender edge and take a violet edge and a soft violet halo when focused; checkboxes have a firmer 3:1 edge.
- **State, tags and people.** An issue's state is a tinted pill with its icon before the word: a circle with a dot for Open, in green; a ticked circle for Closed, in violet; a slashed circle for Not planned and Duplicate, in grey; a padlock for a draft. Among a closed card's tags on the board, a small Closed tag carries the same icon. Tags are small lavender chips, counts sit in lavender chips, and people are round avatars in soft tones. A lane is marked by a small coloured dot before its name, and its count.
- **Violet means act or brand.** Primary buttons, links, the current selection and focus are violet, and so are the logo and the app icon. The one violet state is Closed, as a tint.

The mark's line, thread and knot belong to the logo and to the brand's own pictures: the thread illustration on the social cards and the thread motif on the sign-in page. Inside the working interface they are not drawn as connectors, dividers or decoration.

![Design language: surfaces, shape, state, tags, controls and the board in light and dark](preview/language.png)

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
<meta name="theme-color" content="#7050D9">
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
| App sidebar and sign-in | `src/components/brand.tsx`, `src/App.tsx`, `src/pages/auth.tsx` | App icon tile (sidebar), horizontal logo lockup and thread motif (sign-in) |
| App favicon, manifest and link previews | `index.html`, `public/` | `favicon/` (`favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, PWA icons), `social/og-card.png` |
| App theme tokens | `src/theme.css` | Thread Violet `#7050D9` for the primary button, links and focus; the logo's own colours for the sidebar tile and the sign-in lockup (`--brand-*`); and the app's lavender neutrals, which `tokens/tokens.css` mirrors |
| Docs | `docs/logo/`, `docs/favicon.svg`, `docs/docs.json` | `logo/threadline-logo.svg`, `-dark.svg`, `favicon/favicon.svg`, `#7050D9` / `#A796FA` / `#5838B4` |
| macOS app | `macos/scripts/generate-icons.swift`, `macos/Sources/Threadline/BrandMark.swift` | The mark's three shapes on `#7050D9` with a `#DDD5FE` knot, monochrome menu-bar template and toolbar mark |
| Repository README | `README.md` | `logo/threadline-logo.svg`, `-dark.svg` |

## Changing the kit

Everything here is generated from [`src/`](src), so the files cannot drift apart:

- [`src/logo.mjs`](src/logo.mjs): the mark's geometry and the lockups.
- [`src/tokens.mjs`](src/tokens.mjs): colours, type, radii, shadows, motion. Its semantic roles are the app's own, role for role: when `src/theme.css` changes, change them with it. Ink, Night, the state colours and the tones are taken from those roles.
- [`src/sheet.mjs`](src/sheet.mjs), [`src/social.mjs`](src/social.mjs): the brand sheet and the social cards.
- [`src/icons.mjs`](src/icons.mjs): the issue state icons and the few other Lucide icons that the sheet draws.
- [`src/wordmark.json`](src/wordmark.json): the wordmark's outline, written by [`tools/outline-wordmark.py`](tools/outline-wordmark.py).

```sh
node brand/build.mjs --svg   # vector files, tokens and index.html; no dependencies
node brand/build.mjs         # also PNG, ICO, social cards and previews
```

The full build renders with Chromium through Playwright, which is not a dependency of the app. Install it without saving it (`bun add --no-save playwright-core && bunx playwright-core install chromium`), and run `bun install` first so the build finds Inter and JetBrains Mono.

## Licence

The brand files are part of the project and under its [MIT licence](../LICENSE). Inter and JetBrains Mono are under the SIL Open Font License.
