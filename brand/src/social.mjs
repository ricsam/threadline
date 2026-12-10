// Social cards (Open Graph, GitHub social preview), rendered from HTML by brand/build.mjs.

import { blue, brand, ink, night, status } from "./tokens.mjs";
import { logoSvg } from "./logo.mjs";

/**
 * The board illustration: two lanes of issue cards, drawn the way the app draws them.
 * A sunken lane, raised cards, neutral tags, a muted key and an avatar; one card is selected,
 * which is where the brand blue appears.
 */
export function boardIllustration({ theme = "dark" } = {}) {
  const dark = theme === "dark";
  const lane = dark ? night.subtle : ink[100];
  const card = dark ? night.panel : "#FFFFFF";
  const ring = dark ? "rgba(255,255,255,0.07)" : "rgba(9,30,66,0.14)";
  const title = dark ? "#F7F8F8" : ink[1000];
  const secondary = dark ? "#C2C7D0" : ink[800];
  const muted = dark ? "#8A8F98" : ink[700];
  const tagFill = dark ? "rgba(255,255,255,0.08)" : "rgba(9,30,66,0.06)";
  const selected = dark ? brand.sky : brand.blue;
  const shadow = dark ? "" : ` filter="drop-shadow(0 1px 1px rgba(9,30,66,0.2))"`;
  const avatars = {
    teal: dark ? ["#164555", "#C6EDFB"] : ["#C6EDFB", "#164555"],
    green: dark ? ["#164B35", "#BAF3DB"] : ["#BAF3DB", "#164B35"],
    orange: dark ? ["#702E00", "#FEDEC8"] : ["#FEDEC8", "#702E00"],
  };
  const laneWidth = 220;
  const cardWidth = laneWidth - 16;
  const lanes = [
    { name: "In progress", dot: status.info.dot, cards: [
      { lines: ["Lanes forget their order", "after a reload"], tags: ["board", "bug"], key: "!128", avatar: ["M", "teal"], selected: true },
      { lines: ["Export a view as CSV"], tags: ["list"], key: "!135", avatar: ["A", "orange"] },
    ] },
    { name: "Done", dot: status.success.dot, cards: [
      { lines: ["Keep lane order across", "reloads"], tags: ["board"], key: "!131", avatar: ["J", "green"] },
    ] },
  ];
  const text = (x, y, content, { size = 12, weight = 400, fill = muted, anchor = "start" } = {}) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${content}</text>`;
  const drawCard = (item, y) => {
    const height = 44 + item.lines.length * 20 + 28;
    let x = 12;
    const tags = item.tags.map((tag) => {
      const width = Math.round(tag.length * 6.4 + 12);
      const chip = `<rect x="${x}" y="${12 + item.lines.length * 20 + 6}" width="${width}" height="20" rx="4" fill="${tagFill}"/>${text(x + 6, 12 + item.lines.length * 20 + 20, tag, { fill: secondary })}`;
      x += width + 4;
      return chip;
    }).join("");
    const [initial, tone] = item.avatar;
    const [avatarBg, avatarFg] = avatars[tone];
    return { height, svg: `<g transform="translate(8 ${y})">
      <rect width="${cardWidth}" height="${height}" rx="6" fill="${card}" stroke="${item.selected ? selected : ring}" stroke-width="${item.selected ? 2 : 1}"${shadow}/>
      ${item.lines.map((line, index) => text(12, 26 + index * 20, line, { size: 14, fill: title })).join("")}
      ${tags}
      ${text(12, height - 13, item.key)}
      <circle cx="${cardWidth - 22}" cy="${height - 18}" r="10" fill="${avatarBg}"/>${text(cardWidth - 22, height - 14, initial, { size: 11, weight: 600, fill: avatarFg, anchor: "middle" })}
    </g>` };
  };
  const laneHeight = 336;
  const drawn = lanes.map((item, index) => {
    let y = 40;
    const cards = item.cards.map((entry) => { const result = drawCard(entry, y); y += result.height + 8; return result.svg; }).join("");
    return `<g transform="translate(${index * (laneWidth + 12)} 0)">
      <rect width="${laneWidth}" height="${laneHeight}" rx="8" fill="${lane}"/>
      <circle cx="20" cy="20" r="4" fill="${item.dot}"/><text x="32" y="24" font-size="12"><tspan font-weight="600" fill="${secondary}">${item.name}</tspan><tspan dx="6" fill="${muted}">${item.cards.length}</tspan></text>
      ${cards}
    </g>`;
  }).join("");
  const width = lanes.length * laneWidth + (lanes.length - 1) * 12;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${width + 4} ${laneHeight + 4}" width="${width + 4}" height="${laneHeight + 4}" font-family="Inter, 'Inter Variable', system-ui, sans-serif" aria-hidden="true">${drawn}</svg>`;
}

export function socialCardHtml({ width, height, fontData, monoData, theme = "dark" }) {
  const dark = theme === "dark";
  const logo = logoSvg(dark ? { mark: brand.sky, word: "#F7F8F8" } : {}).replace(/ width="[^"]*" height="[^"]*"/, ' height="46"');
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${fontData}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "JetBrains Mono"; src: url(data:font/woff2;base64,${monoData}) format("woff2"); font-weight: 100 800; }
* { box-sizing: border-box; margin: 0; }
html, body { width: ${width}px; height: ${height}px; }
body { font-family: Inter, system-ui, sans-serif; background: ${dark ? night.page : "#FFFFFF"}; color: ${dark ? "#F7F8F8" : ink[1000]}; display: flex; align-items: stretch; padding: 68px 0 64px 76px; overflow: hidden; -webkit-font-smoothing: antialiased; position: relative; }
.copy { display: flex; flex-direction: column; justify-content: space-between; width: 560px; flex: none; position: relative; z-index: 1; }
h1 { font-size: 60px; line-height: 1.06; letter-spacing: -0.035em; font-weight: 650; font-variation-settings: "opsz" 32; margin-bottom: 22px; }
p { font-size: 23px; line-height: 1.42; letter-spacing: -0.012em; color: ${dark ? "#C2C7D0" : ink[800]}; max-width: 500px; }
small { font-size: 16px; color: ${dark ? "#8A8F98" : ink[700]}; letter-spacing: 0.01em; }
.art { position: absolute; right: 60px; top: 50%; transform: translateY(-50%); }
.rule { position: absolute; left: 0; top: 0; bottom: 0; width: 8px; background: ${blue[700]}; }
</style>
<div class="rule"></div>
<div class="copy">
  <div>${logo}</div>
  <div><h1>Great work starts with a clear thread.</h1><p>The small, self-hosted issue tracker for projects, conversations and progress.</p></div>
  <small>github.com/ricsam/threadline</small>
</div>
<div class="art">${boardIllustration({ theme })}</div>`;
}
