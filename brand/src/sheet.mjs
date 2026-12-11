// The brand sheet (brand/index.html): the visual guidelines, generated so that every swatch, ratio and
// drawing comes from the same tokens and geometry as the assets themselves.

import { blue, brand, contrast, ink, night, status, tone, type } from "./tokens.mjs";
import { GRID, MARK, U, markShapes } from "./logo.mjs";
import { icon, stateIcon } from "./icons.mjs";

const VERSION = "1.1";

const mark = (color, size, knot = color) =>
  `<svg viewBox="0 0 ${GRID} ${GRID}" width="${size}" height="${size}" aria-hidden="true">${markShapes({ line: color, knot })}</svg>`;
const tile = (size, extra = "") =>
  `<img src="icon/threadline-icon.svg" width="${size}" height="${size}" alt="" ${extra}>`;
const textOn = (hex) => (contrast(hex, "#FFFFFF") >= 4.5 ? "#FFFFFF" : ink[13]);

function section(id, number, title, lead, body) {
  return `<section id="${id}" class="sheet-section"><header class="section-head"><span class="eyebrow">${number}</span><h2>${title}</h2><p class="lead">${lead}</p></header>${body}</section>`;
}

// ---- 01 Logo ----
function conceptPart(active, name, text) {
  const dim = ink[5];
  const color = (part) => (part === active ? brand.blue : dim);
  return `<figure class="concept"><svg viewBox="0 0 48 48" width="120" height="120" aria-hidden="true">
    <path d="${MARK.line}" fill="none" stroke="${color("line")}" stroke-width="6" stroke-linecap="round"/>
    <path d="${MARK.thread}" fill="none" stroke="${color("thread")}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="36" cy="36" r="6" fill="${color("knot")}"/>
    ${active === "line" ? `<path d="${MARK.line}" fill="none" stroke="${brand.blue}" stroke-width="6" stroke-linecap="round"/>` : ""}
  </svg><figcaption><strong>${name}</strong>${text}</figcaption></figure>`;
}

function construction() {
  const lines = [];
  for (let position = 0; position <= GRID; position += U) {
    lines.push(`<path d="M${position} 0V${GRID}M0 ${position}H${GRID}" stroke="${blue[200]}" stroke-width="0.25"/>`);
  }
  const label = (x, y, text, anchor = "middle") =>
    `<text x="${x}" y="${y}" font-size="2.4" text-anchor="${anchor}" fill="${ink[10]}" font-family="JetBrains Mono, ui-monospace, monospace">${text}</text>`;
  const dimension = (d) => `<path d="${d}" fill="none" stroke="${ink[9]}" stroke-width="0.3"/>`;
  return `<svg viewBox="-9 -9 66 66" class="construction" aria-label="Construction of the mark on a 48-unit grid">
    <rect x="0" y="0" width="48" height="48" fill="${blue[100]}"/>
    ${lines.join("")}
    <rect x="6" y="6" width="36" height="36" fill="none" stroke="${blue[400]}" stroke-width="0.3" stroke-dasharray="1 1"/>
    ${markShapes({ line: "rgba(12,102,228,0.82)" })}
    <path d="M9 9H39M24 9V24A12 12 0 0 0 36 36" fill="none" stroke="#FFFFFF" stroke-width="0.35"/>
    <path d="M24 24H36V36" fill="none" stroke="#FFFFFF" stroke-width="0.3" stroke-dasharray="0.8 0.8"/>
    ${dimension("M6 -3H42M6 -4.2V-1.8M42 -4.2V-1.8")}${label(24, -4.4, "6u")}
    ${dimension("M-3 6H-3V42M-4.2 6H-1.8M-4.2 42H-1.8")}${label(-4.2, 25, "6u", "end")}
    ${dimension("M51 6V12M49.8 6H52.2M49.8 12H52.2")}${label(53, 9.9, "1u", "start")}
    ${dimension("M51 30V42M49.8 30H52.2M49.8 42H52.2")}${label(53, 36.9, "2u", "start")}
    ${label(33.2, 27.6, "r 2u")}
    ${dimension("M0 51H6M0 49.8V52.2M6 49.8V52.2")}${label(3, 55, "1u")}
  </svg>`;
}

function clearSpace() {
  // Horizontal logo is 231 × 36; clear space is 2u = 12 on every side.
  return `<svg viewBox="-24 -24 279 84" class="clearspace" aria-label="Clear space around the logo">
    <rect x="-12" y="-12" width="255" height="60" fill="${blue[100]}" stroke="${blue[300]}" stroke-width="0.5" stroke-dasharray="2 2"/>
    <rect x="0" y="0" width="231" height="36" fill="#FFFFFF"/>
    <image href="logo/threadline-logo.svg" x="0" y="0" width="231" height="36"/>
    ${[[-6, -6], [237, -6], [-6, 42], [237, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="${blue[300]}" opacity="0.7"/>`).join("")}
    <text x="115.5" y="-15" font-size="5" text-anchor="middle" fill="${ink[10]}" font-family="JetBrains Mono, ui-monospace, monospace">clear space = the knot’s diameter (2u)</text>
  </svg>`;
}

function misuse() {
  const logo = (style = "", attributes = "") => `<img src="logo/threadline-logo.svg" height="26" alt="" style="${style}" ${attributes}>`;
  const items = [
    [logo("transform:scaleX(1.35)"), "Don’t stretch or squeeze it."],
    [logo("filter:hue-rotate(110deg) saturate(1.4)"), "Don’t recolour it outside the palette."],
    [logo("transform:rotate(-12deg)"), "Don’t rotate or tilt it."],
    [`<span style="display:flex;align-items:center;gap:9px;font:400 26px Georgia,serif;color:${brand["logo-ink"]}">${mark(brand.blue, 30)}Threadline</span>`, "Don’t retype the wordmark."],
    [`<span style="display:flex;align-items:center;gap:8px"><svg viewBox="0 0 48 48" width="34" height="34"><path d="M9 9H39M24 9V24A12 12 0 0 0 36 36" fill="none" stroke="${brand.blue}" stroke-width="6" stroke-linecap="round"/></svg><img src="logo/threadline-wordmark.svg" height="19" alt=""></span>`, "Don’t drop or move the knot."],
    [`<span style="display:flex;padding:10px 14px;border-radius:8px;background:linear-gradient(120deg,#f59e0b,#ec4899,#22d3ee)">${logo()}</span>`, "Don’t place it on busy or low-contrast grounds."],
  ];
  return `<div class="grid three misuse">${items.map(([art, caption]) => `<figure><div class="misuse-art">${art}<i aria-hidden="true"></i></div><figcaption>${caption}</figcaption></figure>`).join("")}</div>`;
}

function logoSection() {
  const cell = (cls, content, caption) => `<figure class="logo-cell ${cls}"><div>${content}</div><figcaption>${caption}</figcaption></figure>`;
  return section("logo", "01 — Logo", "A line, a thread, a knot.", "The mark is a capital T built from the three things Threadline holds together. It is drawn with one stroke weight and round ends, so it stays itself from a 16&nbsp;px favicon to a conference banner.", `
    <div class="grid three concepts">
      ${conceptPart("line", "The line", "The plan: straight, level and shared. Projects, boards and lanes.")}
      ${conceptPart("thread", "The thread", "The conversation: it leaves the line and turns as the work does.")}
      ${conceptPart("knot", "The knot", "The outcome: every thread ends tied off. Decided, shipped, closed.")}
    </div>
    <div class="grid two align-start">
      <div class="panel pad">${construction()}</div>
      <div class="prose">
        <h3>Construction</h3>
        <p>The mark sits on a 48-unit grid with a 6-unit module, <code>u</code>. Every stroke is 1u wide with round caps.</p>
        <ul>
          <li><strong>Line</strong>: 6u wide, on the top edge.</li>
          <li><strong>Thread</strong>: drops from the middle of the line for 2.5u, then turns through a quarter circle of radius 2u.</li>
          <li><strong>Knot</strong>: a disc 2u across, centred where the thread ends.</li>
        </ul>
        <p>Together they fill a 6u × 6u square, with 1u of margin inside the grid. In the app icon the same drawing sits on a 64-unit tile with a 14-unit corner radius, white on the brand blue, the knot in light blue.</p>
        <h3>Wordmark</h3>
        <p>Inter Display at weight 650, tracked −2.5&nbsp;%, shipped as outlines. In the horizontal lockup the mark is 1.25 × the cap height and the gap is 2u. The wordmark keeps the logo’s own ink, <code>${brand["logo-ink"]}</code>, and <code>${brand["logo-paper"]}</code> on dark.</p>
      </div>
    </div>
    <h3 class="sub">The suite</h3>
    <div class="grid three suite">
      ${cell("on-paper wide", `<img src="logo/threadline-logo.svg" height="44" alt="Threadline logo">`, "Primary · <code>threadline-logo.svg</code>")}
      ${cell("on-night", `<img src="logo/threadline-logo-dark.svg" height="44" alt="">`, "On dark · <code>threadline-logo-dark.svg</code>")}
      ${cell("on-blue", `<img src="logo/threadline-logo-white.svg" height="44" alt="">`, "One colour, white · <code>-logo-white.svg</code>")}
      ${cell("on-paper", `<img src="logo/threadline-logo-ink.svg" height="44" alt="">`, "One colour, ink · <code>-logo-ink.svg</code>")}
      ${cell("on-paper", `<img src="logo/threadline-logo-stacked.svg" height="96" alt="">`, "Stacked · <code>-logo-stacked.svg</code>")}
      ${cell("on-subtle", `<span class="icons">${tile(96)}${tile(48)}${tile(32)}${tile(20)}<img src="favicon/favicon.svg" width="16" height="16" alt=""></span>`, "App icon and favicon · <code>icon/</code>, <code>favicon/</code>")}
      ${cell("on-paper", `<span class="icons">${mark(brand.blue, 72)}${mark(brand["logo-ink"], 72)}</span>`, "Mark · <code>threadline-mark.svg</code>, <code>-ink</code>")}
      ${cell("on-night", `<span class="icons">${mark(brand.sky, 72)}${mark("#FFFFFF", 72)}</span>`, "Mark on dark · <code>-mark-dark</code>, <code>-white</code>")}
      ${cell("on-paper", `<img src="logo/threadline-wordmark.svg" height="34" alt="">`, "Wordmark · <code>threadline-wordmark.svg</code>")}
    </div>
    <div class="grid two align-start">
      <div><h3 class="sub">Clear space</h3><div class="panel pad">${clearSpace()}</div>
        <p class="note">Keep at least the knot’s diameter (2u, a third of the mark’s height) free on every side.</p></div>
      <div><h3 class="sub">Minimum size</h3><div class="panel pad minimum">
        <div><img src="logo/threadline-logo.svg" height="16" alt=""><span>Logo: 16&nbsp;px high (103&nbsp;px wide), 8&nbsp;mm in print</span></div>
        <div>${mark(brand.blue, 16)}<span>Mark: 12&nbsp;px of ink (16&nbsp;px file)</span></div>
        <div><img src="favicon/favicon.svg" width="16" height="16" alt=""><span>App icon: 16&nbsp;px, using the favicon drawing below 48&nbsp;px</span></div>
      </div>
        <p class="note">Which one? The <strong>logo</strong> wherever the name must be read. The <strong>app icon</strong> wherever a platform asks for a square. The bare <strong>mark</strong> only where Threadline is already named nearby.</p></div>
    </div>
    <h3 class="sub">Misuse</h3>
    ${misuse()}
  `);
}

// ---- 02 Colour ----
function swatch(name, hex, role, cls = "") {
  const on = textOn(hex);
  return `<div class="swatch ${cls}" style="background:${hex};color:${on}"><strong>${name}</strong><span>${role}</span><code>${hex}</code></div>`;
}

function scaleRow(name, values, primary) {
  return `<div class="scale" style="grid-template-columns:72px repeat(${Object.keys(values).length}, 1fr)"><div class="scale-name">${name}</div>${Object.entries(values).map(([step, hex]) =>
    `<div class="step${String(step) === String(primary) ? " primary" : ""}" style="background:${hex};color:${textOn(hex)}"><b>${step}</b><code>${hex}</code></div>`).join("")}</div>`;
}

function pairings() {
  const rows = [
    ["Ink on Paper", ink[13], ink[0], "Body text, headings"],
    ["Muted text on Paper", ink[9], ink[0], "Metadata, issue keys, placeholders"],
    ["Muted text on the muted surface", ink[9], ink[1], "Box headers, the list’s header row"],
    ["White on Blue", "#FFFFFF", blue[700], "Primary buttons, the app icon"],
    ["Blue on Paper", blue[700], ink[0], "The logo"],
    ["Accent on Paper", status.accent.light, ink[0], "Links, focus and selection in the app"],
    ["White on Open", "#FFFFFF", status.open.fill, "The Open label"],
    ["White on Closed", "#FFFFFF", status.done.fill, "The Closed label"],
    ["Text on Night", night[12], night[1], "Dark body text"],
    ["Muted text on Night", night[9], night[1], "Dark metadata"],
    ["Blue 400 on Night", blue[400], night[1], "The mark on dark"],
    ["Accent on a dark card", status.accent.dark, night[2], "Dark links, in cards and menus"],
  ];
  return `<table class="pairs"><thead><tr><th>Pairing</th><th>Sample</th><th>Contrast</th><th>Use</th></tr></thead><tbody>${rows.map(([name, fg, bg, use]) => {
    const value = contrast(fg, bg);
    return `<tr><td>${name}</td><td><span class="pair-sample" style="color:${fg};background:${bg}">Clear thread 128</span></td><td><b>${(Math.floor(value * 10) / 10).toFixed(1)}:1</b> <span class="pass">${value >= 7 ? "AAA" : value >= 4.5 ? "AA" : "AA large"}</span></td><td>${use}</td></tr>`;
  }).join("")}</tbody></table>`;
}

function colorSection() {
  const names = { open: "Open", done: "Closed", neutral: "Not planned", attention: "Attention", danger: "Danger", accent: "Accent" };
  const uses = { open: "Open issues, success", done: "Issues closed as completed", neutral: "Not planned, duplicate, draft", attention: "Warnings, work in progress", danger: "Errors, irreversible actions", accent: "Links, focus, selection" };
  const layers = [["Well", night[0], "Board lanes, the canvas"], ["Page", night[1], "The page and the sidebar"], ["Card", night[2], "Cards, menus, box headers"], ["Control", night[3], "Default buttons"], ["Border", night[7], "Every hairline"], ["Muted text", night[9], "Metadata"]];
  return section("color", "02 — Colour", "Blue for the brand, GitHub’s greys for the rest.", "The brand is one blue: the logo, the app icon and the primary button. Everything else follows GitHub’s Primer: white pages, or <code>#0D1117</code> in dark, its neutral greys, and its state colours, green for an open issue and purple for a closed one. In the app, links, focus and selection take GitHub’s own accent blue.", `
    <div class="swatches">
      ${swatch("Blue", brand.blue, "Brand, the app icon, primary buttons", "big")}
      ${swatch("Ink", brand.ink, "Text")}
      ${swatch("Paper", brand.paper, "Light surfaces", "bordered")}
      ${swatch("Night", brand.night, "Dark surfaces")}
      ${swatch("Blue 400", brand.sky, "The mark on dark")}
      ${swatch("Knot", brand.knot, "The knot in the app icon")}
      ${swatch("Logo ink", brand["logo-ink"], "The wordmark")}
    </div>
    <div class="proportion" aria-label="Proportion of colour in a typical screen"><i style="flex:70;background:${ink[0]}"></i><i style="flex:10;background:${ink[1]}"></i><i style="flex:15;background:${ink[13]}"></i><i style="flex:3;background:${status.accent.light}"></i><i style="flex:2;background:${blue[700]}"></i></div>
    <p class="note">A typical screen: mostly white, muted grey in wells and box headers, near-black text, GitHub’s accent blue on links and the current selection, and the brand blue on one primary button.</p>
    <h3 class="sub">Scales</h3>
    ${scaleRow("Blue", blue, 700)}
    ${scaleRow("Ink", ink, 13)}
    ${scaleRow("Night", night, 1)}
    <p class="note">Ink and Night are Primer’s neutral scales for light and dark, step for step: GitHub’s own greys. The dot marks the brand blue, the text colour and the dark page.</p>
    <div class="grid two align-start">
      <div><h3 class="sub">State and status</h3><div class="status-row">${Object.entries(status).map(([name, tones]) =>
        `<div><i style="background:${tones.fill}"></i><b>${names[name]}</b><span>${uses[name]}</span><code>label ${tones.fill} / ${tones["fill-dark"]}</code><code>text ${tones.light} / ${tones.dark}</code></div>`).join("")}</div>
        <p class="note">GitHub’s state colours carry meaning only. An issue’s state is a label in its colour, with an icon: green open, purple closed, grey not planned, duplicate or draft. Attention and danger mark warnings and errors, and the accent marks links and selection. None of them is decoration.</p></div>
      <div><h3 class="sub">Dark theme</h3><div class="status-row night-row">${layers.map(([name, hex, use]) =>
        `<div><i style="background:${hex}"></i><b>${name}</b><span>${use}</span><code>${hex}</code></div>`).join("")}</div>
        <p class="note">Dark mode is GitHub’s dark theme, composed rather than inverted: wells go darker than the page, cards and menus lighter, and one <code>${night[7]}</code> hairline edges them all. Text is <code>${night[12]}</code>, and the mark on dark is Blue 400.</p></div>
    </div>
    <h3 class="sub">Accessible pairings</h3>
    ${pairings()}
  `);
}

// ---- 03 Type ----
function typeSection() {
  const family = (name) => (name === "code" ? "var(--tl-font-mono)" : name === "display" ? "var(--tl-font-sans)" : "var(--sheet-app)");
  const rows = Object.entries(type).map(([name, style]) => {
    const sample = name === "code" ? "git switch fix/lane-order" : name === "display" ? "A clear thread." : name === "small" ? "!128 · Updated 2 hours ago · 3 comments" : name === "title" ? "Lanes forget their order after a reload" : "Great work starts with a clear thread.";
    return `<tr><td><b>${name[0].toUpperCase() + name.slice(1)}</b><span>${style.size}px / ${style.line} · ${style.weight}${style.tracking === 0 ? "" : ` · ${style.tracking > 0 ? "+" : "−"}${Math.abs(style.tracking * 100).toFixed(1).replace(/\.0$/, "")} %`}</span></td>
      <td><div style="font-family:${family(name)};font-size:${style.size}px;line-height:${style.line};letter-spacing:${style.tracking}em;font-weight:${style.weight};${name === "display" ? 'font-variation-settings:"opsz" 32;' : ""}">${sample}</div></td><td>${style.use}</td></tr>`;
  }).join("");
  const systems = [["San Francisco", "macOS, iOS and iPadOS"], ["Segoe UI", "Windows"], ["Noto Sans", "Linux and Android"], ["ui-monospace", "Code: SF Mono, Consolas, Liberation Mono"]];
  return section("type", "03 — Type", "Inter for the brand, system fonts in the app.", "The logo, this kit and the social cards are set in Inter, with JetBrains Mono for code. The app uses the fonts of the system it runs on, as GitHub does, so it downloads no fonts and reads like the rest of the computer.", `
    <div class="grid two specimen">
      <div class="panel pad"><span class="eyebrow">Inter Variable · the brand</span>
        <div class="glyphs sans">Aa</div>
        <p class="alphabet">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 !?#@&amp;→</p>
        <p class="alphabet mono">{ git switch fix/lane-order }</p>
        <p class="note">The wordmark is Inter Display (<code>opsz 32</code>) at weight 650. This kit and the social cards use Inter from 400 to 650, and JetBrains Mono for code.</p></div>
      <div class="panel pad"><span class="eyebrow">System fonts · the app</span>
        <dl class="systems">${systems.map(([face, where]) => `<div><dt>${face}</dt><dd>${where}</dd></div>`).join("")}</dl>
        <p class="note">The app names them in GitHub’s order, with Helvetica and Arial after them and <code>ui-monospace</code> first for code. Sizes and weights are the same on every system; only the face changes. Where a system has none of these faces, the drawings on this sheet fall back to Inter.</p></div>
    </div>
    <table class="type-scale"><tbody>${rows}</tbody></table>
    <div class="grid three rules">
      <div><b>Sentence case.</b> Titles, buttons, menus and labels: “Create issue”, “Not planned”. No uppercase labels in the interface.</div>
      <div><b>Weight, not size.</b> Hierarchy comes from 400, 500 and 600 on GitHub’s short scale: 12, 14, 16, 20 and 32&nbsp;px. Never track body text.</div>
      <div><b>Numbers line up.</b> Use tabular figures (<code>tnum</code>) in tables, counts and timestamps.</div>
    </div>
  `);
}

// ---- 04 Design language ----
const stateTone = (kind) => (kind === "open" ? status.open : kind === "completed" ? status.done : status.neutral);

function uiSample(theme) {
  const dark = theme === "dark";
  const avatar = (initial, name) => {
    const [fill, text] = tone[name][dark ? "dark" : "light"];
    return `<i class="ui-avatar" style="background:${fill};color:${text}">${initial}</i>`;
  };
  const ring = (name) => {
    const color = dark ? status[name].dark : status[name].dot;
    return `<i class="ui-ring" style="border-color:${color};background:${color}26"></i>`;
  };
  const card = ({ key, state, title, tags, comments, person, hover }) => `<div class="ui-card${hover ? " is-hover" : ""}">
      <div class="ui-card-top">${hover ? `<span class="ui-check"></span>` : stateIcon(state, { size: 14, color: stateTone(state)[dark ? "dark" : "light"] })}<span>${key}</span>${hover ? `<span class="ui-card-actions">${icon("grip", { size: 14 })}${icon("ellipsis", { size: 14 })}</span>` : ""}</div>
      <p>${title}</p>
      <div class="ui-tags">${tags.map((tag) => `<span class="ui-tag">${tag}</span>`).join("")}</div>
      <div class="ui-card-foot">${comments ? `<span>${icon("comment", { size: 12, stroke: 1.9 })}${comments}</span>` : "<span></span>"}${avatar(...person)}</div>
    </div>`;
  return `<div class="ui" data-theme="${theme}">
    <div class="ui-side">
      <div class="ui-brand">${tile(20)}Threadline</div>
      <div class="ui-nav">${icon("bell", { size: 14 })}Notifications</div>
      <div class="ui-nav">${icon("list", { size: 14 })}All issues</div>
      <div class="ui-nav">${icon("grid", { size: 14 })}Views</div>
      <div class="ui-label">Projects</div>
      <div class="ui-nav current">${icon("box", { size: 14 })}Web app</div>
      <div class="ui-nav">${icon("box", { size: 14 })}Platform</div>
    </div>
    <div class="ui-main">
      <div class="ui-crumbs">Projects</div>
      <div class="ui-head"><b>Web app</b><span class="ui-count">3</span><span class="ui-spacer"></span><span class="ui-button">Display</span><span class="ui-button primary">New issue</span></div>
      <div class="ui-tabs"><span>${icon("list", { size: 13 })}List</span><span class="current">${icon("columns", { size: 13 })}Board</span></div>
      <div class="ui-board">
        <div class="ui-lane"><div class="ui-lane-head">${ring("attention")}<b>In progress</b><span class="ui-count">2</span></div>
          ${card({ key: "!128", state: "open", title: "Lanes forget their order after a reload", tags: ["board", "bug"], comments: 3, person: ["M", "teal"], hover: true })}
          ${card({ key: "!135", state: "open", title: "Export a view as CSV", tags: ["list"], person: ["A", "orange"] })}
        </div>
        <div class="ui-lane"><div class="ui-lane-head">${ring("done")}<b>Done</b><span class="ui-count">1</span></div>
          ${card({ key: "!131", state: "completed", title: "Keep lane order across reloads", tags: ["board"], comments: 1, person: ["J", "green"] })}
        </div>
      </div>
    </div>
  </div>`;
}

function languageSection() {
  const label = (kind, text) => `<span class="state" style="background:${stateTone(kind).fill}">${stateIcon(kind, { size: 14, color: "#FFFFFF" })}${text}</span>`;
  const ring = (name, text) => `<span class="lane-ring"><i style="border-color:${status[name].dot};background:${status[name].dot}26"></i>${text}</span>`;
  const avatar = (initial, name) => `<i style="background:${tone[name].light[0]};color:${tone[name].light[1]}">${initial}</i>`;
  const shapes = [["3 px", 3, "Checkboxes"], ["6 px", 6, "Buttons, fields, boxes, cards, lanes"], ["12 px", 12, "Menus, popovers, dialogs"], ["Pill", 999, "Labels, counters, states"]];
  return section("language", "04 — Design language", "Boxes, hairlines and GitHub’s controls.", "The interface takes its look from GitHub in light and dark mode: Primer’s colours, and GitHub’s way of drawing issues, lists and boards. It is built from familiar parts used the same way everywhere, so the work is what you notice.", `
    <div class="grid two align-start">
      <div>
        <h3 class="sub">Surfaces and elevation</h3>
        <div class="panel pad depth">
          <div class="depth-well"><b>Well</b><span>board lanes, code</span></div>
          <div class="depth-box"><b>Box</b><span>cards, comments, sections</span></div>
          <div class="depth-overlay"><b>Overlay</b><span>menus, dialogs</span></div>
        </div>
        <p class="note">The page is white, or <code>${night[1]}</code> in dark. Things are set apart by a 1&nbsp;px border and 6&nbsp;px corners: boxes, cards, fields and board lanes, which are muted wells that hold cards. Cards that move get a faint resting shadow, and menus, popovers and dialogs float on the overlay shadow at 12&nbsp;px corners.</p>
        <h3 class="sub">State, tags and people</h3>
        <div class="panel pad chips">
          <div>${label("open", "Open")}${label("completed", "Closed")}${label("not_planned", "Not planned")}${label("draft", "Draft")}</div>
          <div><span class="tag">design</span><span class="tag">accessibility</span><span class="counter">12</span><span class="avatars">${avatar("M", "teal")}${avatar("J", "green")}${avatar("A", "orange")}<i class="more">+2</i></span></div>
          <div>${ring("open", "Todo")}${ring("attention", "In progress")}${ring("done", "Done")}</div>
        </div>
        <p class="note">An issue’s state is a label with an icon, in GitHub’s colours. Tags are neutral outlined pills, counts are grey counters, and people are round avatars with initials, stacked when there are several. A lane is marked by a status ring.</p>
      </div>
      <div>
        <h3 class="sub">Shape</h3>
        <div class="panel pad shapes">
          ${shapes.map(([name, value, use]) => `<div><i style="border-radius:${value}px${value === 999 ? ";height:28px;margin-top:20px" : ""}"></i><b>${name}</b><span>${use}</span></div>`).join("")}
        </div>
        <p class="note">Primer’s radii: 6&nbsp;px for nearly everything, 3&nbsp;px for checkboxes, 12&nbsp;px for what floats, and pills for labels, counters and states. Space is on a 4&nbsp;px grid. Controls are 32&nbsp;px high, 28 and 24&nbsp;px in dense rows.</p>
        <h3 class="sub">Controls</h3>
        <div class="panel pad controls">
          <span class="ui-button primary">Create issue</span><span class="ui-button">Cancel</span><span class="ui-button invisible">Edit</span><span class="ui-button danger">Delete</span>
          <span class="ui-field">${icon("search", { size: 14 })}Search issues…</span>
        </div>
        <p class="note">One primary button a view, in the brand blue. The default button is a light fill with a border, the invisible button has no fill until hovered, and the danger button is red text that turns solid red to confirm something irreversible. Fields keep a 3:1 border and take GitHub’s blue focus ring. Icons are <a href="https://lucide.dev">Lucide</a> at 16&nbsp;px.</p>
      </div>
    </div>
    <h3 class="sub">In the interface</h3>
    <div class="grid two">${uiSample("light")}${uiSample("dark")}</div>
    <p class="note">A board as GitHub Projects draws one. A card’s state and key lead its top row; under the pointer the select box takes the state icon’s place, and the drag handle and the ⋯ menu appear on the right.</p>
    <div class="grid three rules">
      <div><b>Blue means brand or act.</b> The brand blue fills the primary button and the logo; GitHub’s accent blue marks links, focus and selection. Anything else that is blue is wrong.</div>
      <div><b>Boxes and hairlines.</b> A 1&nbsp;px border and 6&nbsp;px corners set things apart. Shadows are kept for what floats and for cards that move.</div>
      <div><b>Motion is brief.</b> 120&nbsp;ms for hovers and presses, 200&nbsp;ms for panels. Nothing bounces.</div>
    </div>
  `);
}

// ---- 05 Voice ----
function voiceSection() {
  const pair = (yes, no) => `<div class="say"><div class="yes"><span>Say</span>${yes}</div><div class="no"><span>Not</span><s>${no}</s></div></div>`;
  return section("voice", "05 — Voice", "Plain, brief, calm.", "Threadline sounds like a capable colleague who respects your time: it says the plain thing, says it once, and tells you what happens next.", `
    <div class="grid three rules">
      <div><b>Say the plain thing.</b> Name the object and the action. “Issue closed.” beats “All done!”.</div>
      <div><b>Be specific about limits.</b> It is self-hosted software: say what it does not do, and what a change will affect.</div>
      <div><b>Stay calm.</b> No exclamation marks, no jokes in errors, no urgency the user did not bring.</div>
    </div>
    <div class="grid two">
      ${pair("Couldn’t save the comment. Your text is still here; try again.", "Oops! Something went wrong 😬")}
      ${pair("Moving this issue lets everyone in Platform read it.", "Are you sure you want to proceed?")}
      ${pair("No issues match these filters.", "Nothing to see here… yet!")}
      ${pair("A small, self-hosted issue tracker.", "The all-in-one AI-powered work OS.")}
    </div>
    <div class="grid two align-start">
      <div class="prose"><h3>The name</h3>
        <ul><li><strong>Threadline</strong>: one word, capital T. Not ThreadLine, Thread Line or TL.</li>
        <li>In code, commands and package names it is lowercase: <code>threadline</code>, <code>@ricsam/threadline</code>.</li>
        <li>It takes no article: “Open Threadline”, not “Open the Threadline”.</li></ul></div>
      <div class="prose"><h3>Lines to reuse</h3>
        <ul><li><strong>Tagline</strong>: Great work starts with a clear thread.</li>
        <li><strong>Descriptor</strong>: A small, self-hosted issue tracker for projects, conversations and progress.</li>
        <li><strong>Boilerplate</strong>: Threadline brings projects, issues, boards and conversations together in one small service you run yourself. Your data stays on your infrastructure.</li></ul></div>
    </div>
  `);
}

// ---- 06 In use ----
function inUseSection() {
  return section("in-use", "06 — In use", "Where it shows up.", "The same few parts, wherever Threadline appears.", `
    <div class="grid two align-start">
      <figure class="mock"><div class="tabs">
        <div class="tabstrip light"><span class="tab"><img src="favicon/favicon.svg" width="16" height="16" alt="">Threadline · Issue tracker<i>×</i></span><span class="tab idle"><b></b>New tab</span></div>
        <div class="tabstrip dark"><span class="tab"><img src="favicon/favicon.svg" width="16" height="16" alt="">Threadline · Issue tracker<i>×</i></span><span class="tab idle"><b></b>New tab</span></div>
      </div><figcaption>Favicon: the tile reads on light and dark browser chrome.</figcaption></figure>
      <figure class="mock"><div class="dock"><span></span>${tile(76, 'class="dock-icon"')}<span></span><span></span></div><figcaption>App icon: macOS dock, home screen, PWA.</figcaption></figure>
    </div>
    <figure class="mock"><div class="signin">
      <div class="signin-card">
        <img src="logo/threadline-logo.svg" height="26" alt="">
        <h4>Welcome back</h4><p>Sign in to pick up where you left off.</p>
        <label>Email address<span class="ui-field"></span></label>
        <label>Password<span class="ui-field"></span></label>
        <span class="ui-button primary">Sign in</span>
      </div>
      <small>Your team’s work, all in one place.</small>
    </div><figcaption>Sign-in: the logo on one bordered box, on the muted surface.</figcaption></figure>
    <div class="grid two align-start">
      <figure class="mock"><img class="card" src="social/og-card.png" alt="Social card"><figcaption>Social card, 1200 × 630 (<code>social/og-card.png</code>).</figcaption></figure>
      <figure class="mock"><pre class="terminal"><span class="dim">$</span> threadline auth status

 <span class="v">━━┳━━</span>
   <span class="v">┃</span>     <b>Threadline</b> 0.9.1
   <span class="v">╰━●</span>   issues.example.com · signed in as mira

<span class="dim">$</span> threadline issue view 128</pre><figcaption>Terminal: the mark in box-drawing characters.</figcaption></figure>
    </div>
  `);
}

function assetsSection() {
  const rows = [
    ["logo/", "Logo, stacked logo, mark and wordmark as SVG; <code>logo/png/</code> has transparent PNGs."],
    ["icon/", "App icon: rounded and full-bleed SVG, PNG from 32 to 1024 px."],
    ["favicon/", "<code>favicon.svg</code>, <code>favicon.ico</code> (16, 32, 48), Apple touch icon, PWA icons including maskable."],
    ["social/", "Open Graph card (dark and light) and the GitHub social preview."],
    ["tokens/", "<code>tokens.json</code> (W3C Design Tokens) and <code>tokens.css</code> (custom properties, light and dark)."],
    ["src/, build.mjs", "The source of all of the above. Change the geometry or a colour once, run <code>node brand/build.mjs</code>."],
  ];
  return section("assets", "07 — Files", "What is in the kit.", "Everything in this folder is generated from <code>brand/src</code>, so the files cannot drift apart.", `
    <table class="pairs files"><tbody>${rows.map(([path, text]) => `<tr><td><code>${path}</code></td><td>${text}</td></tr>`).join("")}</tbody></table>
  `);
}

const css = `
@font-face { font-family: "Inter Variable"; src: url("../node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "JetBrains Mono Variable"; src: url("../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2") format("woff2"); font-weight: 100 800; font-display: swap; }
/* Drawings of the app use the system face where there is one and Inter elsewhere, so the previews are the same on every build machine. */
:root { --sheet-app: -apple-system, BlinkMacSystemFont, "Segoe UI", var(--tl-font-sans); }
* { box-sizing: border-box; }
html { -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
body { margin: 0; font-family: var(--tl-font-sans); font-size: 15px; line-height: 1.55; color: ${ink[13]}; background: #FFFFFF; }
code { font-family: var(--tl-font-mono); font-size: 0.86em; background: ${ink[2]}; padding: 1px 5px; border-radius: 6px; }
a { color: ${status.accent.light}; text-decoration: none; }
img, svg { display: block; }
.eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: ${blue[700]}; }
h2 { font-size: 40px; line-height: 1.1; letter-spacing: -0.035em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 10px 0 14px; }
h3 { font-size: 16px; letter-spacing: -0.015em; font-weight: 600; margin: 0 0 10px; }
h3.sub { margin: 44px 0 14px; }
.lead { font-size: 18px; line-height: 1.5; color: ${ink[10]}; max-width: 720px; margin: 0; letter-spacing: -0.01em; }
.lead code { font-size: 0.8em; }
.note { font-size: 13px; color: ${ink[10]}; margin: 12px 0 0; max-width: 640px; }
.sheet-section { padding: 72px 80px; max-width: 1280px; margin: 0 auto; border-top: 1px solid ${ink[6]}; background: #FFFFFF; }
.section-head { margin-bottom: 40px; }
.grid { display: grid; gap: 20px; margin-top: 20px; }
.grid.two { grid-template-columns: 1fr 1fr; }
.grid.three { grid-template-columns: repeat(3, 1fr); }
.align-start { align-items: start; }
.panel { border: 1px solid ${ink[6]}; border-radius: 12px; background: #FFFFFF; }
.pad { padding: 24px; }
.prose p, .prose li { color: ${ink[13]}; }
.prose ul { padding-left: 18px; margin: 8px 0 16px; }
.prose li { margin: 4px 0; }
.prose h3 { margin-top: 22px; }
.prose h3:first-child { margin-top: 0; }

/* cover */
#cover { background: ${night[1]}; color: ${night[12]}; padding: 0; }
.cover-inner { max-width: 1280px; margin: 0 auto; padding: 84px 80px 76px; display: grid; grid-template-columns: 1fr auto; gap: 56px; align-items: center; position: relative; overflow: hidden; }
.cover-inner > * { position: relative; }
#cover .eyebrow { color: ${blue[400]}; }
#cover h1 { font-size: 68px; line-height: 1.02; letter-spacing: -0.04em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 44px 0 20px; }
#cover p { font-size: 19px; line-height: 1.5; color: ${night[10]}; max-width: 560px; margin: 0; }
.cover-meta { display: flex; gap: 28px; margin-top: 44px; font-size: 13px; color: ${night[9]}; }
.cover-meta b { display: block; color: ${night[12]}; font-weight: 500; }
.cover-art { display: flex; align-items: center; justify-content: center; width: 360px; height: 360px; border-radius: 28px; border: 1px solid ${night[7]}; background: ${night[2]}; }

/* logo */
.concepts .concept { margin: 0; border: 1px solid ${ink[6]}; border-radius: 12px; padding: 20px 24px 22px; display: flex; gap: 18px; align-items: center; }
.concept svg { flex: none; width: 84px; height: 84px; }
.concept figcaption { font-size: 13.5px; color: ${ink[10]}; }
.concept strong { display: block; font-size: 16px; color: ${ink[13]}; letter-spacing: -0.015em; margin-bottom: 3px; }
.construction { width: 100%; height: auto; }
.suite .logo-cell { margin: 0; }
.logo-cell > div { height: 168px; border-radius: 12px; display: flex; align-items: center; justify-content: center; border: 1px solid ${ink[6]}; }
.logo-cell figcaption, .mock figcaption, .misuse figcaption { font-size: 12.5px; color: ${ink[10]}; margin-top: 8px; }
.on-paper > div { background: #FFFFFF; }
.on-subtle > div { background: ${ink[1]}; }
.on-night > div { background: ${night[1]}; border-color: ${night[1]}; }
.on-blue > div { background: ${blue[700]}; border-color: ${blue[700]}; }
.icons { display: flex; align-items: center; gap: 18px; }
.clearspace { width: 100%; height: auto; }
.minimum { display: flex; flex-direction: column; gap: 18px; min-height: 152px; justify-content: center; }
.minimum > div { display: flex; align-items: center; gap: 16px; font-size: 13px; color: ${ink[10]}; }
.minimum img, .minimum svg { flex: none; }
.minimum > div > :first-child { min-width: 104px; }
.minimum svg, .minimum img[width="16"] { margin-right: 88px; min-width: 0 !important; }
.misuse figure { margin: 0; }
.misuse-art { height: 120px; border: 1px solid ${ink[6]}; border-radius: 12px; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; background: #FFFFFF; }
.misuse-art i { position: absolute; top: 10px; right: 10px; width: 20px; height: 20px; border-radius: 50%; background: ${status.danger.dot}; }
.misuse-art i::before { content: ""; position: absolute; left: 5px; right: 5px; top: 9px; height: 2px; background: #FFFFFF; transform: rotate(-45deg); }

/* colour */
.swatches { display: grid; grid-template-columns: 2fr repeat(6, 1fr); gap: 12px; }
.swatch { border-radius: 12px; padding: 16px; height: 168px; display: flex; flex-direction: column; justify-content: flex-end; font-size: 12.5px; }
.swatch strong { font-size: 15px; letter-spacing: -0.01em; }
.swatch.big strong { font-size: 22px; letter-spacing: -0.02em; }
.swatch span { opacity: 0.78; }
.swatch code { background: none; padding: 0; margin-top: 8px; font-size: 12px; }
.swatch.bordered { border: 1px solid ${ink[6]}; }
.proportion { display: flex; height: 14px; border-radius: 999px; overflow: hidden; margin-top: 20px; border: 1px solid ${ink[6]}; }
.scale { display: grid; margin-top: 10px; border-radius: 10px; overflow: hidden; border: 1px solid ${ink[6]}; }
.scale-name { display: flex; align-items: center; padding-left: 14px; font-weight: 600; font-size: 13px; background: #FFFFFF; }
.step { height: 76px; padding: 10px 6px; display: flex; flex-direction: column; justify-content: space-between; font-size: 12px; position: relative; }
.step code { background: none; padding: 0; font-size: 9.5px; opacity: 0.85; }
.step.primary::after { content: ""; position: absolute; top: 12px; right: 8px; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.status-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.status-row > div { border: 1px solid ${ink[6]}; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; display: grid; grid-template-columns: 22px 1fr; column-gap: 8px; align-items: center; }
.status-row i { width: 16px; height: 16px; border-radius: 50%; grid-row: span 4; align-self: start; margin-top: 2px; }
.status-row code, .status-row span { grid-column: 2; background: none; padding: 0; color: ${ink[10]}; font-size: 11.5px; }
.night-row i { border-radius: 4px; border: 1px solid ${night[7]}; grid-row: span 3; }
.pairs { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.pairs th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: ${ink[10]}; font-weight: 600; padding: 8px 12px 8px 0; border-bottom: 1px solid ${ink[6]}; }
.pairs td { padding: 10px 12px 10px 0; border-bottom: 1px solid ${ink[2]}; vertical-align: middle; }
.pair-sample { display: inline-block; padding: 6px 12px; border-radius: 6px; font-weight: 500; border: 1px solid ${ink[6]}; }
.pass { font-size: 11px; font-weight: 600; color: ${status.open.light}; background: #DAFBE1; border-radius: 999px; padding: 2px 7px; margin-left: 4px; }
.files td:first-child { white-space: nowrap; width: 170px; }

/* type */
.glyphs { font-size: 132px; line-height: 1; letter-spacing: -0.05em; font-weight: 650; margin: 14px 0 12px; font-variation-settings: "opsz" 32; }
.alphabet { font-size: 17px; line-height: 1.5; color: ${ink[13]}; margin: 0; letter-spacing: 0; }
.alphabet.mono { font-family: var(--tl-font-mono); font-size: 15px; color: ${blue[700]}; margin-top: 12px; }
.systems { margin: 18px 0 0; display: grid; gap: 0; }
.systems > div { display: grid; grid-template-columns: 170px 1fr; align-items: baseline; padding: 14px 0; border-bottom: 1px solid ${ink[2]}; }
.systems > div:last-child { border-bottom: 0; }
.systems dt { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; }
.systems dd { margin: 0; font-size: 13.5px; color: ${ink[10]}; }
.type-scale { width: 100%; border-collapse: collapse; margin-top: 28px; }
.type-scale td { padding: 14px 16px 14px 0; border-bottom: 1px solid ${ink[2]}; vertical-align: middle; font-size: 12.5px; color: ${ink[10]}; }
.type-scale td:first-child { width: 190px; }
.type-scale td:first-child b { display: block; color: ${ink[13]}; font-size: 13.5px; }
.type-scale td:nth-child(2) { color: ${ink[13]}; }
.type-scale td:last-child { width: 250px; padding-right: 0; }
.rules > div { border-top: 2px solid ${ink[13]}; padding-top: 12px; font-size: 13.5px; color: ${ink[10]}; }
.rules b { color: ${ink[13]}; display: block; margin-bottom: 2px; }

/* language */
.depth { display: flex; gap: 18px; background: #FFFFFF; }
.depth > div { flex: 1; border-radius: 6px; padding: 14px; font-size: 12px; color: ${ink[10]}; background: #FFFFFF; }
.depth b { display: block; color: ${ink[13]}; font-size: 13px; }
.depth > .depth-well { background: ${ink[1]}; border: 1px solid ${ink[6]}; }
.depth > .depth-box { border: 1px solid ${ink[6]}; box-shadow: var(--tl-elevation-raised); }
.depth > .depth-overlay { border-radius: 12px; box-shadow: var(--tl-elevation-overlay); }
.chips { display: flex; flex-direction: column; gap: 14px; font-family: var(--sheet-app); }
.chips > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.state { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px 0 7px; border-radius: 999px; color: #FFFFFF; font-size: 12px; font-weight: 600; }
.tag { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border: 1px solid ${ink[6]}; border-radius: 999px; font-size: 12px; font-weight: 500; color: ${ink[13]}; }
.counter { display: inline-grid; place-items: center; min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px; background: var(--tl-fill-neutral); font-size: 12px; font-weight: 500; }
.avatars { display: inline-flex; margin-left: 6px; }
.avatars i { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; font-style: normal; font-size: 11px; font-weight: 600; box-shadow: inset 0 0 0 1px var(--tl-avatar-border), 0 0 0 2px #FFFFFF; }
.avatars i + i { margin-left: -4px; }
.avatars .more { background: ${ink[3]}; color: ${ink[13]}; }
.lane-ring { display: inline-flex; align-items: center; gap: 6px; margin-right: 10px; font-size: 13px; font-weight: 600; }
.lane-ring i, .ui-ring { width: 14px; height: 14px; border: 2px solid; border-radius: 50%; flex: none; }
.shapes { display: flex; gap: 16px; align-items: flex-start; }
.shapes > div { flex: 1; font-size: 12px; color: ${ink[10]}; }
.shapes i { display: block; height: 48px; border: 1.5px solid ${blue[700]}; background: ${blue[100]}; margin-bottom: 8px; }
.shapes b { display: block; color: ${ink[13]}; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-family: var(--sheet-app); }
.ui-button { display: inline-flex; align-items: center; justify-content: center; height: 32px; padding: 0 12px; border: 1px solid var(--tl-control-border); border-radius: 6px; background: var(--tl-control-bg); box-shadow: var(--tl-control-shadow); color: var(--tl-control-fg); font-size: 14px; font-weight: 500; white-space: nowrap; }
.ui-button.primary { background: var(--tl-button-primary-bg); border-color: var(--tl-button-primary-border); color: var(--tl-button-primary-fg); }
.ui-button.invisible { background: transparent; border-color: transparent; box-shadow: none; }
.ui-button.danger { color: var(--tl-button-danger-fg); }
.ui-field { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 150px; height: 32px; padding: 0 12px; border: 1px solid var(--tl-border-input); border-radius: 6px; background: var(--tl-surface-page); box-shadow: var(--tl-input-shadow); color: var(--tl-text-muted); font-size: 14px; }
.ui { display: grid; grid-template-columns: 154px 1fr; border: 1px solid var(--tl-border); border-radius: 12px; overflow: hidden; background: var(--tl-surface-page); color: var(--tl-text-primary); font-family: var(--sheet-app); font-size: 13px; line-height: 1.4; min-height: 340px; }
.ui-side { background: var(--tl-surface-page); border-right: 1px solid var(--tl-border); padding: 12px 8px; }
.ui-brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; padding: 2px 6px 12px; }
.ui-label { padding: 12px 8px 4px; font-size: 11px; font-weight: 600; color: var(--tl-text-muted); }
.ui-nav { position: relative; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; margin-bottom: 1px; border-radius: 6px; color: var(--tl-text-primary); }
.ui-nav svg { flex: none; color: var(--tl-text-muted); }
.ui-nav.current { background: var(--tl-surface-current); font-weight: 600; }
.ui-nav.current::before { content: ""; position: absolute; left: -6px; top: 5px; width: 4px; height: 18px; border-radius: 6px; background: var(--tl-nav-current-indicator); }
.ui-main { padding: 12px 14px 14px; min-width: 0; }
.ui-crumbs { font-size: 12px; color: var(--tl-accent); }
.ui-head { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.ui-head b { font-size: 18px; font-weight: 600; }
.ui-spacer { flex: 1; }
.ui-head .ui-button { height: 26px; padding: 0 10px; font-size: 12px; }
.ui-count { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 6px; border-radius: 999px; background: var(--tl-fill-neutral); font-size: 11px; font-weight: 500; color: var(--tl-text-primary); }
.ui-tabs { display: flex; gap: 4px; margin-top: 8px; border-bottom: 1px solid var(--tl-border); }
.ui-tabs span { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px 8px; margin-bottom: -1px; border-bottom: 2px solid transparent; }
.ui-tabs svg { color: var(--tl-text-muted); }
.ui-tabs .current { font-weight: 600; border-bottom-color: var(--tl-underline-nav-active); }
.ui-board { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; align-items: start; }
.ui-lane { min-height: 212px; padding: 0 6px 6px; border: 1px solid var(--tl-border); border-radius: 6px; background: var(--tl-surface-inset); }
.ui-lane-head { display: flex; align-items: center; gap: 6px; height: 34px; padding-left: 4px; font-size: 12px; }
.ui-lane-head b { font-weight: 600; }
.ui-ring { width: 12px; height: 12px; }
.ui-card { margin-bottom: 6px; padding: 6px 8px 8px 10px; border: 1px solid var(--tl-border); border-radius: 6px; background: var(--tl-surface-card); box-shadow: var(--tl-elevation-raised); }
.ui-card.is-hover { background: var(--tl-surface-card-hover); }
.ui-card-top { display: flex; align-items: center; gap: 6px; height: 20px; font-size: 11px; font-weight: 500; color: var(--tl-text-muted); }
.ui-card-top svg { flex: none; }
.ui-check { width: 14px; height: 14px; flex: none; border: 1px solid var(--tl-border-input); border-radius: 3px; background: var(--tl-surface-page); }
.ui-card-actions { display: inline-flex; gap: 8px; margin-left: auto; color: var(--tl-text-muted); }
.ui-card p { margin: 2px 0 6px; font-size: 12.5px; line-height: 1.35; font-weight: 500; }
.ui-tags { display: flex; gap: 4px; }
.ui-tag { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border: 1px solid var(--tl-border); border-radius: 999px; font-size: 11px; font-weight: 500; }
.ui-card-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; font-size: 11px; color: var(--tl-text-muted); }
.ui-card-foot span { display: inline-flex; align-items: center; gap: 4px; }
.ui-avatar { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; font-style: normal; font-size: 9.5px; font-weight: 600; box-shadow: inset 0 0 0 1px var(--tl-avatar-border); }

/* voice */
.say { border: 1px solid ${ink[6]}; border-radius: 12px; overflow: hidden; font-size: 14px; }
.say > div { padding: 12px 16px; display: grid; grid-template-columns: 38px 1fr; }
.say span { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; padding-top: 3px; }
.say .yes span { color: ${status.open.light}; }
.say .no { background: ${ink[1]}; color: ${ink[10]}; border-top: 1px solid ${ink[6]}; }
.say s { text-decoration-color: ${ink[8]}; }
.say .no span { color: ${status.danger.light}; }

/* in use */
.mock { margin: 0; }
.mock > div, .mock > pre, .mock > img.card { border: 1px solid ${ink[6]}; border-radius: 12px; overflow: hidden; }
.mock img.card { width: 100%; height: auto; }
.tabs { display: flex; flex-direction: column; }
.tabstrip { display: flex; align-items: flex-end; gap: 4px; padding: 14px 14px 0; height: 62px; font-size: 12px; }
.tabstrip.light { background: #DEE1E6; color: ${ink[13]}; }
.tabstrip.dark { background: #202124; color: #E8EAED; }
.tab { display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 34px; border-radius: 10px 10px 0 0; background: #FFFFFF; width: 236px; white-space: nowrap; }
.tabstrip.dark .tab { background: #35363A; }
.tab i { margin-left: auto; font-style: normal; opacity: 0.55; font-size: 14px; }
.tab.idle { background: transparent !important; opacity: 0.7; width: 130px; }
.tab.idle b { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid currentColor; opacity: 0.6; }
.dock { height: 124px; display: flex; align-items: center; justify-content: center; gap: 14px; background: ${ink[2]}; }
.dock span { width: 64px; height: 64px; border-radius: 22%; background: rgba(255,255,255,0.6); border: 1px solid rgba(255,255,255,0.9); }
.dock-icon { filter: drop-shadow(0 8px 14px rgba(31,35,40,0.28)); }
.signin { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 36px 24px 28px; background: ${ink[1]}; margin-top: 20px; font-family: var(--sheet-app); }
.signin-card { display: flex; flex-direction: column; gap: 12px; width: 340px; padding: 24px; border: 1px solid ${ink[6]}; border-radius: 6px; background: #FFFFFF; }
.signin-card img { align-self: center; margin-bottom: 4px; }
.signin-card h4 { margin: 0; font-size: 24px; line-height: 32px; font-weight: 300; text-align: center; }
.signin-card p { margin: -8px 0 6px; font-size: 14px; color: ${ink[9]}; text-align: center; }
.signin-card label { display: grid; gap: 6px; font-size: 14px; font-weight: 600; color: ${ink[13]}; }
.signin-card .ui-button { margin-top: 8px; }
.signin small { font-size: 12px; color: ${ink[9]}; }
.terminal { margin: 0; background: ${night[1]}; color: ${night[11]}; font-family: var(--tl-font-mono); font-size: 13px; line-height: 1.3; padding: 22px 24px; border-color: ${night[1]} !important; min-height: 230px; }
.terminal .v { color: ${blue[400]}; font-family: "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.terminal .dim { color: ${night[9]}; }
.terminal b { color: #FFFFFF; font-weight: 600; }
footer { max-width: 1280px; margin: 0 auto; padding: 32px 80px 64px; border-top: 1px solid ${ink[6]}; font-size: 12.5px; color: ${ink[10]}; display: flex; justify-content: space-between; align-items: center; }
`;

export function sheetHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Threadline brand kit</title>
<link rel="icon" href="favicon/favicon.svg">
<link rel="stylesheet" href="tokens/tokens.css">
<!-- Generated by brand/build.mjs from brand/src/sheet.mjs: do not edit. -->
<style>${css}</style>
</head>
<body>
<section id="cover"><div class="cover-inner">
  <div>
    <img src="logo/threadline-logo-dark.svg" height="40" alt="Threadline">
    <h1>A line, a thread,<br>a knot.</h1>
    <p>The Threadline brand kit: the logo, the colours, the type and the design language of a small, self-hosted issue tracker.</p>
    <div class="cover-meta"><div><b>Version ${VERSION}</b>Brand kit</div><div><b>Blue</b>${brand.blue}</div><div><b>Inter</b>Brand typeface</div><div><b>System fonts</b>In the app</div></div>
  </div>
  <div class="cover-art">${tile(208)}</div>
</div></section>
${logoSection()}
${colorSection()}
${typeSection()}
${languageSection()}
${voiceSection()}
${inUseSection()}
${assetsSection()}
<footer><img src="logo/threadline-logo.svg" height="20" alt="Threadline"><span>Threadline brand kit ${VERSION} · MIT licensed with the project · Inter and JetBrains Mono are under the SIL Open Font License</span></footer>
</body>
</html>
`;
}
