// Social cards (Open Graph, GitHub social preview), rendered from HTML by brand/build.mjs.

import { blue, brand, ink, night, status, tone } from "./tokens.mjs";
import { logoSvg } from "./logo.mjs";
import { icon, stateIcon } from "./icons.mjs";

/**
 * The board illustration: two lanes of issue cards, drawn the way the app draws them, after GitHub Projects.
 * Bordered lanes marked by a status ring and a counter, bordered cards with the state icon and the key on top,
 * outlined tags, the comment count and an avatar. One card is selected, outlined in GitHub's accent blue.
 */
export function boardIllustration({ theme = "dark" } = {}) {
  const dark = theme === "dark";
  const lanes = [
    { name: "In progress", tone: "attention", cards: [
      { key: "!128", state: "open", title: "Lanes forget their order after a reload", tags: ["board", "bug"], comments: 3, person: ["M", "teal"], selected: true },
      { key: "!135", state: "open", title: "Export a view as CSV", tags: ["list"], person: ["A", "orange"] },
    ] },
    { name: "Done", tone: "done", cards: [
      { key: "!131", state: "completed", title: "Keep lane order across reloads", tags: ["board"], comments: 1, person: ["J", "green"] },
    ] },
  ];
  const stateColor = (state) => (state === "open" ? status.open : status.done)[dark ? "dark" : "light"];
  const card = (item) => {
    const [fill, text] = tone[item.person[1]][dark ? "dark" : "light"];
    return `<div class="sb-card${item.selected ? " is-selected" : ""}">
      <div class="sb-top">${stateIcon(item.state, { color: stateColor(item.state) })}<span>${item.key}</span></div>
      <p>${item.title}</p>
      <div class="sb-tags">${item.tags.map((tag) => `<span>${tag}</span>`).join("")}</div>
      <div class="sb-foot">${item.comments ? `<span>${icon("comment", { size: 14, stroke: 1.9 })}${item.comments}</span>` : "<span></span>"}<i style="background:${fill};color:${text}">${item.person[0]}</i></div>
    </div>`;
  };
  return `<div class="sb">${lanes.map((lane) => {
    const ring = dark ? status[lane.tone].dark : status[lane.tone].dot;
    return `<div class="sb-lane"><div class="sb-head"><i style="border-color:${ring};background:${ring}26"></i><b>${lane.name}</b><span>${lane.cards.length}</span></div>${lane.cards.map(card).join("")}</div>`;
  }).join("")}</div>`;
}

function boardCss(dark) {
  const c = dark
    ? { lane: night[0], card: night[2], border: night[7], text: night[12], muted: night[9], fill: "#656C7633", selected: "#1F6FEB", avatar: "#FFFFFF26", shadow: "0 1px 1px 0 #01040999, 0 1px 3px 0 #01040999" }
    : { lane: ink[1], card: ink[0], border: ink[6], text: ink[13], muted: ink[9], fill: "#818B981F", selected: "#0969DA", avatar: "#1F232826", shadow: "0 1px 1px 0 #1F23280A, 0 1px 2px 0 #1F232808" };
  return `
.sb { display: flex; gap: 12px; align-items: flex-start; }
.sb-lane { width: 232px; height: 340px; padding: 0 8px 8px; border: 1px solid ${c.border}; border-radius: 6px; background: ${c.lane}; }
.sb-head { display: flex; align-items: center; gap: 8px; height: 46px; padding-left: 4px; font-size: 14px; color: ${c.text}; }
.sb-head i { width: 14px; height: 14px; border: 2px solid; border-radius: 50%; }
.sb-head b { font-weight: 600; }
.sb-head span { min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px; background: ${c.fill}; font-size: 12px; font-weight: 500; line-height: 18px; text-align: center; }
.sb-card { margin-bottom: 8px; padding: 10px 12px; border: 1px solid ${c.border}; border-radius: 6px; background: ${c.card}; box-shadow: ${c.shadow}; }
.sb-card.is-selected { border-color: ${c.selected}; box-shadow: 0 0 0 1px ${c.selected}, ${c.shadow}; }
.sb-top { display: flex; align-items: center; gap: 8px; height: 18px; font-size: 12px; font-weight: 500; color: ${c.muted}; }
.sb-card p { max-width: none; margin: 6px 0 8px; font-size: 14px; line-height: 20px; letter-spacing: 0; font-weight: 500; color: ${c.text}; }
.sb-tags { display: flex; gap: 4px; }
.sb-tags span { height: 20px; padding: 0 7px; border: 1px solid ${c.border}; border-radius: 999px; font-size: 12px; font-weight: 500; line-height: 18px; color: ${c.text}; }
.sb-foot { display: flex; align-items: center; justify-content: space-between; height: 20px; margin-top: 10px; font-size: 12px; color: ${c.muted}; }
.sb-foot span { display: inline-flex; align-items: center; gap: 4px; }
.sb-foot i { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; box-shadow: inset 0 0 0 1px ${c.avatar}; font-size: 10px; font-weight: 600; font-style: normal; }`;
}

export function socialCardHtml({ width, height, fontData, monoData, theme = "dark" }) {
  const dark = theme === "dark";
  const logo = logoSvg(dark ? { mark: brand.sky, word: brand["logo-paper"] } : {}).replace(/ width="[^"]*" height="[^"]*"/, ' height="46"');
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${fontData}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "JetBrains Mono"; src: url(data:font/woff2;base64,${monoData}) format("woff2"); font-weight: 100 800; }
* { box-sizing: border-box; margin: 0; }
html, body { width: ${width}px; height: ${height}px; }
body { font-family: Inter, system-ui, sans-serif; background: ${dark ? night[1] : ink[0]}; color: ${dark ? night[12] : ink[13]}; display: flex; align-items: stretch; padding: 68px 0 64px 76px; overflow: hidden; -webkit-font-smoothing: antialiased; position: relative; }
.copy { display: flex; flex-direction: column; justify-content: space-between; width: 560px; flex: none; position: relative; z-index: 1; }
h1 { font-size: 60px; line-height: 1.06; letter-spacing: -0.035em; font-weight: 650; font-variation-settings: "opsz" 32; margin-bottom: 22px; }
p { font-size: 23px; line-height: 1.42; letter-spacing: -0.012em; color: ${dark ? night[10] : ink[10]}; max-width: 500px; }
small { font-size: 16px; color: ${dark ? night[9] : ink[9]}; letter-spacing: 0.01em; }
.art { position: absolute; right: 56px; top: 50%; transform: translateY(-50%); }
.rule { position: absolute; left: 0; top: 0; bottom: 0; width: 8px; background: ${blue[700]}; }
${boardCss(dark)}
</style>
<div class="rule"></div>
<div class="copy">
  <div>${logo}</div>
  <div><h1>Great work starts with a clear thread.</h1><p>The small, self-hosted issue tracker for projects, conversations and progress.</p></div>
  <small>github.com/ricsam/threadline</small>
</div>
<div class="art">${boardIllustration({ theme })}</div>`;
}
