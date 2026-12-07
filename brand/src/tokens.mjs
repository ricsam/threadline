// Threadline brand tokens: the single source for brand/tokens/* and the brand sheet.
// Edit here, then run `node brand/build.mjs`.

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

export const ink = {
  0: "#FFFFFF",
  50: "#F9F9FB",
  100: "#F4F4F6",
  200: "#E4E4E7",
  300: "#D4D4D8",
  400: "#A1A1AA",
  500: "#71717A",
  600: "#52525B",
  700: "#3F3F46",
  800: "#27272A",
  900: "#18181B",
  950: "#09090B",
};

// Composed dark surfaces: slightly blue-black, never a mechanical inversion of the light ones.
export const night = {
  page: "#0B0C0E",
  sidebar: "#101114",
  panel: "#18191E",
  hover: "#202229",
};

export const status = {
  success: { light: "#15803D", dark: "#4ADE80", dot: "#16A34A" },
  warning: { light: "#B45309", dark: "#FBBF24", dot: "#D97706" },
  danger: { light: "#BE123C", dark: "#FB7185", dot: "#E11D48" },
  info: { light: "#1D4ED8", dark: "#60A5FA", dot: "#2563EB" },
};

export const brand = {
  violet: violet[600], // Thread Violet: the mark, the app icon, the one accent
  lilac: violet[400], // the mark on dark surfaces
  knot: violet[200], // the knot inside the app icon
  ink: ink[950],
  paper: ink[0],
  night: night.page,
};

// What each role resolves to per theme. `accent` is the only place the brand hue appears in the UI.
export const semantic = {
  light: {
    "bg": ink[0],
    "bg-sidebar": ink[50],
    "bg-subtle": ink[100],
    "bg-panel": ink[0],
    "border": ink[200],
    "border-strong": ink[300],
    "text": ink[950],
    "text-prose": ink[800],
    "text-secondary": ink[600],
    "text-muted": "#64646D",
    "accent": violet[600],
    "accent-hover": violet[700],
    "accent-solid": violet[600],
    "accent-solid-hover": violet[700],
    "accent-surface": "rgba(112, 80, 217, 0.08)",
    "accent-border": "rgba(112, 80, 217, 0.28)",
    "on-accent": "#FFFFFF",
    "focus-ring": violet[600],
    "button": ink[900],
    "on-button": "#FAFAFA",
  },
  dark: {
    "bg": night.page,
    "bg-sidebar": night.sidebar,
    "bg-subtle": "#131418",
    "bg-panel": night.panel,
    "border": "rgba(255, 255, 255, 0.09)",
    "border-strong": "rgba(255, 255, 255, 0.16)",
    "text": "#F3F4F6",
    "text-prose": ink[300],
    "text-secondary": ink[400],
    "text-muted": "#8B8B96",
    "accent": violet[400],
    "accent-hover": violet[300],
    "accent-solid": violet[600],
    "accent-solid-hover": violet[500],
    "accent-surface": "rgba(167, 150, 250, 0.13)",
    "accent-border": "rgba(167, 150, 250, 0.34)",
    "on-accent": "#FFFFFF",
    "focus-ring": violet[400],
    "button": "#F4F4F5",
    "on-button": ink[950],
  },
};

export const font = {
  sans: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

// size px / line-height / tracking em / weight
export const type = {
  display: { size: 54, line: 1.08, tracking: -0.035, weight: 650, use: "Sign-in story, landing headlines, social cards" },
  title: { size: 30, line: 1.2, tracking: -0.03, weight: 650, use: "Page titles in docs and marketing" },
  heading: { size: 22, line: 1.25, tracking: -0.02, weight: 600, use: "Issue titles, section headings" },
  subheading: { size: 16, line: 1.4, tracking: -0.015, weight: 600, use: "Dialog titles, card headings" },
  body: { size: 14, line: 1.55, tracking: 0, weight: 400, use: "Default UI and prose" },
  small: { size: 12, line: 1.45, tracking: 0, weight: 450, use: "Table cells, metadata, secondary labels" },
  eyebrow: { size: 11, line: 1.4, tracking: 0.08, weight: 600, use: "Uppercase eyebrows and group labels" },
  code: { size: 12.5, line: 1.5, tracking: 0, weight: 450, use: "Code, issue references, IDs (JetBrains Mono)" },
};

export const radius = { xs: 4, sm: 6, md: 8, lg: 12, xl: 16, pill: 999 };
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48, 16: 64 };
export const shadow = {
  card: "0 1px 2px rgba(9, 9, 11, 0.04)",
  raised: "0 8px 24px rgba(9, 9, 11, 0.11)",
  dialog: "0 24px 64px rgba(9, 9, 11, 0.2)",
};
export const motion = {
  fast: "120ms",
  base: "200ms",
  ease: "cubic-bezier(0.2, 0.8, 0.2, 1)",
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
      violet: scale(violet),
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
      ease: { $type: "cubicBezier", $value: [0.2, 0.8, 0.2, 1] },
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
