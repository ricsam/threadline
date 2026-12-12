// Social cards (Open Graph, GitHub social preview), rendered from HTML by brand/build.mjs.

import { brand, ink, night, status, violet } from "./tokens.mjs";
import { logoSvg } from "./logo.mjs";

/**
 * The thread illustration: an issue, a reply and a resolution joined by threads that end in knots.
 * It uses only the mark's vocabulary: straight runs, quarter-circle turns, round caps, a disc.
 * The cards are drawn in the app's colours: its panels and borders, its ink, and its state colours for the dots.
 */
export function threadIllustration({ theme = "dark" } = {}) {
  const dark = theme === "dark";
  const tones = dark ? night : ink;
  const card = tones.panel;
  const border = tones.border;
  const title = tones.text;
  const muted = tones.secondary;
  const faint = tones.muted;
  const thread = dark ? violet[400] : violet[600];
  const dot = (state) => status[state][dark ? "dot-dark" : "dot"];
  const shadow = dark ? "" : ` filter="drop-shadow(0 6px 16px rgba(57,32,77,0.08))"`;
  const rows = [
    { x: 0, y: 0, ref: "!128", text: "Lanes forget their order", meta: "Open · board", dot: dot("open") },
    { x: 64, y: 124, name: "Mira", text: "Reproduced: the sort key resets", meta: "Comment · 2 h ago", dot: null },
    { x: 128, y: 248, ref: "!131", text: "Keep lane order across reloads", meta: "Closed · fixes !128", dot: dot("closed") },
  ];
  const width = 332;
  const height = 88;
  const cards = rows.map((row) => `
    <g transform="translate(${row.x} ${row.y})">
      <rect width="${width}" height="${height}" rx="12" fill="${card}" stroke="${border}"${shadow}/>
      ${row.ref
        ? `<text x="22" y="37" font-family="'JetBrains Mono', 'JetBrains Mono Variable', ui-monospace, monospace" font-size="13" fill="${faint}">${row.ref}</text><text x="62" y="37" font-size="16" font-weight="600" letter-spacing="-0.2" fill="${title}">${row.text}</text>`
        : `<text x="22" y="37" font-size="16" letter-spacing="-0.2" fill="${muted}"><tspan font-weight="600" fill="${title}">${row.name}</tspan>  ${row.text}</text>`}
      ${row.dot ? `<circle cx="27" cy="59" r="4" fill="${row.dot}"/>` : `<circle cx="27" cy="59" r="4" fill="none" stroke="${faint}" stroke-width="1.5"/>`}
      <text x="40" y="64" font-size="13" fill="${muted}">${row.meta}</text>
    </g>`).join("");
  // A thread leaves the bottom of a card, turns, and ends in a knot beside the next one.
  const threads = [0, 1].map((index) => {
    const from = rows[index];
    const to = rows[index + 1];
    const x = from.x + 34;
    const knotY = to.y + height / 2;
    const radius = 18;
    const knotX = to.x - 12;
    return `<path d="M${x} ${from.y + height + 1}V${knotY - radius}A${radius} ${radius} 0 0 0 ${x + radius} ${knotY}H${knotX}" fill="none" stroke="${thread}" stroke-width="5" stroke-linecap="round"/><circle cx="${knotX}" cy="${knotY}" r="7.5" fill="${thread}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${128 + width + 4} ${248 + height + 4}" width="${128 + width + 4}" height="${248 + height + 4}" font-family="Inter, 'Inter Variable', system-ui, sans-serif" aria-hidden="true">${threads}${cards}</svg>`;
}

export function socialCardHtml({ width, height, fontData, monoData, theme = "dark" }) {
  const dark = theme === "dark";
  const tones = dark ? night : ink;
  const logo = logoSvg(dark ? { mark: brand.lilac, word: brand["logo-paper"] } : {}).replace(/ width="[^"]*" height="[^"]*"/, ' height="46"');
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${fontData}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "JetBrains Mono"; src: url(data:font/woff2;base64,${monoData}) format("woff2"); font-weight: 100 800; }
* { box-sizing: border-box; margin: 0; }
html, body { width: ${width}px; height: ${height}px; }
body { font-family: Inter, system-ui, sans-serif; background: ${tones.page}; color: ${tones.text}; display: flex; align-items: stretch; padding: 68px 0 64px 76px; overflow: hidden; -webkit-font-smoothing: antialiased; position: relative; }
.copy { display: flex; flex-direction: column; justify-content: space-between; width: 600px; flex: none; position: relative; z-index: 1; }
h1 { font-size: 62px; line-height: 1.06; letter-spacing: -0.038em; font-weight: 650; font-variation-settings: "opsz" 32; margin-bottom: 22px; }
p { font-size: 23px; line-height: 1.42; letter-spacing: -0.012em; color: ${tones.secondary}; max-width: 520px; }
small { font-size: 16px; color: ${tones.muted}; letter-spacing: 0.01em; }
.art { position: absolute; right: 56px; top: 50%; transform: translateY(-50%); }
.glow { position: absolute; right: -180px; top: -220px; width: 900px; height: 900px; background: radial-gradient(closest-side, ${dark ? "rgba(112,80,217,0.20)" : "rgba(112,80,217,0.10)"}, transparent); }
</style>
<div class="glow"></div>
<div class="copy">
  <div>${logo}</div>
  <div><h1>Great work starts with a clear thread.</h1><p>The small, self-hosted issue tracker for projects, conversations and progress.</p></div>
  <small>github.com/ricsam/threadline</small>
</div>
<div class="art">${threadIllustration({ theme })}</div>`;
}
