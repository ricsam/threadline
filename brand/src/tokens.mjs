// Threadline brand tokens: the single source for brand/tokens/* and the brand sheet.
// Edit here, then run `node brand/build.mjs`.

// The brand hue: the blue of the logo, the app icon and the primary button (Atlassian's blue scale).
export const blue = {
  100: "#E9F2FF",
  200: "#CCE0FF",
  300: "#85B8FF",
  400: "#579DFF",
  500: "#388BFF",
  600: "#1D7AFC",
  700: "#0C66E4",
  800: "#0055CC",
  900: "#09326C",
  1000: "#082145",
};

// Neutrals in light: Primer's neutral scale (@primer/primitives), the greys of GitHub's light theme.
// 1 is the muted surface, 6 the border, 9 muted text, 13 text.
export const ink = {
  0: "#FFFFFF",
  1: "#F6F8FA",
  2: "#EFF2F5",
  3: "#E6EAEF",
  4: "#E0E6EB",
  5: "#DAE0E7",
  6: "#D1D9E0",
  7: "#C8D1DA",
  8: "#818B98",
  9: "#59636E",
  10: "#454C54",
  11: "#393F46",
  12: "#25292E",
  13: "#1F2328",
};

// Neutrals in dark: Primer's dark neutral scale, the layers of GitHub's dark theme.
// 0 is the darkest well, 1 the page, 2 cards and menus, 7 the border, 9 muted text, 12 text.
export const night = {
  0: "#010409",
  1: "#0D1117",
  2: "#151B23",
  3: "#212830",
  4: "#262C36",
  5: "#2A313C",
  6: "#2F3742",
  7: "#3D444D",
  8: "#656C76",
  9: "#9198A1",
  10: "#B7BDC8",
  11: "#D1D7E0",
  12: "#F0F6FC",
  13: "#FFFFFF",
};

// GitHub's state and semantic colours (Primer fgColor-* and bgColor-*-emphasis): text on light and on dark, the
// ring or dot on light (on dark it is the text colour), and the fill of a state label on light and on dark.
// Open is Primer's success, closed as completed its done.
export const status = {
  open: { light: "#1A7F37", dark: "#3FB950", dot: "#1F883D", fill: "#1F883D", "fill-dark": "#238636" },
  done: { light: "#8250DF", dark: "#AB7DF8", dot: "#8250DF", fill: "#8250DF", "fill-dark": "#8957E5" },
  neutral: { light: "#59636E", dark: "#9198A1", dot: "#818B98", fill: "#59636E", "fill-dark": "#656C76" },
  attention: { light: "#9A6700", dark: "#D29922", dot: "#BF8700", fill: "#9A6700", "fill-dark": "#9E6A03" },
  danger: { light: "#D1242F", dark: "#F85149", dot: "#CF222E", fill: "#CF222E", "fill-dark": "#DA3633" },
  accent: { light: "#0969DA", dark: "#4493F8", dot: "#0969DA", fill: "#0969DA", "fill-dark": "#1F6FEB" },
};

// Avatar and project-icon tones as the app draws them (Primer's display colours): [fill, text] on light and on dark.
export const tone = {
  blue: { light: ["#D1F0FF", "#005FCC"], dark: ["#001A47", "#4DA0FF"] },
  teal: { light: ["#C7F5EF", "#106E75"], dark: ["#041F25", "#1CB0AB"] },
  green: { light: ["#CAF7CA", "#2B6E3F"], dark: ["#122117", "#41B445"] },
  lime: { light: ["#FFEC9E", "#805900"], dark: ["#2E1A00", "#D3910D"] },
  orange: { light: ["#FFE7D1", "#A24610"], dark: ["#311708", "#ED8326"] },
  magenta: { light: ["#FFE5F1", "#B12F79"], dark: ["#2D1524", "#E57BB2"] },
};

export const brand = {
  blue: blue[700], // the mark, the app icon, primary buttons
  sky: blue[400], // the mark on dark surfaces
  knot: blue[200], // the knot inside the app icon
  ink: ink[13], // the kit's text: GitHub's default ink
  paper: ink[0],
  night: night[1], // the kit's dark background: GitHub's dark page
  // The logo keeps the colours it was drawn in: its wordmark on light and on dark, and the one-colour logo.
  "logo-ink": "#172B4D",
  "logo-paper": "#F7F8F8",
};

// What each role resolves to per theme. These mirror src/theme.css, which the app reads, under the same names.
export const semantic = {
  light: {
    "surface-page": ink[0],
    "surface-subtle": ink[1],
    "surface-inset": ink[1],
    "surface-card": ink[0],
    "surface-card-hover": ink[1],
    "surface-hover": "#818B981A",
    "surface-current": "#818B9826",
    "surface-selected": "#DDF4FF",
    "fill-neutral": "#818B981F",
    "control-bg": ink[1],
    "control-border": ink[6],
    "control-fg": ink[12],
    "control-icon": ink[9],
    "control-shadow": "0 1px 0 0 #1F23280A",
    "input-shadow": "inset 0 1px 0 0 #1F23280A",
    "button-primary-bg": blue[700],
    "button-primary-bg-hover": blue[800],
    "button-primary-bg-active": blue[900],
    "button-primary-border": "#1F232826",
    "button-primary-fg": "#FFFFFF",
    "button-danger-fg": status.danger.light,
    "text-primary": ink[13],
    "text-muted": ink[9],
    "border": ink[6],
    "border-input": ink[8],
    "accent": "#0969DA",
    "accent-emphasis-border": "#0969DA",
    "on-accent": "#FFFFFF",
    "focus-ring": "#0969DA",
    "underline-nav-active": "#FD8C73",
    "nav-current-indicator": "#0969DA",
    "avatar-border": "#1F232826",
    "elevation-raised": "0 1px 1px 0 #1F23280A, 0 1px 2px 0 #1F232808",
    "elevation-overlay": "0 0 0 1px #D1D9E080, 0 6px 12px -3px #25292E0A, 0 6px 18px 0 #25292E1F",
  },
  dark: {
    "surface-page": night[1],
    "surface-subtle": night[2],
    "surface-inset": night[0],
    "surface-card": night[2],
    "surface-card-hover": "#1B222C",
    "surface-hover": "#656C7633",
    "surface-current": "#656C7633",
    "surface-selected": "#388BFD1A",
    "fill-neutral": "#656C7633",
    "control-bg": night[3],
    "control-border": night[7],
    "control-fg": night[12],
    "control-icon": night[9],
    "control-shadow": "0 0 0 0 transparent",
    "input-shadow": "inset 0 1px 0 0 #0104093D",
    "button-primary-bg": blue[700],
    "button-primary-bg-hover": "#1A6FEA",
    "button-primary-bg-active": blue[800],
    "button-primary-border": "#FFFFFF26",
    "button-primary-fg": "#FFFFFF",
    "button-danger-fg": "#FA5E55",
    "text-primary": night[12],
    "text-muted": night[9],
    "border": night[7],
    "border-input": night[8],
    "accent": "#4493F8",
    "accent-emphasis-border": "#1F6FEB",
    "on-accent": "#FFFFFF",
    "focus-ring": "#1F6FEB",
    "underline-nav-active": "#F78166",
    "nav-current-indicator": "#1F6FEB",
    "avatar-border": "#FFFFFF26",
    "elevation-raised": "0 1px 1px 0 #01040999, 0 1px 3px 0 #01040999",
    "elevation-overlay": "0 0 0 1px #3D444D, 0 6px 12px -3px #01040966, 0 6px 18px 0 #01040966",
  },
};

export const font = {
  sans: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  // The app's own stacks: GitHub's system fonts and the system monospace. Nothing is downloaded.
  app: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
  "app-mono": 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};

// size px / line-height / tracking em / weight. Display and code are the kit's own (Inter Display, JetBrains Mono);
// the rest is the app's scale, which it sets in the system fonts.
export const type = {
  display: { size: 54, line: 1.08, tracking: -0.035, weight: 650, use: "The kit, landing headlines and social cards, never the app" },
  title: { size: 32, line: 1.25, tracking: 0, weight: 400, use: "The issue title on its page" },
  heading: { size: 20, line: 1.4, tracking: 0, weight: 600, use: "Page and collection titles, section headings" },
  subheading: { size: 16, line: 1.5, tracking: 0, weight: 600, use: "Dialog titles, box and card headings" },
  body: { size: 14, line: 1.429, tracking: 0, weight: 400, use: "Body, navigation, table cells; 500 for buttons and card titles" },
  small: { size: 12, line: 1.5, tracking: 0, weight: 400, use: "Keys, counts, dates, help text; 600 for state labels" },
  code: { size: 12, line: 1.667, tracking: 0, weight: 400, use: "Code in the kit (JetBrains Mono); the app uses the system monospace" },
};

// Primer's radii, under the names src/theme.css gives them.
export const radius = { xs: 3, sm: 6, md: 6, lg: 6, xl: 12, pill: 999 };
export const space = { "025": 2, "050": 4, "075": 6, 100: 8, 150: 12, 200: 16, 250: 20, 300: 24, 400: 32, 500: 40, 600: 48 };
// Elevation in light mode (Primer shadow-resting-small and shadow-floating-small); dark mode is in `semantic`.
export const shadow = {
  raised: semantic.light["elevation-raised"],
  overlay: semantic.light["elevation-overlay"],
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

export function tokensJson() {
  const color = (value) => ({ $type: "color", $value: value });
  const scale = (values) => Object.fromEntries(Object.entries(values).map(([step, value]) => [step, color(value)]));
  const dimension = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { $type: "dimension", $value: `${value}px` }]));
  return {
    $description: "Threadline brand tokens (W3C Design Tokens format). Generated by brand/build.mjs from brand/src/tokens.mjs.",
    color: {
      blue: scale(blue),
      ink: scale(ink),
      night: scale(night),
      brand: scale(brand),
      status: Object.fromEntries(Object.entries(status).map(([name, tones]) => [name, scale(tones)])),
      tone: Object.fromEntries(Object.entries(tone).map(([name, pair]) => [name, scale(toneSteps(pair))])),
      light: scale(semantic.light),
      dark: scale(semantic.dark),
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
${lines(scale("blue", blue))}

${lines(scale("ink", ink))}

${lines(scale("night", night))}

${lines(Object.entries(status).flatMap(([name, tones]) => scale(`status-${name}`, tones)))}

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

/* Semantic roles. Light is the default; dark applies to [data-theme="dark"], the attribute the app sets. */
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
