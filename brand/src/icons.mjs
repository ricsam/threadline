// The icons the brand sheet and the social cards draw, as SVG strings: the issue state icons as the app draws
// them (src/components/issue-state-icon.tsx), and the few Lucide icons the app uses in the same places
// (Lucide, ISC licence, the app's icon set).

const svg = (body, { size, color, viewBox, stroke }) =>
  `<svg width="${size}" height="${size}" viewBox="${viewBox}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** An issue's state as GitHub marks it: `open`, `completed`, `not_planned`, `duplicate` or `draft`. */
export function stateIcon(kind, { size = 16, color = "currentColor" } = {}) {
  const ring = kind === "draft" ? `<circle cx="8" cy="8" r="6.25" stroke-dasharray="2.6 2.3"/>` : `<circle cx="8" cy="8" r="6.25"/>`;
  const inner = kind === "open" ? `<circle cx="8" cy="8" r="1.75" fill="${color}" stroke="none"/>`
    : kind === "completed" ? `<path d="m5.25 8.25 1.9 1.9 3.6-4"/>`
    : kind === "not_planned" || kind === "duplicate" ? `<path d="m4.1 11.9 7.8-7.8"/>`
    : "";
  return svg(ring + inner, { size, color, viewBox: "0 0 16 16", stroke: 1.5 });
}

const lucide = {
  bell: `<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>`,
  box: `<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>`,
  "chevron-down": `<path d="m6 9 6 6 6-6"/>`,
  columns: `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>`,
  comment: `<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/>`,
  ellipsis: `<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>`,
  grid: `<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>`,
  grip: `<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>`,
  list: `<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>`,
  plus: `<path d="M5 12h14"/><path d="M12 5v14"/>`,
  search: `<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>`,
};

/** One of the Lucide icons above, by name. */
export function icon(name, { size = 16, color = "currentColor", stroke = 2 } = {}) {
  return svg(lucide[name], { size, color, viewBox: "0 0 24 24", stroke });
}
