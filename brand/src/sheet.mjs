// The brand sheet (brand/index.html): the visual guidelines, generated so that every swatch, ratio and
// drawing comes from the same tokens and geometry as the assets themselves.

import { brand, contrast, ink, night, semantic, state, tone, type, violet } from "./tokens.mjs";
import { GRID, MARK, U, markShapes } from "./logo.mjs";
import { icon, stateIcon } from "./icons.mjs";

const VERSION = "2.0";

const mark = (color, size, knot = color) =>
  `<svg viewBox="0 0 ${GRID} ${GRID}" width="${size}" height="${size}" aria-hidden="true">${markShapes({ line: color, knot })}</svg>`;
const tile = (size, extra = "") =>
  `<img src="icon/threadline-icon.svg" width="${size}" height="${size}" alt="" ${extra}>`;
const textOn = (hex) => (contrast(hex, "#FFFFFF") >= 4.5 ? "#FFFFFF" : ink.text);

function section(id, number, title, lead, body) {
  return `<section id="${id}" class="sheet-section"><header class="section-head"><span class="eyebrow">${number}</span><h2>${title}</h2><p class="lead">${lead}</p></header>${body}</section>`;
}

// ---- 01 Logo ----
function conceptPart(active, name, text) {
  const dim = ink.border;
  const color = (part) => (part === active ? brand.violet : dim);
  return `<figure class="concept"><svg viewBox="0 0 48 48" width="120" height="120" aria-hidden="true">
    <path d="${MARK.line}" fill="none" stroke="${color("line")}" stroke-width="6" stroke-linecap="round"/>
    <path d="${MARK.thread}" fill="none" stroke="${color("thread")}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="36" cy="36" r="6" fill="${color("knot")}"/>
    ${active === "line" ? `<path d="${MARK.line}" fill="none" stroke="${brand.violet}" stroke-width="6" stroke-linecap="round"/>` : ""}
  </svg><figcaption><strong>${name}</strong>${text}</figcaption></figure>`;
}

function construction() {
  const lines = [];
  for (let position = 0; position <= GRID; position += U) {
    lines.push(`<path d="M${position} 0V${GRID}M0 ${position}H${GRID}" stroke="${violet[200]}" stroke-width="0.25"/>`);
  }
  const label = (x, y, text, anchor = "middle") =>
    `<text x="${x}" y="${y}" font-size="2.4" text-anchor="${anchor}" fill="${ink.secondary}" font-family="JetBrains Mono, ui-monospace, monospace">${text}</text>`;
  const dimension = (d) => `<path d="${d}" fill="none" stroke="${ink.muted}" stroke-width="0.3"/>`;
  return `<svg viewBox="-9 -9 66 66" class="construction" aria-label="Construction of the mark on a 48-unit grid">
    <rect x="0" y="0" width="48" height="48" fill="${violet[50]}"/>
    ${lines.join("")}
    <rect x="6" y="6" width="36" height="36" fill="none" stroke="${violet[400]}" stroke-width="0.3" stroke-dasharray="1 1"/>
    ${markShapes({ line: "rgba(112,80,217,0.82)" })}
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
    <rect x="-12" y="-12" width="255" height="60" fill="${violet[50]}" stroke="${violet[300]}" stroke-width="0.5" stroke-dasharray="2 2"/>
    <rect x="0" y="0" width="231" height="36" fill="#FFFFFF"/>
    <image href="logo/threadline-logo.svg" x="0" y="0" width="231" height="36"/>
    ${[[-6, -6], [237, -6], [-6, 42], [237, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="${violet[300]}" opacity="0.7"/>`).join("")}
    <text x="115.5" y="-15" font-size="5" text-anchor="middle" fill="${ink.secondary}" font-family="JetBrains Mono, ui-monospace, monospace">clear space = the knot’s diameter (2u)</text>
  </svg>`;
}

function misuse() {
  const logo = (style = "", attributes = "") => `<img src="logo/threadline-logo.svg" height="26" alt="" style="${style}" ${attributes}>`;
  const items = [
    [logo("transform:scaleX(1.35)"), "Don’t stretch or squeeze it."],
    [logo("filter:hue-rotate(110deg) saturate(1.4)"), "Don’t recolour it outside the palette."],
    [logo("transform:rotate(-12deg)"), "Don’t rotate or tilt it."],
    [`<span style="display:flex;align-items:center;gap:9px;font:400 26px Georgia,serif;color:${brand["logo-ink"]}">${mark(brand.violet, 30)}Threadline</span>`, "Don’t retype the wordmark."],
    [`<span style="display:flex;align-items:center;gap:8px"><svg viewBox="0 0 48 48" width="34" height="34"><path d="M9 9H39M24 9V24A12 12 0 0 0 36 36" fill="none" stroke="${brand.violet}" stroke-width="6" stroke-linecap="round"/></svg><img src="logo/threadline-wordmark.svg" height="19" alt=""></span>`, "Don’t drop or move the knot."],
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
        <p>Together they fill a 6u × 6u square, with 1u of margin inside the grid. In the app icon the same drawing sits on a 64-unit tile with a 14-unit corner radius, white on Thread Violet, the knot in pale violet.</p>
        <h3>Wordmark</h3>
        <p>Inter Display at weight 650, tracked −2.5&nbsp;%, shipped as outlines. In the horizontal lockup the mark is 1.25 × the cap height and the gap is 2u. The wordmark keeps the logo’s own ink, <code>${brand["logo-ink"]}</code>, and <code>${brand["logo-paper"]}</code> on dark.</p>
      </div>
    </div>
    <h3 class="sub">The suite</h3>
    <div class="grid three suite">
      ${cell("on-paper wide", `<img src="logo/threadline-logo.svg" height="44" alt="Threadline logo">`, "Primary · <code>threadline-logo.svg</code>")}
      ${cell("on-night", `<img src="logo/threadline-logo-dark.svg" height="44" alt="">`, "On dark · <code>threadline-logo-dark.svg</code>")}
      ${cell("on-violet", `<img src="logo/threadline-logo-white.svg" height="44" alt="">`, "One colour, white · <code>-logo-white.svg</code>")}
      ${cell("on-paper", `<img src="logo/threadline-logo-ink.svg" height="44" alt="">`, "One colour, ink · <code>-logo-ink.svg</code>")}
      ${cell("on-paper", `<img src="logo/threadline-logo-stacked.svg" height="96" alt="">`, "Stacked · <code>-logo-stacked.svg</code>")}
      ${cell("on-subtle", `<span class="icons">${tile(96)}${tile(48)}${tile(32)}${tile(20)}<img src="favicon/favicon.svg" width="16" height="16" alt=""></span>`, "App icon and favicon · <code>icon/</code>, <code>favicon/</code>")}
      ${cell("on-paper", `<span class="icons">${mark(brand.violet, 72)}${mark(brand["logo-ink"], 72)}</span>`, "Mark · <code>threadline-mark.svg</code>, <code>-ink</code>")}
      ${cell("on-night", `<span class="icons">${mark(brand.lilac, 72)}${mark("#FFFFFF", 72)}</span>`, "Mark on dark · <code>-mark-dark</code>, <code>-white</code>")}
      ${cell("on-paper", `<img src="logo/threadline-wordmark.svg" height="34" alt="">`, "Wordmark · <code>threadline-wordmark.svg</code>")}
    </div>
    <div class="grid two align-start">
      <div><h3 class="sub">Clear space</h3><div class="panel pad">${clearSpace()}</div>
        <p class="note">Keep at least the knot’s diameter (2u, a third of the mark’s height) free on every side.</p></div>
      <div><h3 class="sub">Minimum size</h3><div class="panel pad minimum">
        <div><img src="logo/threadline-logo.svg" height="16" alt=""><span>Logo: 16&nbsp;px high (103&nbsp;px wide), 8&nbsp;mm in print</span></div>
        <div>${mark(brand.violet, 16)}<span>Mark: 12&nbsp;px of ink (16&nbsp;px file)</span></div>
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
  const { light, dark } = semantic;
  const rows = [
    ["Ink on Paper", ink.text, "#FFFFFF", "Body text, headings"],
    ["Secondary text on Paper", ink.secondary, "#FFFFFF", "Labels, quiet buttons, the sidebar"],
    ["Muted text on a lane", ink.muted, ink.lane, "Issue keys, counts and dates on the board"],
    ["White on Thread Violet", "#FFFFFF", violet[600], "Primary buttons, the app icon"],
    ["Thread Violet on Paper", violet[600], "#FFFFFF", "Links, issue references, the logo"],
    ["Open on its tint", state.open.text, state.open.surface, "The Open badge"],
    ["Closed on its tint", state.closed.text, state.closed.surface, "The Closed badge"],
    ["Tag text on a tag", light["tag-fg"], light["tag-bg"], "Tags"],
    ["Text on Night", night.text, night.page, "Dark body text"],
    ["Muted text on Night", night.muted, night.page, "Dark metadata"],
    ["Lilac on Night", violet[400], night.page, "The mark on dark"],
    ["Accent on a dark card", dark.accent, night.panel, "Dark links, in cards and menus"],
    ["White on the dark primary button", "#FFFFFF", dark["button-primary-bg"], "Primary buttons in dark mode"],
  ];
  return `<table class="pairs"><thead><tr><th>Pairing</th><th>Sample</th><th>Contrast</th><th>Use</th></tr></thead><tbody>${rows.map(([name, fg, bg, use]) => {
    const value = contrast(fg, bg);
    return `<tr><td>${name}</td><td><span class="pair-sample" style="color:${fg};background:${bg}">Clear thread 128</span></td><td><b>${(Math.floor(value * 10) / 10).toFixed(1)}:1</b> <span class="pass">${value >= 7 ? "AAA" : value >= 4.5 ? "AA" : "AA large"}</span></td><td>${use}</td></tr>`;
  }).join("")}</tbody></table>`;
}

const stateNames = { open: "Open", closed: "Closed", "not-planned": "Not planned", draft: "Draft", warning: "Warning", danger: "Danger", info: "Info" };
// An issue state's pill carries the state's icon before its name, as in the app; the other statuses have none.
const stateKinds = { open: "open", closed: "completed", "not-planned": "not_planned", draft: "draft" };
const pill = (name, tones, dark = false) => {
  const pick = (key) => tones[dark ? `${key}-dark` : key];
  const kind = stateKinds[name];
  return `<span class="state${kind ? " has-icon" : ""}" style="color:${pick("text")};background:${pick("surface")};border-color:${pick("border")}">${kind ? stateIcon(kind, { size: 14 }) : ""}${stateNames[name]}</span>`;
};
const closedTag = (cls, size) => `<span class="${cls} closed-tag">${stateIcon("completed", { size })}Closed</span>`;

function colorSection() {
  const uses = { open: "Open issues, success", closed: "Issues closed as completed", "not-planned": "Not planned, duplicate", draft: "Drafts", warning: "Deadlines soon, work in progress", danger: "Overdue, errors, what cannot be undone", info: "Notices and hints" };
  const layers = [["Page", night.page, "The page"], ["Panel", night.panel, "Cards, menus, fields"], ["Subtle", night.subtle, "The sidebar, lanes, quiet panels"], ["Hover", night.hover, "Rows and items under the pointer"], ["Border", night.border, "Every hairline"], ["Muted text", night.muted, "Metadata"]];
  return section("color", "02 — Colour", "One violet, softly tinted greys.", "Thread Violet is the brand and the colour of action: the logo, the app icon, the primary button, links, selection and focus. Everything else stays quiet: neutrals with a lavender tint on a near-white page, a purple-black page in dark mode, and soft state colours that carry meaning only.", `
    <div class="swatches">
      ${swatch("Thread Violet", brand.violet, "Brand, the app icon, primary buttons, links", "big")}
      ${swatch("Lilac", brand.lilac, "The mark on dark")}
      ${swatch("Knot", brand.knot, "The knot in the app icon")}
      ${swatch("Ink", brand.ink, "Text")}
      ${swatch("Paper", brand.paper, "Cards and panels", "bordered")}
      ${swatch("Night", brand.night, "The dark page")}
      ${swatch("Logo ink", brand["logo-ink"], "The wordmark")}
    </div>
    <div class="proportion" aria-label="Proportion of colour in a typical screen"><i style="flex:62;background:${ink.page}"></i><i style="flex:16;background:${ink.lane}"></i><i style="flex:4;background:${ink.strong}"></i><i style="flex:13;background:${ink.text}"></i><i style="flex:5;background:${violet[600]}"></i></div>
    <p class="note">A typical screen: mostly the near-white page and white cards, lavender in the sidebar, the lanes and the chips, ink for text, and violet on the primary button, links and the current selection, no more than a twentieth of it.</p>
    <h3 class="sub">Scales</h3>
    ${scaleRow("Violet", violet, 600)}
    ${scaleRow("Ink", ink, "text")}
    ${scaleRow("Night", night, "page")}
    <p class="note">Ink and Night are the app’s neutrals in light and dark, by what they do: the page, panels and cards, quiet surfaces, lanes, hover, three kinds of edge and three of text. Each carries a little violet, so even the greys belong to the brand. The dot marks Thread Violet, the text colour and the dark page.</p>
    <div class="grid two align-start">
      <div><h3 class="sub">State and status</h3><div class="status-row state-row">${Object.entries(state).map(([name, tones]) =>
        `<div><span class="pills">${pill(name, tones)}<span class="night-chip">${pill(name, tones, true)}</span></span><b>${stateNames[name]}</b><small>${uses[name]}</small><code>text ${tones.text} / ${tones["text-dark"]}</code><code>tint ${tones.surface} / ${tones["surface-dark"]}</code></div>`).join("")}</div>
        <p class="note">State colours carry meaning only. An issue’s state is a tinted pill with its icon before the word: a circle with a dot for Open, in green; a ticked circle for Closed, in violet; a slashed circle for Not planned and Duplicate, in grey; a padlock for a draft. Warning, danger and info tint deadlines, notices and errors. None of them is decoration.</p></div>
      <div><h3 class="sub">Dark theme</h3><div class="status-row night-row">${layers.map(([name, hex, use]) =>
        `<div><i style="background:${hex}"></i><b>${name}</b><span>${use}</span><code>${hex}</code></div>`).join("")}</div>
        <p class="note">Dark mode is purple-black, composed rather than inverted: the page is the darkest layer, cards and menus sit a step above it and the sidebar and lanes another, and one <code>${night.border}</code> hairline edges them. Text is <code>${night.text}</code>, links and selection turn to <code>${semantic.dark.accent}</code>, and the mark on dark is Lilac.</p></div>
    </div>
    <h3 class="sub">Accessible pairings</h3>
    ${pairings()}
  `);
}

// ---- 03 Type ----
function typeSection() {
  const samples = {
    display: "A clear thread.",
    "title-large": "Lanes forget their order after a reload",
    "heading-large": "Web app",
    "heading-medium": "Create issue",
    "heading-small": "Depends on",
    "heading-xsmall": "Platform",
    "heading-xxsmall": "Sort lanes by",
    body: "Great work starts with a clear thread.",
    ui: "Create issue · Save changes",
    "body-small": "!128 · Updated 2 hours ago · 3 comments",
    code: "git switch fix/lane-order",
  };
  const label = (name) => (name === "ui" ? "UI" : name[0].toUpperCase() + name.slice(1).replace(/-/g, " "));
  const size = (style) => `${style.size}/${Math.round(style.size * style.line * 10) / 10}&nbsp;px · ${style.weight}${style.tracking === 0 ? "" : ` · ${style.tracking > 0 ? "+" : "−"}${Math.abs(style.tracking * 100).toFixed(1).replace(/\.0$/, "")}&nbsp;%`}`;
  const rows = Object.entries(type).map(([name, style]) =>
    `<tr><td><b>${label(name)}</b><span>${size(style)}</span></td>
      <td><div style="font-family:${name === "code" ? "var(--tl-font-mono)" : "var(--tl-font-sans)"};font-size:${style.size}px;line-height:${style.line};letter-spacing:${style.tracking}em;font-weight:${style.weight};${name === "display" ? 'font-variation-settings:"opsz" 32;' : ""}">${samples[name]}</div></td><td>${style.use}</td></tr>`).join("");
  const stack = [["Inter", "Wherever it is installed"], ["San Francisco", "Otherwise on macOS, iOS and iPadOS"], ["Segoe UI", "Otherwise on Windows"], ["system-ui", "Otherwise the system’s own face, on Linux and Android"], ["ui-monospace", "Code: SF Mono, Menlo, Consolas, Liberation Mono"]];
  return section("type", "03 — Type", "Inter, from the logo to the app.", "The logo, this kit and the social cards are set in Inter, with JetBrains Mono for code. The app ships Inter too, so it is set in Inter on every device, with the system’s own face standing in until it loads.", `
    <div class="grid two specimen">
      <div class="panel pad"><span class="eyebrow">Inter Variable · the brand</span>
        <div class="glyphs sans">Aa</div>
        <p class="alphabet">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 !?#@&amp;→</p>
        <p class="alphabet mono">{ git switch fix/lane-order }</p>
        <p class="note">The wordmark is Inter Display (<code>opsz 32</code>) at weight 650. This kit and the social cards use Inter from 400 to 650, and JetBrains Mono for code.</p></div>
      <div class="panel pad"><span class="eyebrow">The app’s stack</span>
        <dl class="systems">${stack.map(([face, where]) => `<div><dt>${face}</dt><dd>${where}</dd></div>`).join("")}</dl>
        <p class="note">Sizes and weights are the same on every system; only the face changes. The drawings of the app on this sheet are set in Inter.</p></div>
    </div>
    <table class="type-scale"><tbody>${rows}</tbody></table>
    <div class="grid three rules">
      <div><b>Sentence case.</b> Titles, buttons, menus and labels: “Create issue”, “Not planned”. Only small group labels, such as Projects in the sidebar, are set in tracked capitals.</div>
      <div><b>Weight before size.</b> Hierarchy comes from 400 to 650 on a short scale, 11 to 26&nbsp;px in the app. Titles tighten a little; body text is never tracked.</div>
      <div><b>Numbers line up.</b> Use tabular figures (<code>tnum</code>) in tables, counts and timestamps.</div>
    </div>
  `);
}

// ---- 04 Design language ----
function uiSample(theme) {
  const dark = theme === "dark";
  const avatar = (initial, name) => {
    const [fill, text] = tone[name][dark ? "dark" : "light"];
    return `<i class="ui-avatar" style="background:${fill};color:${text}">${initial}</i>`;
  };
  const card = ({ key, title, tags, comments, person, hover, closed }) => `<div class="ui-card${hover ? " is-hover" : ""}${closed ? " is-closed" : ""}">
      <div class="ui-card-top">${hover ? `<span class="ui-check"></span>` : ""}<span>${key}</span>${hover ? `<span class="ui-card-actions">${icon("grip", { size: 13 })}${icon("ellipsis", { size: 13 })}</span>` : ""}</div>
      <p>${title}</p>
      <div class="ui-tags">${closed ? closedTag("ui-tag", 10) : ""}${tags.map((tag) => `<span class="ui-tag">${tag}</span>`).join("")}</div>
      <div class="ui-card-foot">${comments ? `<span>${icon("comment", { size: 12, stroke: 1.9 })}${comments}</span>` : "<span></span>"}${avatar(...person)}</div>
    </div>`;
  const laneHead = (dot, name, count) => `<div class="ui-lane-head"><i class="ui-dot" style="background:var(--tl-lane-${dot}-dot)"></i><b>${name}</b><span class="ui-count">${count}</span>${icon("plus", { size: 13 })}${icon("ellipsis", { size: 13 })}</div>`;
  return `<div class="ui" data-theme="${theme}">
    <div class="ui-side">
      <div class="ui-brand">${tile(20)}Threadline</div>
      <div class="ui-nav">${icon("bell", { size: 14, stroke: 1.75 })}Notifications</div>
      <div class="ui-nav">${icon("list", { size: 14, stroke: 1.75 })}All issues</div>
      <div class="ui-nav">${icon("columns", { size: 14, stroke: 1.75 })}Views</div>
      <div class="ui-label">Projects</div>
      <div class="ui-nav current">${icon("folder-kanban", { size: 14, stroke: 1.75 })}Web app</div>
      <div class="ui-nav">${icon("folder-kanban", { size: 14, stroke: 1.75 })}Platform</div>
    </div>
    <div class="ui-main">
      <div class="ui-crumbs">Projects</div>
      <div class="ui-head"><b>Web app</b><span class="ui-spacer"></span><span class="ui-button primary">${icon("plus", { size: 13 })}Create issue</span></div>
      <div class="ui-segment"><span>${icon("list", { size: 13 })}List</span><span class="current">${icon("columns", { size: 13 })}Board</span></div>
      <div class="ui-board">
        <div class="ui-lane">${laneHead("progress", "In progress", 2)}
          ${card({ key: "!128", title: "Lanes forget their order after a reload", tags: ["board", "bug"], comments: 3, person: ["M", "violet"], hover: true })}
          ${card({ key: "!135", title: "Export a view as CSV", tags: ["list"], person: ["A", "amber"] })}
        </div>
        <div class="ui-lane">${laneHead("done", "Done", 1)}
          ${card({ key: "!131", title: "Keep lane order across reloads", tags: ["board"], comments: 1, person: ["J", "green"], closed: true })}
        </div>
      </div>
    </div>
  </div>`;
}

function languageSection() {
  const { light } = semantic;
  const avatar = (initial, name) => `<i style="background:${tone[name].light[0]};color:${tone[name].light[1]}">${initial}</i>`;
  const laneLabel = (dot, text) => `<span class="lane-label"><i style="background:${light[`lane-${dot}-dot`]}"></i>${text}<span class="counter">${{ todo: 5, progress: 3, done: 2 }[dot]}</span></span>`;
  const shapes = [["4 px", 4, "Tags, checkboxes"], ["7 px", 7, "Buttons, fields, cards"], ["8 px", 8, "Board lanes"], ["10 px", 10, "Menus, popovers, toasts"], ["12 px", 12, "Dialogs, bottom sheets"], ["Pill", 999, "State badges"]];
  return section("language", "04 — Design language", "Soft surfaces, one violet.", "The interface is calm and a little warm: lavender-tinted neutrals, white cards with soft borders, rounded corners and gentle shadows. Violet is kept for acting and for the brand, in light mode and in the purple-black dark mode.", `
    <div class="grid two align-start">
      <div>
        <h3 class="sub">Surfaces and depth</h3>
        <div class="panel pad depth">
          <div class="depth-lane"><b>Lane</b><span>a lavender well that holds cards</span></div>
          <div class="depth-card"><b>Card</b><span>white, a soft lavender edge</span></div>
          <div class="depth-menu"><b>Menu</b><span>menus, popovers, toasts</span></div>
          <div class="depth-dialog"><b>Dialog</b><span>dialogs, bottom sheets</span></div>
        </div>
        <p class="note">The page is <code>${ink.page}</code>, or <code>${night.page}</code> in dark. Cards and boxes are white with a 1&nbsp;px lavender border; the board’s lanes are lavender wells without one. Shadows are soft and tinted violet: faint under cards, deeper under menus, popovers and toasts, deepest under dialogs.</p>
        <h3 class="sub">State, tags and lanes</h3>
        <div class="panel pad chips">
          <div>${["open", "closed", "not-planned", "draft"].map((name) => pill(name, state[name])).join("")}</div>
          <div>${closedTag("tag", 11)}<span class="tag">design</span><span class="tag">accessibility</span><span class="counter">12</span><span class="avatars">${avatar("M", "violet")}${avatar("J", "green")}${avatar("A", "amber")}<i class="more">+2</i></span></div>
          <div>${laneLabel("todo", "Todo")}${laneLabel("progress", "In progress")}${laneLabel("done", "Done")}</div>
        </div>
        <p class="note">An issue’s state is a tinted pill with its icon before the word: green for Open, violet for Closed, grey for Not planned and Duplicate. Among a closed card’s tags, a small Closed tag carries the same icon. Tags are small lavender chips, counts sit in lavender chips, and people are round avatars in soft tones. A lane is marked by a small coloured dot before its name, and its count.</p>
      </div>
      <div>
        <h3 class="sub">Shape</h3>
        <div class="panel pad shapes">
          ${shapes.map(([name, value, use]) => `<div><i style="border-radius:${value}px${value === 999 ? ";height:28px;margin-top:20px" : ""}"></i><b>${name}</b><span>${use}</span></div>`).join("")}
        </div>
        <p class="note">Corners are soft: 7&nbsp;px for buttons, fields and cards, 4&nbsp;px for tags and checkboxes, 8&nbsp;px for lanes, 10&nbsp;px for menus, popovers, toasts and project cards, and 12&nbsp;px for dialogs, the search dialog and bottom sheets; state badges are pills. Space is on a 4&nbsp;px grid. Controls are 32&nbsp;px high, 28 and 24&nbsp;px in dense rows.</p>
        <h3 class="sub">Controls</h3>
        <div class="panel pad controls">
          <span class="ui-button primary">${icon("plus", { size: 14 })}Create issue</span><span class="ui-button">Cancel</span><span class="ui-button ghost">Edit</span><span class="ui-button danger">Delete</span>
          <span class="ui-segment"><span class="current">${icon("list", { size: 13 })}List</span><span>${icon("columns", { size: 13 })}Board</span></span>
          <span class="ui-field">${icon("search", { size: 14 })}Search issues…</span><span class="ui-field is-focused">Lanes forget their order<i class="caret"></i></span>
        </div>
        <p class="note">One primary button a view, in Thread Violet with a white label. Secondary buttons are white with a soft border, quiet buttons have no fill until hovered, and the solid red button is kept for what cannot be undone. List and Board are a segmented switch. Fields have a soft lavender edge and take a violet edge and a soft violet halo when focused; checkboxes have a firmer 3:1 edge. Icons are <a href="https://lucide.dev">Lucide</a> at 16&nbsp;px.</p>
      </div>
    </div>
    <h3 class="sub">In the interface</h3>
    <div class="grid two">${uiSample("light")}${uiSample("dark")}</div>
    <p class="note">A board in light and dark. Lavender lanes are marked by a dot and a count; white cards carry their key and their actions on top (the select box, the drag handle and the menu appear under the pointer), then the title, lavender tags, the comment count and the people tagged.</p>
    <div class="grid three rules">
      <div><b>Violet means act or brand.</b> Primary buttons, links, the current selection and focus are violet, and so are the logo and the app icon. The one violet state is Closed, as a tint.</div>
      <div><b>Soft edges, gentle depth.</b> A 1&nbsp;px lavender border and rounded corners set things apart. Shadows stay soft, and grow only for what floats.</div>
      <div><b>Motion is brief.</b> 120 to 150&nbsp;ms for hovers and presses, 200&nbsp;ms for panels. Nothing bounces.</div>
    </div>
    <p class="note">The mark’s line, thread and knot belong to the logo and to the brand’s own pictures: the thread illustration on the social cards and the thread motif on the sign-in page. Inside the working interface they are not drawn as connectors, dividers or decoration.</p>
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
// The sign-in page's thread motif, as the app draws it (src/components/brand.tsx): straight runs, quarter-circle
// turns and round caps, solid knots for settled threads and a dotted run with an open knot for planned work.
function storyMotif(color) {
  return `<svg viewBox="0 0 280 96" width="280" height="96" fill="none" aria-hidden="true">
    <g stroke="${color}" stroke-width="4" stroke-linecap="round">
      <path d="M6 14H172"/><path d="M42 14V36A14 14 0 0 0 56 50H154"/><path d="M42 36V68A14 14 0 0 0 56 82H112"/>
      <path d="M188 14H240" stroke-dasharray="0.1 11" stroke-opacity="0.42"/>
    </g>
    <circle cx="158" cy="50" r="6" fill="${color}"/><circle cx="116" cy="82" r="6" fill="${color}"/>
    <circle cx="254" cy="14" r="6" stroke="${color}" stroke-width="3.5" stroke-opacity="0.42"/>
  </svg>`;
}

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
      <div class="signin-story">
        <img src="logo/threadline-logo.svg" height="24" alt="">
        <div><span class="story-eyebrow">LESS FRICTION. MORE FORWARD.</span><h4>Great work starts<br>with a clear thread.</h4><p>A thoughtful space for your projects, issues, and the conversations that move them forward.</p>${storyMotif(semantic.light.accent)}</div>
        <small>Built for teams that build together.</small>
      </div>
      <div class="signin-main"><div class="signin-card">
        <span class="signin-icon">${icon("shield-check", { size: 20, stroke: 1.75 })}</span>
        <h4>Welcome back</h4><p>Sign in to pick up where you left off.</p>
        <label>Email address<span class="ui-field"></span></label>
        <label>Password<span class="ui-field"></span></label>
        <span class="ui-button primary">Sign in${icon("arrow-right", { size: 15 })}</span>
        <small>Your team’s work, all in one place.</small>
      </div></div>
    </div><figcaption>Sign-in: the logo, display type and the thread motif on the lavender story side, the form on white.</figcaption></figure>
    <div class="grid two align-start">
      <figure class="mock"><img class="card" src="social/og-card.png" alt="Social card"><figcaption>Social card, 1200 × 630 (<code>social/og-card.png</code>): the thread illustration.</figcaption></figure>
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
    ["social/", "Open Graph card (dark and light) and the repository’s social preview."],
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
* { box-sizing: border-box; }
html { -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
body { margin: 0; font-family: var(--tl-font-sans); font-size: 15px; line-height: 1.55; color: ${ink.text}; background: #FFFFFF; }
code { font-family: var(--tl-font-mono); font-size: 0.86em; background: ${ink.subtle}; padding: 1px 5px; border-radius: 4px; }
a { color: ${violet[600]}; text-decoration: none; }
img, svg { display: block; }
.eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: ${violet[600]}; }
h2 { font-size: 40px; line-height: 1.1; letter-spacing: -0.035em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 10px 0 14px; }
h3 { font-size: 16px; letter-spacing: -0.015em; font-weight: 600; margin: 0 0 10px; }
h3.sub { margin: 44px 0 14px; }
.lead { font-size: 18px; line-height: 1.5; color: ${ink.secondary}; max-width: 720px; margin: 0; letter-spacing: -0.01em; }
.lead code { font-size: 0.8em; }
.note { font-size: 13px; color: ${ink.secondary}; margin: 12px 0 0; max-width: 640px; }
.sheet-section { padding: 72px 80px; max-width: 1280px; margin: 0 auto; border-top: 1px solid ${ink.border}; background: #FFFFFF; }
.section-head { margin-bottom: 40px; }
.grid { display: grid; gap: 20px; margin-top: 20px; }
.grid.two { grid-template-columns: 1fr 1fr; }
.grid.three { grid-template-columns: repeat(3, 1fr); }
.align-start { align-items: start; }
.panel { border: 1px solid ${ink.border}; border-radius: 12px; background: #FFFFFF; }
.pad { padding: 24px; }
.prose p, .prose li { color: ${ink.text}; }
.prose ul { padding-left: 18px; margin: 8px 0 16px; }
.prose li { margin: 4px 0; }
.prose h3 { margin-top: 22px; }
.prose h3:first-child { margin-top: 0; }

/* cover */
#cover { background: ${night.page}; color: ${night.text}; padding: 0; }
.cover-inner { max-width: 1280px; margin: 0 auto; padding: 84px 80px 76px; display: grid; grid-template-columns: 1fr auto; gap: 56px; align-items: center; position: relative; overflow: hidden; }
.cover-inner::before { content: ""; position: absolute; right: -220px; top: -260px; width: 900px; height: 900px; background: radial-gradient(closest-side, rgba(112,80,217,0.24), transparent); }
.cover-inner > * { position: relative; }
#cover .eyebrow { color: ${violet[400]}; }
#cover h1 { font-size: 68px; line-height: 1.02; letter-spacing: -0.04em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 44px 0 20px; }
#cover p { font-size: 19px; line-height: 1.5; color: ${night.secondary}; max-width: 560px; margin: 0; }
.cover-meta { display: flex; gap: 28px; margin-top: 44px; font-size: 13px; color: ${night.muted}; }
.cover-meta b { display: block; color: ${night.text}; font-weight: 500; }
.cover-art { display: flex; align-items: center; justify-content: center; width: 360px; height: 360px; border-radius: 28px; border: 1px solid ${night.border}; background: ${night.panel}; }
.cover-art img { filter: drop-shadow(0 24px 48px rgba(112,80,217,0.45)); }

/* logo */
.concepts .concept { margin: 0; border: 1px solid ${ink.border}; border-radius: 12px; padding: 20px 24px 22px; display: flex; gap: 18px; align-items: center; }
.concept svg { flex: none; width: 84px; height: 84px; }
.concept figcaption { font-size: 13.5px; color: ${ink.secondary}; }
.concept strong { display: block; font-size: 16px; color: ${ink.text}; letter-spacing: -0.015em; margin-bottom: 3px; }
.construction { width: 100%; height: auto; }
.suite .logo-cell { margin: 0; }
.logo-cell > div { height: 168px; border-radius: 12px; display: flex; align-items: center; justify-content: center; border: 1px solid ${ink.border}; }
.logo-cell figcaption, .mock figcaption, .misuse figcaption { font-size: 12.5px; color: ${ink.secondary}; margin-top: 8px; }
.on-paper > div { background: #FFFFFF; }
.on-subtle > div { background: ${ink.subtle}; }
.on-night > div { background: ${night.page}; border-color: ${night.page}; }
.on-violet > div { background: ${violet[600]}; border-color: ${violet[600]}; }
.icons { display: flex; align-items: center; gap: 18px; }
.clearspace { width: 100%; height: auto; }
.minimum { display: flex; flex-direction: column; gap: 18px; min-height: 152px; justify-content: center; }
.minimum > div { display: flex; align-items: center; gap: 16px; font-size: 13px; color: ${ink.secondary}; }
.minimum img, .minimum svg { flex: none; }
.minimum > div > :first-child { min-width: 104px; }
.minimum svg, .minimum img[width="16"] { margin-right: 88px; min-width: 0 !important; }
.misuse figure { margin: 0; }
.misuse-art { height: 120px; border: 1px solid ${ink.border}; border-radius: 12px; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; background: #FFFFFF; }
.misuse-art i { position: absolute; top: 10px; right: 10px; width: 20px; height: 20px; border-radius: 50%; background: ${semantic.light["danger-solid"]}; }
.misuse-art i::before { content: ""; position: absolute; left: 5px; right: 5px; top: 9px; height: 2px; background: #FFFFFF; transform: rotate(-45deg); }

/* colour */
.swatches { display: grid; grid-template-columns: 2fr repeat(6, 1fr); gap: 12px; }
.swatch { border-radius: 12px; padding: 16px; height: 168px; display: flex; flex-direction: column; justify-content: flex-end; font-size: 12.5px; }
.swatch strong { font-size: 15px; letter-spacing: -0.01em; }
.swatch.big strong { font-size: 22px; letter-spacing: -0.02em; }
.swatch span { opacity: 0.78; }
.swatch code { background: none; padding: 0; margin-top: 8px; font-size: 12px; }
.swatch.bordered { border: 1px solid ${ink.border}; }
.proportion { display: flex; height: 14px; border-radius: 999px; overflow: hidden; margin-top: 20px; border: 1px solid ${ink.border}; }
.scale { display: grid; margin-top: 10px; border-radius: 10px; overflow: hidden; border: 1px solid ${ink.border}; }
.scale-name { display: flex; align-items: center; padding-left: 14px; font-weight: 600; font-size: 13px; background: #FFFFFF; }
.step { height: 76px; padding: 10px 6px; display: flex; flex-direction: column; justify-content: space-between; font-size: 12px; position: relative; }
.step code { background: none; padding: 0; font-size: 9.5px; opacity: 0.85; }
.step.primary::after { content: ""; position: absolute; top: 12px; right: 8px; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.status-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.status-row > div { border: 1px solid ${ink.border}; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; }
.night-row > div { display: grid; grid-template-columns: 22px 1fr; column-gap: 8px; align-items: center; }
.night-row i { width: 16px; height: 16px; border-radius: 4px; border: 1px solid ${night.border}; grid-row: span 3; align-self: start; margin-top: 2px; }
.night-row code, .night-row span { grid-column: 2; background: none; padding: 0; color: ${ink.secondary}; font-size: 11.5px; }
.state-row > div { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; }
.state-row .pills { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.state-row small, .state-row code { background: none; padding: 0; color: ${ink.secondary}; font-size: 11.5px; }
.night-chip { display: inline-flex; padding: 4px; border-radius: 999px; background: ${night.page}; }
.pairs { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.pairs th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: ${ink.secondary}; font-weight: 600; padding: 8px 12px 8px 0; border-bottom: 1px solid ${ink.border}; }
.pairs td { padding: 10px 12px 10px 0; border-bottom: 1px solid ${ink.subtle}; vertical-align: middle; }
.pair-sample { display: inline-block; padding: 6px 12px; border-radius: 7px; font-weight: 500; border: 1px solid ${ink.border}; }
.pass { font-size: 11px; font-weight: 600; color: ${state.open.text}; background: ${state.open.surface}; border-radius: 999px; padding: 2px 7px; margin-left: 4px; }
.files td:first-child { white-space: nowrap; width: 170px; }

/* type */
.glyphs { font-size: 132px; line-height: 1; letter-spacing: -0.05em; font-weight: 650; margin: 14px 0 12px; font-variation-settings: "opsz" 32; }
.alphabet { font-size: 17px; line-height: 1.5; color: ${ink.text}; margin: 0; letter-spacing: 0; }
.alphabet.mono { font-family: var(--tl-font-mono); font-size: 15px; color: ${violet[600]}; margin-top: 12px; }
.systems { margin: 18px 0 0; display: grid; gap: 0; }
.systems > div { display: grid; grid-template-columns: 170px 1fr; align-items: baseline; padding: 12px 0; border-bottom: 1px solid ${ink.subtle}; }
.systems > div:last-child { border-bottom: 0; }
.systems dt { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
.systems dd { margin: 0; font-size: 13.5px; color: ${ink.secondary}; }
.type-scale { width: 100%; border-collapse: collapse; margin-top: 28px; }
.type-scale td { padding: 14px 16px 14px 0; border-bottom: 1px solid ${ink.subtle}; vertical-align: middle; font-size: 12.5px; color: ${ink.secondary}; }
.type-scale td:first-child { width: 190px; }
.type-scale td:first-child b { display: block; color: ${ink.text}; font-size: 13.5px; }
.type-scale td:nth-child(2) { color: ${ink.text}; }
.type-scale td:last-child { width: 250px; padding-right: 0; }
.rules > div { border-top: 2px solid ${ink.text}; padding-top: 12px; font-size: 13.5px; color: ${ink.secondary}; }
.rules b { color: ${ink.text}; display: block; margin-bottom: 2px; }

/* language */
.depth { display: flex; gap: 14px; background: #FFFFFF; }
.depth > div { flex: 1; padding: 14px; font-size: 12px; color: ${ink.secondary}; }
.depth b { display: block; color: ${ink.text}; font-size: 13px; }
.depth > .depth-lane { border-radius: 8px; background: var(--tl-surface-inset); }
.depth > .depth-card { border-radius: 7px; border: 1px solid var(--tl-border); background: var(--tl-surface-card); box-shadow: var(--tl-elevation-raised); }
.depth > .depth-menu { border-radius: 10px; background: var(--tl-surface-overlay); box-shadow: var(--tl-elevation-overlay); }
.depth > .depth-dialog { border-radius: 12px; background: var(--tl-surface-overlay); box-shadow: var(--tl-elevation-dialog); }
.chips { display: flex; flex-direction: column; gap: 14px; }
.chips > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.state { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 9px; border: 1px solid; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.state.has-icon { padding-left: 7px; }
.state svg, .closed-tag svg { flex: none; }
.tag.closed-tag, .ui-tag.closed-tag { gap: 3px; color: var(--tl-status-done); background: var(--tl-status-done-surface); border-color: var(--tl-status-done-border); }
.tag { display: inline-flex; align-items: center; height: 20px; padding: 0 6px; border: 1px solid var(--tl-tag-border); border-radius: 4px; background: var(--tl-tag-bg); color: var(--tl-tag-fg); font-size: 11px; font-weight: 500; }
.counter { display: inline-grid; place-items: center; min-width: 20px; height: 18px; padding: 0 6px; border: 1px solid var(--tl-border-subtle); border-radius: 6px; background: var(--tl-fill-neutral); color: var(--tl-text-muted); font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.avatars { display: inline-flex; margin-left: 6px; }
.avatars i { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; font-style: normal; font-size: 11px; font-weight: 600; box-shadow: 0 0 0 2px var(--tl-surface-panel); }
.avatars i + i { margin-left: -4px; }
.avatars .more { background: var(--tl-fill-neutral-hover); color: var(--tl-text-secondary); letter-spacing: -0.02em; }
.lane-label { display: inline-flex; align-items: center; gap: 7px; margin-right: 6px; padding: 5px 6px 5px 10px; border-radius: 8px; background: var(--tl-surface-inset); font-size: 12px; font-weight: 600; }
.lane-label i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.lane-label .counter { margin-left: 8px; }
.shapes { display: flex; gap: 14px; align-items: flex-start; }
.shapes > div { flex: 1; font-size: 12px; color: ${ink.secondary}; }
.shapes i { display: block; height: 48px; border: 1.5px solid ${violet[600]}; background: ${violet[50]}; margin-bottom: 8px; }
.shapes b { display: block; color: ${ink.text}; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ui-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--tl-control-border); border-radius: 7px; background: var(--tl-control-bg); box-shadow: var(--tl-control-shadow); color: var(--tl-control-fg); font-size: 13px; font-weight: 550; white-space: nowrap; }
.ui-button.primary { background: var(--tl-button-primary-bg); border-color: var(--tl-button-primary-border); color: var(--tl-button-primary-fg); box-shadow: var(--tl-button-primary-shadow); }
.ui-button.ghost { background: transparent; border-color: transparent; box-shadow: none; color: var(--tl-text-secondary); }
.ui-button.danger { background: var(--tl-danger-solid); border-color: var(--tl-danger-solid-border); color: var(--tl-on-danger); box-shadow: var(--tl-button-primary-shadow); }
.ui-segment { display: inline-flex; gap: 3px; padding: 2px; border: 1px solid var(--tl-segment-border); border-radius: 7px; background: var(--tl-segment-track); }
.ui-segment > span { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 4px; color: var(--tl-text-muted); font-size: 12px; font-weight: 500; }
.ui-segment > .current { background: var(--tl-segment-selected-bg); box-shadow: var(--tl-segment-selected-shadow); color: var(--tl-text-secondary); }
.ui-field { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 150px; height: 32px; padding: 0 12px; border: 1px solid var(--tl-border-input); border-radius: 7px; background: var(--tl-surface-input); color: var(--tl-text-muted); font-size: 13px; }
.ui-field.is-focused { border-color: var(--tl-focus-ring); box-shadow: 0 0 0 3px var(--tl-focus-glow); color: var(--tl-text-primary); gap: 0; }
.caret { width: 1px; height: 16px; margin-left: 1px; background: var(--tl-text-primary); }
.ui { display: grid; grid-template-columns: 156px 1fr; border: 1px solid var(--tl-border); border-radius: 12px; overflow: hidden; background: var(--tl-surface-page); color: var(--tl-text-primary); font-size: 12.5px; line-height: 1.4; min-height: 360px; }
.ui-side { background: var(--tl-surface-sidebar); border-right: 1px solid var(--tl-border); padding: 12px 8px; }
.ui-brand { display: flex; align-items: center; gap: 8px; font-weight: 650; font-size: 14px; letter-spacing: -0.02em; padding: 2px 6px 14px; }
.ui-nav { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; margin-bottom: 1px; border-radius: 7px; color: var(--tl-text-secondary); font-weight: 500; }
.ui-nav svg { flex: none; color: var(--tl-control-icon); }
.ui-nav.current { background: var(--tl-surface-current); color: var(--tl-text-selected); }
.ui-nav.current svg { color: currentColor; }
.ui-label { padding: 14px 8px 4px; font-size: 10px; font-weight: 600; letter-spacing: 1.4px; text-transform: uppercase; color: var(--tl-text-muted); }
.ui-main { padding: 12px 14px 14px; min-width: 0; }
.ui-crumbs { font-size: 11.5px; color: var(--tl-text-muted); }
.ui-head { display: flex; align-items: center; gap: 8px; margin-top: 1px; }
.ui-head b { font-size: 18px; font-weight: 650; letter-spacing: -0.4px; }
.ui-spacer { flex: 1; }
.ui-head .ui-button { height: 26px; padding: 0 10px; font-size: 12px; gap: 4px; }
.ui-main > .ui-segment { margin-top: 8px; }
.ui-main > .ui-segment > span { height: 22px; padding: 0 8px; font-size: 11.5px; }
.ui-board { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; align-items: start; }
.ui-lane { min-height: 236px; padding: 8px 6px 1px; border-radius: 8px; background: var(--tl-surface-inset); }
.ui-lane-head { display: flex; align-items: center; gap: 6px; height: 20px; padding: 0 2px 0 4px; margin-bottom: 7px; font-size: 11.5px; color: var(--tl-text-muted); }
.ui-lane-head b { font-weight: 600; color: var(--tl-text-primary); }
.ui-lane-head svg { flex: none; }
.ui-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.ui-count { margin-left: auto; display: inline-grid; place-items: center; min-width: 18px; height: 17px; padding: 0 5px; border: 1px solid var(--tl-border-subtle); border-radius: 6px; background: var(--tl-fill-neutral); font-size: 10.5px; font-weight: 500; color: var(--tl-text-muted); }
.ui-card { margin-bottom: 6px; padding: 7px 9px 8px 10px; border: 1px solid var(--tl-border); border-radius: 7px; background: var(--tl-surface-card); box-shadow: var(--tl-elevation-raised); }
.ui-card.is-hover { border-color: var(--tl-border-strong); box-shadow: var(--tl-elevation-hover); }
.ui-card-top { display: flex; align-items: center; gap: 6px; height: 18px; font-size: 11px; font-weight: 500; color: var(--tl-text-muted); }
.ui-check { width: 13px; height: 13px; flex: none; border: 1px solid var(--tl-border-check); border-radius: 4px; background: var(--tl-surface-input); }
.ui-card-actions { display: inline-flex; gap: 6px; margin-left: auto; color: var(--tl-control-icon); }
.ui-card p { margin: 3px 0 7px; font-size: 12.5px; line-height: 1.35; font-weight: 500; }
.ui-card.is-closed p { color: var(--tl-text-muted); }
.ui-tags { display: flex; gap: 4px; }
.ui-tag { display: inline-flex; align-items: center; height: 18px; padding: 0 5px; border: 1px solid var(--tl-tag-border); border-radius: 4px; background: var(--tl-tag-bg); color: var(--tl-tag-fg); font-size: 10.5px; font-weight: 500; }
.ui-card-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; font-size: 11px; color: var(--tl-text-muted); }
.ui-card-foot span { display: inline-flex; align-items: center; gap: 4px; }
.ui-avatar { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; font-style: normal; font-size: 9.5px; font-weight: 600; }

/* voice */
.say { border: 1px solid ${ink.border}; border-radius: 12px; overflow: hidden; font-size: 14px; }
.say > div { padding: 12px 16px; display: grid; grid-template-columns: 38px 1fr; }
.say span { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; padding-top: 3px; }
.say .yes span { color: ${state.open.text}; }
.say .no { background: ${ink.subtle}; color: ${ink.secondary}; border-top: 1px solid ${ink.border}; }
.say s { text-decoration-color: ${ink.muted}; }
.say .no span { color: ${state.danger.text}; }

/* in use */
.mock { margin: 0; }
.mock > div, .mock > pre, .mock > img.card { border: 1px solid ${ink.border}; border-radius: 12px; overflow: hidden; }
.mock img.card { width: 100%; height: auto; }
.tabs { display: flex; flex-direction: column; }
.tabstrip { display: flex; align-items: flex-end; gap: 4px; padding: 14px 14px 0; height: 62px; font-size: 12px; }
.tabstrip.light { background: #DEE1E6; color: ${ink.text}; }
.tabstrip.dark { background: #202124; color: #E8EAED; }
.tab { display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 34px; border-radius: 10px 10px 0 0; background: #FFFFFF; width: 236px; white-space: nowrap; }
.tabstrip.dark .tab { background: #35363A; }
.tab i { margin-left: auto; font-style: normal; opacity: 0.55; font-size: 14px; }
.tab.idle { background: transparent !important; opacity: 0.7; width: 130px; }
.tab.idle b { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid currentColor; opacity: 0.6; }
.dock { height: 124px; display: flex; align-items: center; justify-content: center; gap: 14px; background: linear-gradient(140deg, ${violet[100]}, #E0F2FE 60%, #FCE7F3); }
.dock span { width: 64px; height: 64px; border-radius: 22%; background: rgba(255,255,255,0.6); border: 1px solid rgba(255,255,255,0.9); }
.dock-icon { filter: drop-shadow(0 8px 14px rgba(28,17,64,0.28)); }
.signin { display: grid; grid-template-columns: 1fr 1fr; margin-top: 20px; }
.signin-story { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start; gap: 36px; padding: 40px 44px; background: var(--tl-story-surface); border-right: 1px solid var(--tl-border); }
.story-eyebrow { display: block; margin-bottom: 12px; font-size: 10px; line-height: 16px; font-weight: 650; letter-spacing: 1.65px; color: var(--tl-text-muted); }
.signin-story h4 { margin: 0; font-size: 42px; line-height: 1.15; letter-spacing: -1.6px; font-weight: 650; color: var(--tl-story-ink); }
.signin-story p { max-width: 380px; margin: 20px 0 0; font-size: 14px; line-height: 1.65; color: var(--tl-text-muted); }
.signin-story svg { margin: 30px 0 4px; }
.signin-story small { font-size: 11px; color: var(--tl-text-muted); }
.signin-main { display: grid; place-items: center; padding: 36px 30px; background: var(--tl-surface-panel); }
.signin-card { display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 330px; }
.signin-icon { display: grid; place-items: center; width: 43px; height: 43px; margin-bottom: 11px; border: 1px solid var(--tl-border); border-radius: 10px; background: var(--tl-surface-subtle); color: var(--tl-text-muted); }
.signin-card h4 { margin: 0; font-size: 25px; line-height: 32px; font-weight: 650; letter-spacing: -0.8px; }
.signin-card > p { margin: -4px 0 8px; font-size: 13px; color: var(--tl-text-muted); }
.signin-card label { display: grid; gap: 6px; font-size: 13px; font-weight: 550; color: var(--tl-text-primary); }
.signin-card .ui-button { height: 38px; margin-top: 6px; }
.signin-card small { margin-top: 14px; text-align: center; font-size: 10px; color: var(--tl-text-muted); }
.terminal { margin: 0; background: ${night.page}; color: ${night.secondary}; font-family: var(--tl-font-mono); font-size: 13px; line-height: 1.3; padding: 22px 24px; border-color: ${night.page} !important; min-height: 230px; }
.terminal .v { color: ${violet[400]}; font-family: "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.terminal .dim { color: ${night.muted}; }
.terminal b { color: #FFFFFF; font-weight: 600; }
footer { max-width: 1280px; margin: 0 auto; padding: 32px 80px 64px; border-top: 1px solid ${ink.border}; font-size: 12.5px; color: ${ink.secondary}; display: flex; justify-content: space-between; align-items: center; }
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
    <div class="cover-meta"><div><b>Version ${VERSION}</b>Brand kit</div><div><b>Thread Violet</b>${brand.violet}</div><div><b>Inter</b>The brand and the app</div><div><b>JetBrains Mono</b>Code in the kit</div></div>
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
