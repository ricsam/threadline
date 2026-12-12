// Threadline brand tokens: the single source for brand/tokens/* and the brand sheet.
// Edit here, then run `node brand/build.mjs`.

// Thread Violet: the brand hue of the logo, the app icon, the primary button and every accent.
export const violet = {
  50: "#F6F4FF",
  100: "#EDE9FE",
  200: "#DDD5FE",
  300: "#C4B8FC",
  400: "#A796FA",
  500: "#8769F0",
  600: "#7050D9",
  700: "#5838B4",
  800: "#452C8F",
  900: "#322169",
  950: "#1C1140",
};

// What each role resolves to per theme. These mirror src/theme.css, which the app reads, role for role and under
// the same names: every colour, shadow and elevation role. Its fonts, radii and sizes are in `font`, `type` and
// `radius` below. When src/theme.css changes, change these with it.
export const semantic = {
  light: {
    "surface-page": "#FCFCFD",
    "surface-sidebar": "#F6F5F9",
    "surface-subtle": "#F6F5F9",
    "surface-inset": "#F5F2F8",
    "surface-panel": "#FFFFFF",
    "surface-card": "#FFFFFF",
    "surface-card-hover": "#FDFCFF",
    "surface-row-hover": "#FCFAFF",
    "surface-table-header": "#FAF8FD",
    "surface-overlay": "#FFFFFF",
    "surface-input": "#FFFFFF",
    "surface-hover": "#EEEBF4",
    "surface-active": "#E7E2F0",
    "surface-current": "#EAE4F8",
    "surface-selected": "#F4EFFF",
    "surface-selected-hover": "#ECE5FD",

    "fill-neutral": "#6450961A",
    "fill-neutral-hover": "#6450962B",
    "fill-neutral-pressed": "#6450963B",
    "fill-disabled": "#F1EFF5",
    "segment-track": "#F5F2F9",
    "segment-border": "#E5DEEE",
    "segment-selected-bg": "#FFFFFF",
    "segment-selected-border": "transparent",
    "segment-selected-shadow": "0 1px 3px #32164315",
    "tag-bg": "#F3EFF8",
    "tag-border": "#ECE5F4",
    "tag-fg": "#76608F",
    "tag-hover-bg": "#E9E1F6",
    "tag-hover-border": "#D2C3EA",
    "story-surface": "#F1EDF8",
    "story-ink": "#4C395E",
    "prose-link": "#7C3AED",
    "prose-quote-border": "#C4B5FD",
    "prose-code-bg": "#F1F1F4",
    "prose-pre-bg": "#F4F4F6",
    "prose-rule": "#E4E4E7",
    "prose-table-header": "#FAFAFA",
    "chip-bg": "#EDE9FE",
    "chip-fg": "#6D28D9",
    "editor-bar-bg": "#FAFAFB",
    "editor-rule": "#F0F0F3",
    "filter-chip-bg": "#F2EDFC",
    "filter-chip-border": "#DDD5ED",
    "filter-chip-fg": "#594387",
    "filter-chip-hover": "#E8DEF9",

    "control-bg": "#FFFFFF",
    "control-bg-hover": "#F6F5FA",
    "control-bg-active": "#EEEBF4",
    "control-border": "#DEDDE5",
    "control-fg": "#494454",
    "control-icon": "#787383",
    "control-shadow": "0 1px 2px #241B3510",
    "input-shadow": "0 0 0 0 transparent",

    "button-primary-bg": "#7050D9",
    "button-primary-bg-hover": "#6040C5",
    "button-primary-bg-active": "#5838B4",
    "button-primary-bg-disabled": "#B9A8EC",
    "button-primary-border": "#6947D0",
    "button-primary-fg": "#FFFFFF",
    "button-primary-fg-disabled": "#FFFFFFD9",
    "button-primary-shadow": "0 1px 2px #3223691A",

    "text-primary": "#282735",
    "text-prose": "#3F3F46",
    "text-secondary": "#625970",
    "text-muted": "#6E677D",
    "text-disabled": "#A09AA9",
    "text-selected": "#6447C4",

    "border": "#E6E2ED",
    "border-subtle": "#EEE8F4",
    "border-strong": "#CBBCE7",
    "border-input": "#958AA6",

    "brand-mark": "#7050D9",
    "brand-line": "#7050D9",
    "brand-wordmark": "#09090B",
    "brand-knot": "#DDD5FE",
    "accent": "#7050D9",
    "accent-hover": "#6040C5",
    "accent-solid": "#7050D9",
    "accent-solid-hover": "#6040C5",
    "accent-surface": "#F1EDFB",
    "accent-border": "#CBBCE7",
    "quiet-accent-bg": "#F2EDFC",
    "quiet-accent-border": "#DED5F0",
    "quiet-accent-fg": "#6A4FB0",
    "accent-emphasis-border": "#7050D9",
    "on-accent": "#FFFFFF",
    "focus-ring": "#A48BE7",
    "focus-glow": "#7957D51F",
    "selection-bg": "#7050D93D",
    "selection-fg": "#282735",

    "scrollbar-thumb": "#CBBCE7B3",
    "scrollbar-thumb-hover": "#A48BE7",

    "highlight-bg": "#FDE8A8",

    "status-success": "#2F7A5F",
    "status-success-dot": "#8DBFA7",
    "status-success-surface": "#E8F5EF",
    "status-success-border": "#CFE9DD",
    "status-success-emphasis": "#2F7A5F",

    "status-done": "#6447C4",
    "status-done-dot": "#A48BE7",
    "status-done-surface": "#F0EBFC",
    "status-done-border": "#DFD5F7",
    "status-done-emphasis": "#7050D9",

    "status-warning": "#A45B0F",
    "status-warning-dot": "#D5B576",
    "status-warning-surface": "#FCF3E6",
    "status-warning-border": "#ECD3A8",

    "status-severe-dot": "#E0A27A",
    "status-severe-surface": "#FBEFE6",

    "status-danger": "#AB3548",
    "status-danger-dot": "#E3A3AD",
    "status-danger-surface": "#FFF3F3",
    "status-danger-border": "#F0C5C8",

    "status-info": "#1756A9",
    "status-info-dot": "#93B4DD",
    "status-info-surface": "#EAF2FF",
    "status-info-border": "#C5D8F0",

    "status-neutral": "#59636E",
    "status-neutral-dot": "#B8ADCA",
    "status-neutral-surface": "#EFF1F3",
    "status-neutral-border": "#D8DEE4",
    "status-neutral-emphasis": "#59636E",

    "status-draft": "#5E596B",
    "status-draft-surface": "#F1EFF5",
    "status-draft-border": "#DDD9E5",

    "lane-todo-dot": "#AB96D0",
    "lane-progress-dot": "#D5B576",
    "lane-done-dot": "#8DBFA7",

    "danger-solid": "#B42340",
    "danger-solid-hover": "#9C1C35",
    "danger-solid-border": "#A11F39",
    "button-danger-fg": "#FFFFFF",
    "on-danger": "#FFFFFF",

    "tone-violet-bg": "#EFEBFA",
    "tone-violet-fg": "#6D55B8",
    "tone-blue-bg": "#E7F1F6",
    "tone-blue-fg": "#386A83",
    "tone-green-bg": "#E5F3EC",
    "tone-green-fg": "#2F7A5F",
    "tone-amber-bg": "#F8EEE2",
    "tone-amber-fg": "#8A5A1F",
    "tone-rose-bg": "#F9E9EF",
    "tone-rose-fg": "#A3405F",
    "tone-slate-bg": "#ECEEF1",
    "tone-slate-fg": "#59636E",
    "avatar-border": "#6450961F",

    "elevation-raised": "0 1px 3px #39204D0D",
    "elevation-hover": "0 5px 18px #4C2A7610",
    "elevation-overlay": "0 0 0 1px #DDD6E8, 0 10px 35px #20133326",
    "elevation-dialog": "0 24px 100px #20152D40",
    "overlay": "#21172E65",

    "tooltip-surface": "#172033",
    "tooltip-text": "#F8FAFC",
    "tooltip-border": "#46516A",
    "chart-created": "#7050D9",
    "chart-closed": "#147D70",
    "chart-reopened": "#B76510",
  },
  dark: {
    "surface-page": "#17151D",
    "surface-sidebar": "#282431",
    "surface-subtle": "#282431",
    "surface-inset": "#282431",
    "surface-panel": "#211E29",
    "surface-card": "#211E29",
    "surface-card-hover": "#262230",
    "surface-row-hover": "#262230",
    "surface-table-header": "#211E29",
    "surface-overlay": "#211E29",
    "surface-input": "#211E29",
    "surface-hover": "#342E41",
    "surface-active": "#3A3349",
    "surface-current": "#3C3054",
    "surface-selected": "#2F2742",
    "surface-selected-hover": "#3A3052",

    "fill-neutral": "#C8B4FF18",
    "fill-neutral-hover": "#C8B4FF26",
    "fill-neutral-pressed": "#C8B4FF33",
    "fill-disabled": "#2B2734",
    "segment-track": "#282431",
    "segment-border": "#40384D",
    "segment-selected-bg": "#211E29",
    "segment-selected-border": "transparent",
    "segment-selected-shadow": "0 1px 3px #00000030",
    "tag-bg": "#282431",
    "tag-border": "#40384D",
    "tag-fg": "#AFA3BF",
    "tag-hover-bg": "#342E41",
    "tag-hover-border": "#77658F",
    "story-surface": "#282431",
    "story-ink": "#EEEAF5",
    "prose-link": "#BEA4FF",
    "prose-quote-border": "#40384D",
    "prose-code-bg": "#282431",
    "prose-pre-bg": "#282431",
    "prose-rule": "#40384D",
    "prose-table-header": "#211E29",
    "chip-bg": "#3C3054",
    "chip-fg": "#BEA4FF",
    "editor-bar-bg": "#211E29",
    "editor-rule": "#40384D",
    "filter-chip-bg": "#3C3054",
    "filter-chip-border": "#40384D",
    "filter-chip-fg": "#CCC3D9",
    "filter-chip-hover": "#45385F",

    "control-bg": "#211E29",
    "control-bg-hover": "#342E41",
    "control-bg-active": "#3C3054",
    "control-border": "#40384D",
    "control-fg": "#EEEAF5",
    "control-icon": "#CCC3D9",
    "control-shadow": "0 1px 2px #00000030",
    "input-shadow": "0 0 0 0 transparent",

    "button-primary-bg": "#7954D5",
    "button-primary-bg-hover": "#825CDD",
    "button-primary-bg-active": "#6A47C4",
    "button-primary-bg-disabled": "#4A3A78",
    "button-primary-border": "#77658F",
    "button-primary-fg": "#FFFFFF",
    "button-primary-fg-disabled": "#FFFFFF99",
    "button-primary-shadow": "0 1px 2px #00000030",

    "text-primary": "#EEEAF5",
    "text-prose": "#EEEAF5",
    "text-secondary": "#CCC3D9",
    "text-muted": "#AFA3BF",
    "text-disabled": "#77658F",
    "text-selected": "#BEA4FF",

    "border": "#40384D",
    "border-subtle": "#40384DB3",
    "border-strong": "#77658F",
    "border-input": "#6B5F80",

    "brand-mark": "#7050D9",
    "brand-line": "#A796FA",
    "brand-wordmark": "#FAFAFA",
    "brand-knot": "#DDD5FE",
    "accent": "#BEA4FF",
    "accent-hover": "#D3BFFF",
    "accent-solid": "#7954D5",
    "accent-solid-hover": "#825CDD",
    "accent-surface": "#2E2742",
    "accent-border": "#5E4D80",
    "quiet-accent-bg": "#282431",
    "quiet-accent-border": "#40384D",
    "quiet-accent-fg": "#AFA3BF",
    "accent-emphasis-border": "#BEA4FF",
    "on-accent": "#FFFFFF",
    "focus-ring": "#BD9CF4",
    "focus-glow": "#B38AF433",
    "selection-bg": "#BEA4FF4D",
    "selection-fg": "#FFFFFF",

    "scrollbar-thumb": "#77658F99",
    "scrollbar-thumb-hover": "#8F7CAB",

    "highlight-bg": "#EFBF7959",

    "status-success": "#83D9B5",
    "status-success-dot": "#83D9B5",
    "status-success-surface": "#203A32",
    "status-success-border": "#386452",
    "status-success-emphasis": "#2F7A5F",

    "status-done": "#BEA4FF",
    "status-done-dot": "#BEA4FF",
    "status-done-surface": "#2E2742",
    "status-done-border": "#4D3F6B",
    "status-done-emphasis": "#7954D5",

    "status-warning": "#EFBF79",
    "status-warning-dot": "#EFBF79",
    "status-warning-surface": "#3D3020",
    "status-warning-border": "#796039",

    "status-severe-dot": "#F0A77A",
    "status-severe-surface": "#3D2A20",

    "status-danger": "#FF9AA9",
    "status-danger-dot": "#FF9AA9",
    "status-danger-surface": "#422730",
    "status-danger-border": "#824352",

    "status-info": "#99C5FF",
    "status-info-dot": "#99C5FF",
    "status-info-surface": "#25364C",
    "status-info-border": "#41658A",

    "status-neutral": "#BDC6D2",
    "status-neutral-dot": "#77658F",
    "status-neutral-surface": "#2D333D",
    "status-neutral-border": "#4A5462",
    "status-neutral-emphasis": "#4A5462",

    "status-draft": "#CCC3D9",
    "status-draft-surface": "#282431",
    "status-draft-border": "#40384D",

    "lane-todo-dot": "#77658F",
    "lane-progress-dot": "#EFBF79",
    "lane-done-dot": "#83D9B5",

    "danger-solid": "#B3384F",
    "danger-solid-hover": "#C2425A",
    "danger-solid-border": "#D4687C",
    "button-danger-fg": "#FFFFFF",
    "on-danger": "#FFFFFF",

    "tone-violet-bg": "#2E2742",
    "tone-violet-fg": "#C4B5FD",
    "tone-blue-bg": "#1F2E38",
    "tone-blue-fg": "#9CC8DC",
    "tone-green-bg": "#1D3229",
    "tone-green-fg": "#83D9B5",
    "tone-amber-bg": "#382A1B",
    "tone-amber-fg": "#E8B878",
    "tone-rose-bg": "#3A2230",
    "tone-rose-fg": "#F2A5BD",
    "tone-slate-bg": "#2A2F37",
    "tone-slate-fg": "#BDC6D2",
    "avatar-border": "#FFFFFF1F",

    "elevation-raised": "0 2px 3px #00000030",
    "elevation-hover": "0 5px 18px #00000040",
    "elevation-overlay": "0 0 0 1px #40384D, 0 10px 35px #00000066",
    "elevation-dialog": "0 0 0 1px #40384D, 0 24px 100px #00000088",
    "overlay": "#09060FB3",

    "tooltip-surface": "#EEEAF5",
    "tooltip-text": "#211E29",
    "tooltip-border": "#BCB1CC",
    "chart-created": "#BEA4FF",
    "chart-closed": "#83D9B5",
    "chart-reopened": "#EFBF79",
  },
};

const light = semantic.light;
const dark = semantic.dark;

// The app's neutrals, all with a lavender tint, named by what they do: Ink in light, Night in dark.
const neutrals = (theme) => ({
  page: theme["surface-page"],
  panel: theme["surface-panel"],
  subtle: theme["surface-subtle"],
  lane: theme["surface-inset"],
  hover: theme["surface-hover"],
  border: theme.border,
  strong: theme["border-strong"],
  input: theme["border-input"],
  muted: theme["text-muted"],
  secondary: theme["text-secondary"],
  text: theme["text-primary"],
});
export const ink = neutrals(light);
export const night = neutrals(dark);

// Issue states and the other statuses as the app draws them, by name: text on a tinted surface inside a tinted edge
// (a pill for states), and a dot; `-dark` for the dark theme. Open is the app's green (its `status-success` roles),
// Closed its violet (`status-done`).
const tones = (role) => {
  const pick = (theme, suffix) => theme[`status-${role}${suffix}`];
  const entries = [["text", ""], ["surface", "-surface"], ["border", "-border"], ["dot", "-dot"]].filter(([, suffix]) => pick(light, suffix));
  return Object.fromEntries([
    ...entries.map(([name, suffix]) => [name, pick(light, suffix)]),
    ...entries.map(([name, suffix]) => [`${name}-dark`, pick(dark, suffix)]),
  ]);
};
export const state = {
  open: tones("success"),
  closed: tones("done"),
  "not-planned": tones("neutral"),
  draft: tones("draft"),
  warning: tones("warning"),
  danger: tones("danger"),
  info: tones("info"),
};

// The dot before a lane's name, by what the lane holds.
export const lane = {
  todo: { light: light["lane-todo-dot"], dark: dark["lane-todo-dot"] },
  "in-progress": { light: light["lane-progress-dot"], dark: dark["lane-progress-dot"] },
  done: { light: light["lane-done-dot"], dark: dark["lane-done-dot"] },
};

// Avatar and project-icon tones as the app draws them: [fill, text] on light and on dark.
export const tone = Object.fromEntries(["violet", "blue", "green", "amber", "rose", "slate"].map((name) => [name, {
  light: [light[`tone-${name}-bg`], light[`tone-${name}-fg`]],
  dark: [dark[`tone-${name}-bg`], dark[`tone-${name}-fg`]],
}]));

export const brand = {
  violet: violet[600], // Thread Violet: the mark, the app icon, primary buttons, links and focus
  lilac: violet[400], // the mark on dark surfaces
  knot: violet[200], // the knot inside the app icon
  ink: ink.text, // the app's text
  paper: "#FFFFFF",
  night: night.page, // the app's dark page
  // The logo keeps the colours it was drawn in: its wordmark on light and on dark, and the one-colour logo.
  "logo-ink": "#09090B",
  "logo-paper": "#FAFAFA",
};

export const font = {
  sans: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  // The app's own stacks (src/theme.css): Inter where it is installed, otherwise the system's face, and the system
  // monospace. The app downloads no fonts.
  app: '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  "app-mono": 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};

// size px / line-height / tracking em / weight. Display and code are the kit's own (Inter Display, JetBrains Mono);
// the rest is the app's scale under its names in src/theme.css (--font-title-large and so on).
const line = (size, height) => Math.round((height / size) * 1000) / 1000;
export const type = {
  display: { size: 54, line: 1.08, tracking: -0.035, weight: 650, use: "The kit, landing headlines and social cards" },
  "title-large": { size: 26, line: line(26, 34), tracking: 0, weight: 650, use: "The issue title on its page" },
  "heading-large": { size: 20, line: line(20, 28), tracking: 0, weight: 650, use: "Page and collection titles" },
  "heading-medium": { size: 16, line: line(16, 24), tracking: 0, weight: 600, use: "Dialog titles, section headings" },
  "heading-small": { size: 15, line: line(15, 22), tracking: 0, weight: 600, use: "Box and card headings" },
  "heading-xsmall": { size: 13, line: line(13, 20), tracking: 0, weight: 600, use: "Project card titles, form legends" },
  "heading-xxsmall": { size: 11, line: line(11, 16), tracking: 0, weight: 600, use: "Menu headings and group labels" },
  body: { size: 14, line: line(14, 20), tracking: 0, weight: 400, use: "Body text, issue titles in lists and on cards" },
  ui: { size: 13, line: line(13, 20), tracking: 0, weight: 550, use: "Buttons, labels and names" },
  "body-small": { size: 12, line: line(12, 18), tracking: 0, weight: 400, use: "Metadata, issue keys, counts, help text" },
  code: { size: 12.5, line: 1.5, tracking: 0, weight: 450, use: "Code in the kit (JetBrains Mono); the app uses the system monospace" },
};

// The app's radii, under the names src/theme.css gives them.
export const radius = { xs: 4, sm: 7, md: 8, lg: 10, xl: 12, full: 999 };
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48, 16: 64 };
// Elevation in light mode; dark mode is in `semantic`.
export const shadow = {
  raised: light["elevation-raised"],
  hover: light["elevation-hover"],
  overlay: light["elevation-overlay"],
  dialog: light["elevation-dialog"],
};
export const motion = {
  fast: "120ms",
  base: "200ms",
  ease: "ease",
};

// ---- WCAG contrast helpers (used by the brand sheet and the build's checks) ----
const channel = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
export function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => channel(parseInt(hex.slice(index, index + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---- Serializers ----
const toneSteps = ({ light, dark }) => ({ fill: light[0], text: light[1], "fill-dark": dark[0], "text-dark": dark[1] });
const colorType = (value) => (/^#|^transparent$/.test(value) ? "color" : "shadow");

export function tokensJson() {
  const color = (value) => ({ $type: "color", $value: value });
  const scale = (values) => Object.fromEntries(Object.entries(values).map(([step, value]) => [step, color(value)]));
  const roles = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { $type: colorType(value), $value: value }]));
  const dimension = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { $type: "dimension", $value: `${value}px` }]));
  return {
    $description: "Threadline brand tokens (W3C Design Tokens format). Generated by brand/build.mjs from brand/src/tokens.mjs.",
    color: {
      violet: scale(violet),
      ink: scale(ink),
      night: scale(night),
      brand: scale(brand),
      state: Object.fromEntries(Object.entries(state).map(([name, tones]) => [name, scale(tones)])),
      lane: Object.fromEntries(Object.entries(lane).map(([name, dots]) => [name, scale(dots)])),
      tone: Object.fromEntries(Object.entries(tone).map(([name, pair]) => [name, scale(toneSteps(pair))])),
      light: roles(semantic.light),
      dark: roles(semantic.dark),
    },
    font: {
      family: Object.fromEntries(Object.entries(font).map(([name, value]) => [name, { $type: "fontFamily", $value: value }])),
      style: Object.fromEntries(Object.entries(type).map(([name, style]) => [name, {
        $type: "typography",
        $description: style.use,
        $value: {
          fontFamily: name === "code" ? "{font.family.mono}" : name === "display" ? "{font.family.sans}" : "{font.family.app}",
          fontSize: `${style.size}px`,
          fontWeight: style.weight,
          lineHeight: style.line,
          letterSpacing: `${style.tracking}em`,
        },
      }])),
    },
    radius: dimension(radius),
    space: dimension(space),
    shadow: Object.fromEntries(Object.entries(shadow).map(([name, value]) => [name, { $type: "shadow", $value: value }])),
    motion: {
      fast: { $type: "duration", $value: motion.fast },
      base: { $type: "duration", $value: motion.base },
      ease: { $type: "cubicBezier", $value: [0.25, 0.1, 0.25, 1] },
    },
  };
}

export function tokensCss() {
  const lines = (entries, indent = "  ") => entries.map(([name, value]) => `${indent}--tl-${name}: ${value};`).join("\n");
  const scale = (prefix, values) => Object.entries(values).map(([step, value]) => [`${prefix}-${step}`, value]);
  return `/* Threadline brand tokens. Generated by brand/build.mjs from brand/src/tokens.mjs: do not edit. */
:root {
${lines(scale("violet", violet))}

${lines(scale("ink", ink))}

${lines(scale("night", night))}

${lines(Object.entries(state).flatMap(([name, tones]) => scale(`state-${name}`, tones)))}

${lines(Object.entries(lane).flatMap(([name, dots]) => scale(`lane-${name}`, dots)))}

${lines(Object.entries(tone).flatMap(([name, pair]) => scale(`tone-${name}`, toneSteps(pair))))}

${lines(Object.entries(font).map(([name, value]) => [`font-${name}`, value]))}
${lines(Object.entries(type).flatMap(([name, style]) => [
    [`text-${name}-size`, `${style.size}px`],
    [`text-${name}-line`, style.line],
    [`text-${name}-tracking`, `${style.tracking}em`],
    [`text-${name}-weight`, style.weight],
  ]))}

${lines(Object.entries(radius).map(([name, value]) => [`radius-${name}`, `${value}px`]))}
${lines(Object.entries(space).map(([name, value]) => [`space-${name}`, `${value}px`]))}
${lines(Object.entries(shadow).map(([name, value]) => [`shadow-${name}`, value]))}
${lines([["motion-fast", motion.fast], ["motion-base", motion.base], ["motion-ease", motion.ease]])}
}

/* Semantic roles: the app's own (src/theme.css), under the same names. Light is the default; dark applies to
   [data-theme="dark"], the attribute the app sets. */
:root {
  color-scheme: light;
${lines(Object.entries(semantic.light))}
}
:root[data-theme="dark"], [data-theme="dark"] {
  color-scheme: dark;
${lines(Object.entries(semantic.dark))}
}
`;
}
