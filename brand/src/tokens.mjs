// Threadline brand tokens: the single source for brand/tokens/* and the brand sheet.
// Edit here, then run `node brand/build.mjs`.

// The brand hue: Atlassian Design System blue, in its brand roles.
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

// Neutrals: the blue-grey of the Atlassian Design System (2024).
export const ink = {
  0: "#FFFFFF",
  100: "#F7F8F9",
  200: "#F1F2F4",
  300: "#DCDFE4",
  400: "#B3B9C4",
  500: "#8590A2",
  600: "#758195",
  700: "#626F86",
  800: "#44546F",
  900: "#2C3E5D",
  1000: "#172B4D",
  1100: "#091E42",
};

// Dark surfaces: near-black neutral layers in the manner of Linear, never an inversion of the light ones.
// The sidebar is the darkest; the page, quiet panels, raised cards and hovered cards step up from it.
export const night = {
  sidebar: "#08090A",
  page: "#0F1011",
  subtle: "#141516",
  panel: "#1C1C1F",
  hover: "#232326",
};

// Semantic colours: text on light, text on dark, and the icon or dot.
export const status = {
  success: { light: "#216E4E", dark: "#7EE2B8", dot: "#22A06B" },
  warning: { light: "#A54800", dark: "#F5CD47", dot: "#E56910" },
  danger: { light: "#AE2E24", dark: "#FD9891", dot: "#C9372C" },
  info: { light: "#0055CC", dark: "#85B8FF", dot: "#1D7AFC" },
};

export const brand = {
  blue: blue[700], // the mark, the app icon, primary buttons, links, selection
  sky: blue[400], // the mark, links and focus on dark surfaces
  knot: blue[200], // the knot inside the app icon
  ink: ink[1000],
  paper: ink[0],
  night: night.page,
};

// What each role resolves to per theme. These mirror src/theme.css, which the app reads.
export const semantic = {
  light: {
    "bg": ink[0],
    "bg-sidebar": ink[0],
    "bg-subtle": ink[100],
    "bg-panel": ink[0],
    "bg-hover": ink[200],
    "bg-selected": blue[100],
    "border": "rgba(9, 30, 66, 0.14)",
    "border-strong": ink[600],
    "border-input": ink[500],
    "text": ink[1000],
    "text-prose": ink[1000],
    "text-secondary": ink[800],
    "text-muted": ink[700],
    "accent": blue[700],
    "accent-hover": blue[800],
    "accent-solid": blue[700],
    "accent-solid-hover": blue[800],
    "accent-solid-pressed": blue[900],
    "accent-surface": blue[100],
    "accent-border": blue[300],
    "on-accent": "#FFFFFF",
    "focus-ring": blue[500],
    "fill-neutral": "rgba(9, 30, 66, 0.06)",
    "fill-neutral-hover": "rgba(9, 30, 66, 0.14)",
  },
  dark: {
    "bg": night.page,
    "bg-sidebar": night.sidebar,
    "bg-subtle": night.subtle,
    "bg-panel": night.panel,
    "bg-hover": "rgba(255, 255, 255, 0.06)",
    "bg-selected": "rgba(87, 157, 255, 0.14)",
    "border": "rgba(255, 255, 255, 0.08)",
    "border-strong": "rgba(255, 255, 255, 0.36)",
    "border-input": "rgba(255, 255, 255, 0.36)",
    "text": "#F7F8F8",
    "text-prose": "#D0D6E0",
    "text-secondary": "#C2C7D0",
    "text-muted": "#8A8F98",
    "accent": blue[400],
    "accent-hover": blue[300],
    "accent-solid": blue[700],
    "accent-solid-hover": "#1A6FEA",
    "accent-solid-pressed": blue[800],
    "accent-surface": "rgba(87, 157, 255, 0.14)",
    "accent-border": "rgba(87, 157, 255, 0.34)",
    "on-accent": "#FFFFFF",
    "focus-ring": blue[400],
    "fill-neutral": "rgba(255, 255, 255, 0.06)",
    "fill-neutral-hover": "rgba(255, 255, 255, 0.10)",
  },
};

export const font = {
  sans: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

// size px / line-height / tracking em / weight. Display is for the kit, docs and social cards; the rest is the app's scale.
export const type = {
  display: { size: 54, line: 1.08, tracking: -0.035, weight: 650, use: "Landing headlines and social cards, never the app" },
  title: { size: 24, line: 1.167, tracking: -0.012, weight: 600, use: "Page titles, issue titles" },
  heading: { size: 20, line: 1.2, tracking: -0.008, weight: 600, use: "Dialog titles, section headings" },
  subheading: { size: 16, line: 1.25, tracking: 0, weight: 600, use: "Panel and card headings" },
  body: { size: 14, line: 1.429, tracking: 0, weight: 400, use: "Default UI and prose; 500 for buttons and navigation" },
  small: { size: 12, line: 1.333, tracking: 0, weight: 400, use: "Metadata, issue keys, help text; 600 for field labels and lozenges" },
  code: { size: 12, line: 1.667, tracking: 0, weight: 400, use: "Code only (JetBrains Mono)" },
};

export const radius = { xs: 2, sm: 4, md: 6, lg: 8, xl: 12, pill: 999 };
export const space = { "025": 2, "050": 4, "075": 6, 100: 8, 150: 12, 200: 16, 250: 20, 300: 24, 400: 32, 500: 40, 600: 48 };
// Elevation in light mode; dark mode replaces the shadow with a hairline ring (see src/theme.css).
export const shadow = {
  raised: "0 1px 1px rgba(9, 30, 66, 0.25), 0 0 1px rgba(9, 30, 66, 0.31)",
  overlay: "0 8px 12px rgba(9, 30, 66, 0.15), 0 0 1px rgba(9, 30, 66, 0.31)",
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
      light: scale(semantic.light),
      dark: scale(semantic.dark),
    },
    font: {
      family: { sans: { $type: "fontFamily", $value: font.sans }, mono: { $type: "fontFamily", $value: font.mono } },
      style: Object.fromEntries(Object.entries(type).map(([name, style]) => [name, {
        $type: "typography",
        $description: style.use,
        $value: {
          fontFamily: name === "code" ? "{font.family.mono}" : "{font.family.sans}",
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

${lines([["font-sans", font.sans], ["font-mono", font.mono]])}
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
