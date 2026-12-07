// The brand sheet (brand/index.html): the visual guidelines, generated so that every swatch, ratio and
// drawing comes from the same tokens and geometry as the assets themselves.

import { brand, contrast, ink, night, radius, shadow, status, type, violet } from "./tokens.mjs";
import { GRID, MARK, U, markShapes } from "./logo.mjs";
import { threadIllustration } from "./social.mjs";

const mark = (color, size, knot = color) =>
  `<svg viewBox="0 0 ${GRID} ${GRID}" width="${size}" height="${size}" aria-hidden="true">${markShapes({ line: color, knot })}</svg>`;
const tile = (size, extra = "") =>
  `<img src="icon/threadline-icon.svg" width="${size}" height="${size}" alt="" ${extra}>`;
const ratio = (a, b) => contrast(a, b).toFixed(1);
const textOn = (hex) => (contrast(hex, "#FFFFFF") >= 4.5 ? "#FFFFFF" : ink[950]);

function section(id, number, title, lead, body) {
  return `<section id="${id}" class="sheet-section"><header class="section-head"><span class="eyebrow">${number}</span><h2>${title}</h2><p class="lead">${lead}</p></header>${body}</section>`;
}

// ---- 01 Logo ----
function conceptPart(active, name, text) {
  const dim = ink[200];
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
    `<text x="${x}" y="${y}" font-size="2.4" text-anchor="${anchor}" fill="${ink[600]}" font-family="JetBrains Mono, ui-monospace, monospace">${text}</text>`;
  const dimension = (d) => `<path d="${d}" fill="none" stroke="${ink[500]}" stroke-width="0.3"/>`;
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
    <text x="115.5" y="-15" font-size="5" text-anchor="middle" fill="${ink[600]}" font-family="JetBrains Mono, ui-monospace, monospace">clear space = the knot’s diameter (2u)</text>
  </svg>`;
}

function misuse() {
  const logo = (style = "", attributes = "") => `<img src="logo/threadline-logo.svg" height="26" alt="" style="${style}" ${attributes}>`;
  const items = [
    [logo("transform:scaleX(1.35)"), "Don’t stretch or squeeze it."],
    [logo("filter:hue-rotate(110deg) saturate(1.4)"), "Don’t recolour it outside the palette."],
    [logo("transform:rotate(-12deg)"), "Don’t rotate or tilt it."],
    [`<span style="display:flex;align-items:center;gap:9px;font:400 26px Georgia,serif;color:${ink[950]}">${mark(brand.violet, 30)}Threadline</span>`, "Don’t retype the wordmark."],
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
        <p>Together they fill a 6u × 6u square, with 1u of margin inside the grid. In the app icon the same drawing sits on a 64-unit tile with a 14-unit corner radius, white on Thread Violet, the knot in lilac.</p>
        <h3>Wordmark</h3>
        <p>Inter Display at weight 650, tracked −2.5&nbsp;%, shipped as outlines. In the horizontal lockup the mark is 1.25 × the cap height and the gap is 2u.</p>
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
      ${cell("on-paper", `<span class="icons">${mark(brand.violet, 72)}${mark(brand.ink, 72)}</span>`, "Mark · <code>threadline-mark.svg</code>, <code>-ink</code>")}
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
  const rows = [
    ["Ink on Paper", ink[950], "#FFFFFF", "Body text"],
    ["Secondary text on Paper", ink[600], "#FFFFFF", "Metadata"],
    ["Thread Violet on Paper", violet[600], "#FFFFFF", "Links, issue references, the logo"],
    ["White on Thread Violet", "#FFFFFF", violet[600], "App icon, accent buttons, badges"],
    ["Violet 700 on Violet 50", violet[700], violet[50], "Selected rows, tinted callouts"],
    ["Text on Night", "#F3F4F6", night.page, "Dark body text"],
    ["Lilac on Night", violet[400], night.page, "Dark links, the logo on dark"],
    ["Lilac on dark panel", violet[400], night.panel, "Links inside cards and dialogs"],
  ];
  return `<table class="pairs"><thead><tr><th>Pairing</th><th>Sample</th><th>Contrast</th><th>Use</th></tr></thead><tbody>${rows.map(([name, fg, bg, use]) => {
    const value = contrast(fg, bg);
    return `<tr><td>${name}</td><td><span class="pair-sample" style="color:${fg};background:${bg}">Clear thread 128</span></td><td><b>${value.toFixed(1)}:1</b> <span class="pass">${value >= 7 ? "AAA" : value >= 4.5 ? "AA" : "AA large"}</span></td><td>${use}</td></tr>`;
  }).join("")}</tbody></table>`;
}

function colorSection() {
  return section("color", "02 — Colour", "One violet, a lot of quiet.", "Threadline is a neutral workspace with a single hue. Violet marks where attention belongs: the brand, the current selection, a link, focus. It is a thread through the interface, never a fill.", `
    <div class="swatches">
      ${swatch("Thread Violet", brand.violet, "Brand, accent, focus", "big")}
      ${swatch("Ink", brand.ink, "Text, primary buttons")}
      ${swatch("Paper", brand.paper, "Light surfaces", "bordered")}
      ${swatch("Night", brand.night, "Dark surfaces")}
      ${swatch("Lilac", brand.lilac, "Violet on dark")}
      ${swatch("Knot", brand.knot, "The knot in the app icon")}
    </div>
    <div class="proportion" aria-label="Proportion of colour in a typical screen"><i style="flex:68;background:#FFFFFF"></i><i style="flex:8;background:${ink[100]}"></i><i style="flex:18;background:${ink[950]}"></i><i style="flex:6;background:${violet[600]}"></i></div>
    <p class="note">A typical screen: about three quarters surface, a fifth ink, and no more than a twentieth violet.</p>
    <h3 class="sub">Scales</h3>
    ${scaleRow("Violet", violet, 600)}
    ${scaleRow("Ink", ink, 950)}
    <div class="grid two align-start">
      <div><h3 class="sub">Status</h3><div class="status-row">${Object.entries(status).map(([name, tones]) =>
        `<div><i style="background:${tones.dot}"></i><b>${name[0].toUpperCase() + name.slice(1)}</b><code>${tones.dot}</code><span>text ${tones.light} / ${tones.dark}</span></div>`).join("")}</div>
        <p class="note">Status colours carry meaning only: open, blocked, failed, done. They never decorate, and violet never stands in for one of them.</p></div>
      <div><h3 class="sub">Dark surfaces</h3><div class="status-row night-row">${Object.entries(night).map(([name, hex]) =>
        `<div><i style="background:${hex};border:1px solid rgba(255,255,255,.16)"></i><b>${name[0].toUpperCase() + name.slice(1)}</b><code>${hex}</code></div>`).join("")}</div>
        <p class="note">Dark mode is composed, not inverted: blue-black surfaces that step up in lightness with elevation, and Lilac in place of Thread Violet for text.</p></div>
    </div>
    <h3 class="sub">Accessible pairings</h3>
    ${pairings()}
  `);
}

// ---- 03 Type ----
function typeSection() {
  const rows = Object.entries(type).map(([name, style]) => {
    const sample = name === "code" ? "!128 · fix/lane-order" : name === "eyebrow" ? "LESS FRICTION. MORE FORWARD." : name === "display" ? "A clear thread." : "Great work starts with a clear thread.";
    const family = name === "code" ? "var(--tl-font-mono)" : "var(--tl-font-sans)";
    return `<tr><td><b>${name[0].toUpperCase() + name.slice(1)}</b><span>${style.size}px / ${style.line} · ${style.weight} · ${style.tracking === 0 ? "0" : (style.tracking > 0 ? "+" : "−") + Math.abs(style.tracking * 100).toFixed(1).replace(/\.0$/, "") + " %"}</span></td>
      <td><div style="font-family:${family};font-size:${style.size}px;line-height:${style.line};letter-spacing:${style.tracking}em;font-weight:${style.weight};${style.size >= 22 ? 'font-variation-settings:"opsz" 32;' : ""}">${sample}</div></td><td>${style.use}</td></tr>`;
  }).join("");
  return section("type", "03 — Type", "Two families, both open.", "Inter for everything people read, JetBrains Mono for everything machines read. Both are free, both ship with the app, so the brand looks the same on a self-hosted instance as it does in the docs.", `
    <div class="grid two specimen">
      <div class="panel pad"><span class="eyebrow">Inter Variable · sans</span>
        <div class="glyphs sans">Aa</div>
        <p class="alphabet">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 !?#@&amp;→</p>
        <p class="note">Headlines use the Display optical size (<code>opsz 32</code>) at weight 650 with tight tracking. Body text is 400 at 14&nbsp;px; labels are 500 to 600.</p></div>
      <div class="panel pad"><span class="eyebrow">JetBrains Mono Variable · mono</span>
        <div class="glyphs mono">!128</div>
        <p class="alphabet mono">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 {}[]()=&gt;/*</p>
        <p class="note">Issue references, IDs, code, commands and keyboard shortcuts. Never for sentences.</p></div>
    </div>
    <table class="type-scale"><tbody>${rows}</tbody></table>
    <div class="grid three rules">
      <div><b>Sentence case.</b> Titles, buttons and menus: “Create issue”, not “Create Issue”. The eyebrow is the only uppercase style.</div>
      <div><b>Tighten as it grows.</b> Tracking goes from 0 at 14&nbsp;px to −3.5&nbsp;% at display sizes. Never track body text.</div>
      <div><b>Numbers line up.</b> Use tabular figures (<code>tnum</code>) in tables, counts and timestamps.</div>
    </div>
  `);
}

// ---- 04 Design language ----
function uiSample(theme) {
  const dark = theme === "dark";
  const thread = dark ? violet[400] : violet[600];
  return `<div class="ui" data-theme="${theme}">
    <div class="ui-side">
      <div class="ui-brand">${tile(22)}Threadline</div>
      <div class="ui-nav active"><i></i>Issues<em>24</em></div>
      <div class="ui-nav"><i></i>Board</div>
      <div class="ui-nav"><i></i>Projects</div>
      <div class="ui-nav"><i></i>Views</div>
    </div>
    <div class="ui-main">
      <div class="ui-row head"><code>!128</code><b>Lanes forget their order after reload</b><span class="badge warn"><i></i>Open</span></div>
      <div class="ui-thread">
        <svg viewBox="0 0 40 150" width="40" height="150" aria-hidden="true"><path d="M14 0V34A12 12 0 0 0 26 46H30M14 34V104A12 12 0 0 0 26 116H30" fill="none" stroke="${thread}" stroke-width="2.5" stroke-linecap="round"/><circle cx="31" cy="46" r="4.5" fill="${thread}"/><circle cx="31" cy="116" r="4.5" fill="${thread}"/></svg>
        <div>
          <div class="ui-comment"><b>Mira</b><span>2 h ago</span><p>Reproduced on 0.53: the sort key resets when a lane is renamed.</p></div>
          <div class="ui-comment"><b>Jonas</b><span>40 min ago</span><p>Fixed in <a>!131</a>. Lane order now survives reloads.</p></div>
        </div>
      </div>
      <div class="ui-actions"><span class="btn primary">Close issue</span><span class="btn">Comment</span><span class="btn accent">Link pull request</span><span class="field">Reply…</span></div>
    </div>
  </div>`;
}

function languageSection() {
  const threadColor = violet[600];
  return section("language", "04 — Design language", "Calm surfaces, crisp edges, one thread.", "The interface is built to disappear behind the work: neutral surfaces, hairline borders, small type set carefully. The brand shows up as a motif rather than as decoration.", `
    <div class="grid two align-start">
      <div>
        <h3 class="sub">The thread motif</h3>
        <div class="panel pad motif">
          <svg viewBox="0 0 420 150" aria-label="Thread motif examples">
            <g fill="none" stroke="${threadColor}" stroke-width="5" stroke-linecap="round">
              <path d="M20 22H150"/>
              <path d="M52 22V56A18 18 0 0 0 70 74H128"/>
              <path d="M52 56V102A18 18 0 0 0 70 120H128"/>
              <path d="M214 30H286A18 18 0 0 1 304 48V74A18 18 0 0 0 322 92H352"/>
              <path d="M214 122H280" stroke-dasharray="0.1 14" stroke="${violet[300]}"/>
              <path d="M214 122H232"/>
            </g>
            <circle cx="132" cy="74" r="8" fill="${threadColor}"/><circle cx="132" cy="120" r="8" fill="${threadColor}"/>
            <circle cx="356" cy="92" r="8" fill="${threadColor}"/>
            <circle cx="296" cy="122" r="8" fill="none" stroke="${violet[300]}" stroke-width="4"/>
          </svg>
        </div>
        <p class="note">Illustrations, reply connectors, empty states and diagrams reuse the mark’s vocabulary: <strong>straight runs, quarter-circle turns, round ends, a knot where something is settled</strong>. A dotted run with an open knot means planned or pending. No other curves, no arrows, no gradients on the thread.</p>
      </div>
      <div>
        <h3 class="sub">Shape and depth</h3>
        <div class="panel pad shapes">
          ${Object.entries(radius).filter(([name]) => name !== "pill").map(([name, value]) => `<div><i style="border-radius:${value}px"></i><b>${name}</b><span>${value}px</span></div>`).join("")}
          <div><i style="border-radius:999px;height:26px;margin-top:22px"></i><b>pill</b><span>999px</span></div>
        </div>
        <div class="panel pad depth">
          <div style="box-shadow:${shadow.card}"><b>Card</b><span>hairline + 1px shadow</span></div>
          <div style="box-shadow:${shadow.raised}"><b>Raised</b><span>menus, popovers</span></div>
          <div style="box-shadow:${shadow.dialog}"><b>Dialog</b><span>modals only</span></div>
        </div>
        <p class="note">Controls are 6&nbsp;px, cards 8 to 12&nbsp;px, the app icon 22&nbsp;% of its width. Borders are 1&nbsp;px hairlines; depth is used for things that float, never for emphasis. Icons are <a href="https://lucide.dev">Lucide</a> at 16&nbsp;px with a 2&nbsp;px round stroke, the same hand as the mark.</p>
      </div>
    </div>
    <h3 class="sub">In the interface</h3>
    <div class="grid two">${uiSample("light")}${uiSample("dark")}</div>
    <div class="grid three rules">
      <div><b>Ink does the work.</b> Primary buttons are ink (or paper, on dark). Violet is for the accent action, links, selection and focus.</div>
      <div><b>One accent per view.</b> If two things are violet, one of them is wrong. Status colours are not accents.</div>
      <div><b>Motion is brief.</b> 120&nbsp;ms for hovers and presses, 200&nbsp;ms for panels, one easing. Nothing bounces.</div>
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
      <div class="signin-story">
        <img src="logo/threadline-logo.svg" height="26" alt="" style="align-self:flex-start">
        <div><span class="eyebrow">Less friction. More forward.</span><h4>Great work starts<br>with a clear thread.</h4><p>A thoughtful space for your projects, issues, and the conversations that move them forward.</p></div>
        <small>Built for teams that build together.</small>
      </div>
      <div class="signin-art">${threadIllustration({ theme: "light" })}</div>
    </div><figcaption>Sign-in: the logo, display type and the thread illustration.</figcaption></figure>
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
* { box-sizing: border-box; }
html { -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
body { margin: 0; font-family: var(--tl-font-sans); font-size: 15px; line-height: 1.55; color: ${ink[950]}; background: #FFFFFF; }
code { font-family: var(--tl-font-mono); font-size: 0.86em; background: ${ink[100]}; padding: 1px 5px; border-radius: 4px; }
a { color: ${violet[600]}; text-decoration: none; }
img, svg { display: block; }
.eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: ${violet[600]}; }
h2 { font-size: 40px; line-height: 1.1; letter-spacing: -0.035em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 10px 0 14px; }
h3 { font-size: 16px; letter-spacing: -0.015em; font-weight: 600; margin: 0 0 10px; }
h3.sub { margin: 44px 0 14px; }
.lead { font-size: 18px; line-height: 1.5; color: ${ink[600]}; max-width: 720px; margin: 0; letter-spacing: -0.01em; }
.note { font-size: 13px; color: ${ink[600]}; margin: 12px 0 0; max-width: 640px; }
.sheet-section { padding: 72px 80px; max-width: 1280px; margin: 0 auto; border-top: 1px solid ${ink[200]}; background: #FFFFFF; }
.section-head { margin-bottom: 40px; }
.grid { display: grid; gap: 20px; margin-top: 20px; }
.grid.two { grid-template-columns: 1fr 1fr; }
.grid.three { grid-template-columns: repeat(3, 1fr); }
.align-start { align-items: start; }
.panel { border: 1px solid ${ink[200]}; border-radius: 12px; background: #FFFFFF; }
.pad { padding: 24px; }
.prose p, .prose li { color: ${ink[800]}; }
.prose ul { padding-left: 18px; margin: 8px 0 16px; }
.prose li { margin: 4px 0; }
.prose h3 { margin-top: 22px; }
.prose h3:first-child { margin-top: 0; }

/* cover */
#cover { background: ${night.page}; color: #F3F4F6; padding: 0; }
.cover-inner { max-width: 1280px; margin: 0 auto; padding: 84px 80px 76px; display: grid; grid-template-columns: 1fr auto; gap: 56px; align-items: center; position: relative; overflow: hidden; }
.cover-inner::before { content: ""; position: absolute; right: -220px; top: -260px; width: 900px; height: 900px; background: radial-gradient(closest-side, rgba(112,80,217,0.24), transparent); }
.cover-inner > * { position: relative; }
#cover .eyebrow { color: ${violet[400]}; }
#cover h1 { font-size: 68px; line-height: 1.02; letter-spacing: -0.04em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 44px 0 20px; }
#cover p { font-size: 19px; line-height: 1.5; color: ${ink[400]}; max-width: 560px; margin: 0; }
.cover-meta { display: flex; gap: 28px; margin-top: 44px; font-size: 13px; color: #8B8B96; }
.cover-meta b { display: block; color: #F3F4F6; font-weight: 500; }
.cover-art { display: flex; align-items: center; justify-content: center; width: 360px; height: 360px; border-radius: 28px; border: 1px solid rgba(255,255,255,0.09); background: ${night.sidebar}; }
.cover-art img { filter: drop-shadow(0 24px 48px rgba(112,80,217,0.45)); }

/* logo */
.concepts .concept { margin: 0; border: 1px solid ${ink[200]}; border-radius: 12px; padding: 20px 24px 22px; display: flex; gap: 18px; align-items: center; }
.concept svg { flex: none; width: 84px; height: 84px; }
.concept figcaption { font-size: 13.5px; color: ${ink[600]}; }
.concept strong { display: block; font-size: 16px; color: ${ink[950]}; letter-spacing: -0.015em; margin-bottom: 3px; }
.construction { width: 100%; height: auto; }
.suite .logo-cell { margin: 0; }
.logo-cell > div { height: 168px; border-radius: 12px; display: flex; align-items: center; justify-content: center; border: 1px solid ${ink[200]}; }
.logo-cell figcaption, .mock figcaption, .misuse figcaption { font-size: 12.5px; color: ${ink[600]}; margin-top: 8px; }
.on-paper > div { background: #FFFFFF; }
.on-subtle > div { background: ${ink[50]}; }
.on-night > div { background: ${night.page}; border-color: ${night.page}; }
.on-violet > div { background: ${violet[600]}; border-color: ${violet[600]}; }
.icons { display: flex; align-items: center; gap: 18px; }
.clearspace { width: 100%; height: auto; }
.minimum { display: flex; flex-direction: column; gap: 18px; min-height: 152px; justify-content: center; }
.minimum > div { display: flex; align-items: center; gap: 16px; font-size: 13px; color: ${ink[600]}; }
.minimum img, .minimum svg { flex: none; }
.minimum > div > :first-child { min-width: 104px; }
.minimum svg, .minimum img[width="16"] { margin-right: 88px; min-width: 0 !important; }
.misuse figure { margin: 0; }
.misuse-art { height: 120px; border: 1px solid ${ink[200]}; border-radius: 12px; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; background: #FFFFFF; }
.misuse-art i { position: absolute; top: 10px; right: 10px; width: 20px; height: 20px; border-radius: 50%; background: ${status.danger.dot}; }
.misuse-art i::before { content: ""; position: absolute; left: 5px; right: 5px; top: 9px; height: 2px; background: #FFFFFF; transform: rotate(-45deg); }

/* colour */
.swatches { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr; gap: 12px; }
.swatch { border-radius: 12px; padding: 16px; height: 168px; display: flex; flex-direction: column; justify-content: flex-end; font-size: 12.5px; }
.swatch strong { font-size: 15px; letter-spacing: -0.01em; }
.swatch.big strong { font-size: 22px; letter-spacing: -0.02em; }
.swatch span { opacity: 0.78; }
.swatch code { background: none; padding: 0; margin-top: 8px; font-size: 12px; }
.swatch.bordered { border: 1px solid ${ink[200]}; }
.proportion { display: flex; height: 14px; border-radius: 999px; overflow: hidden; margin-top: 20px; border: 1px solid ${ink[200]}; }
.scale { display: grid; margin-top: 10px; border-radius: 10px; overflow: hidden; border: 1px solid ${ink[200]}; }
.scale-name { display: flex; align-items: center; padding-left: 14px; font-weight: 600; font-size: 13px; background: #FFFFFF; }
.step { height: 76px; padding: 10px 8px; display: flex; flex-direction: column; justify-content: space-between; font-size: 12px; position: relative; }
.step code { background: none; padding: 0; font-size: 10px; opacity: 0.85; }
.step.primary::after { content: ""; position: absolute; top: 12px; right: 10px; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.status-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.status-row > div { border: 1px solid ${ink[200]}; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; display: grid; grid-template-columns: 22px 1fr; column-gap: 8px; align-items: center; }
.status-row i { width: 16px; height: 16px; border-radius: 50%; grid-row: span 3; align-self: start; margin-top: 2px; }
.status-row code, .status-row span { grid-column: 2; background: none; padding: 0; color: ${ink[600]}; font-size: 11.5px; }
.night-row i { border-radius: 4px; }
.pairs { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.pairs th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: ${ink[600]}; font-weight: 600; padding: 8px 12px 8px 0; border-bottom: 1px solid ${ink[200]}; }
.pairs td { padding: 10px 12px 10px 0; border-bottom: 1px solid ${ink[100]}; vertical-align: middle; }
.pair-sample { display: inline-block; padding: 6px 12px; border-radius: 6px; font-weight: 500; border: 1px solid rgba(9,9,11,0.08); }
.pass { font-size: 11px; font-weight: 600; color: ${status.success.light}; background: rgba(22,163,74,0.09); border-radius: 999px; padding: 2px 7px; margin-left: 4px; }
.files td:first-child { white-space: nowrap; width: 170px; }

/* type */
.glyphs { font-size: 132px; line-height: 1; letter-spacing: -0.05em; font-weight: 650; margin: 14px 0 12px; font-variation-settings: "opsz" 32; }
.glyphs.mono { font-family: var(--tl-font-mono); font-weight: 500; letter-spacing: -0.04em; color: ${violet[600]}; font-size: 112px; padding: 10px 0; }
.alphabet { font-size: 17px; line-height: 1.5; color: ${ink[800]}; margin: 0; letter-spacing: 0; }
.alphabet.mono { font-family: var(--tl-font-mono); font-size: 15px; }
.type-scale { width: 100%; border-collapse: collapse; margin-top: 28px; }
.type-scale td { padding: 14px 16px 14px 0; border-bottom: 1px solid ${ink[100]}; vertical-align: middle; font-size: 12.5px; color: ${ink[600]}; }
.type-scale td:first-child { width: 190px; }
.type-scale td:first-child b { display: block; color: ${ink[950]}; font-size: 13.5px; }
.type-scale td:nth-child(2) { color: ${ink[950]}; }
.type-scale td:last-child { width: 250px; padding-right: 0; }
.rules > div { border-top: 2px solid ${ink[950]}; padding-top: 12px; font-size: 13.5px; color: ${ink[600]}; }
.rules b { color: ${ink[950]}; display: block; margin-bottom: 2px; }

/* language */
.motif svg { width: 100%; height: auto; }
.shapes { display: flex; gap: 16px; align-items: flex-start; }
.shapes > div { flex: 1; font-size: 12px; color: ${ink[600]}; }
.shapes i { display: block; height: 48px; border: 1.5px solid ${violet[600]}; background: ${violet[50]}; margin-bottom: 8px; }
.shapes b { display: block; color: ${ink[950]}; }
.depth { display: flex; gap: 18px; margin-top: 12px; background: ${ink[50]}; }
.depth > div { flex: 1; background: #FFFFFF; border: 1px solid ${ink[200]}; border-radius: 10px; padding: 14px; font-size: 12px; color: ${ink[600]}; }
.depth b { display: block; color: ${ink[950]}; font-size: 13px; }
.ui { display: grid; grid-template-columns: 150px 1fr; border: 1px solid var(--tl-border); border-radius: 12px; overflow: hidden; background: var(--tl-bg); color: var(--tl-text); font-size: 13px; min-height: 290px; }
.ui-side { background: var(--tl-bg-sidebar); border-right: 1px solid var(--tl-border); padding: 12px 8px; }
.ui-brand { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 14px; letter-spacing: -0.02em; padding: 2px 6px 12px; }
.ui-brand img { border-radius: 0; }
.ui-nav { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; color: var(--tl-text-secondary); font-weight: 500; }
.ui-nav i { width: 14px; height: 14px; border-radius: 4px; border: 1.5px solid currentColor; opacity: 0.7; }
.ui-nav em { margin-left: auto; font-style: normal; font-size: 11px; color: var(--tl-text-muted); font-variant-numeric: tabular-nums; }
.ui-nav.active { background: var(--tl-accent-surface); color: var(--tl-accent); }
.ui-main { padding: 16px 18px; min-width: 0; }
.ui-row.head { display: flex; align-items: center; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--tl-border); }
.ui-row code { background: none; padding: 0; color: var(--tl-accent); font-size: 12px; }
.ui-row b { font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.badge { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.badge i { width: 6px; height: 6px; border-radius: 50%; background: ${status.warning.dot}; }
.badge.warn { color: ${status.warning.light}; background: rgba(217,119,6,0.08); border: 1px solid rgba(217,119,6,0.24); }
[data-theme="dark"] .badge.warn { color: ${status.warning.dark}; background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.28); }
.ui-thread { display: grid; grid-template-columns: 40px 1fr; margin-top: 4px; }
.ui-thread > div { min-width: 0; }
.ui-comment { border: 1px solid var(--tl-border); background: var(--tl-bg-panel); border-radius: 8px; padding: 8px 12px; margin-top: 14px; height: 56px; overflow: hidden; }
.ui-comment b { font-weight: 600; font-size: 12.5px; }
.ui-comment span { color: var(--tl-text-muted); font-size: 11px; margin-left: 6px; }
.ui-comment p { margin: 2px 0 0; color: var(--tl-text-prose); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ui-comment a { color: var(--tl-accent); font-family: var(--tl-font-mono); font-size: 12px; }
.ui-actions { display: flex; gap: 8px; margin-top: 18px; align-items: center; }
.btn { border: 1px solid var(--tl-border-strong); border-radius: 6px; padding: 5px 10px; font-size: 12.5px; font-weight: 500; white-space: nowrap; }
.btn.primary { background: var(--tl-button); border-color: var(--tl-button); color: var(--tl-on-button); }
.btn.accent { border-color: transparent; color: var(--tl-accent); padding-left: 2px; padding-right: 2px; }
.field { flex: 1; border: 1px solid var(--tl-focus-ring); box-shadow: 0 0 0 3px var(--tl-accent-surface); border-radius: 6px; padding: 5px 10px; color: var(--tl-text-muted); font-size: 12.5px; min-width: 0; }

/* voice */
.say { border: 1px solid ${ink[200]}; border-radius: 12px; overflow: hidden; font-size: 14px; }
.say > div { padding: 12px 16px; display: grid; grid-template-columns: 38px 1fr; }
.say span { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; padding-top: 3px; }
.say .yes span { color: ${status.success.light}; }
.say .no { background: ${ink[50]}; color: ${ink[600]}; border-top: 1px solid ${ink[200]}; }
.say s { text-decoration-color: ${ink[400]}; }
.say .no span { color: ${status.danger.light}; }

/* in use */
.mock { margin: 0; }
.mock > div, .mock > pre, .mock > img.card { border: 1px solid ${ink[200]}; border-radius: 12px; overflow: hidden; }
.mock img.card { width: 100%; height: auto; }
.tabs { display: flex; flex-direction: column; }
.tabstrip { display: flex; align-items: flex-end; gap: 4px; padding: 14px 14px 0; height: 62px; font-size: 12px; }
.tabstrip.light { background: #DEE1E6; color: ${ink[900]}; }
.tabstrip.dark { background: #202124; color: #E8EAED; }
.tab { display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 34px; border-radius: 10px 10px 0 0; background: #FFFFFF; width: 236px; white-space: nowrap; }
.tabstrip.dark .tab { background: #35363A; }
.tab i { margin-left: auto; font-style: normal; opacity: 0.55; font-size: 14px; }
.tab.idle { background: transparent !important; opacity: 0.7; width: 130px; }
.tab.idle b { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid currentColor; opacity: 0.6; }
.dock { height: 124px; display: flex; align-items: center; justify-content: center; gap: 14px; background: linear-gradient(140deg, ${violet[100]}, #E0F2FE 60%, #FCE7F3); }
.dock span { width: 64px; height: 64px; border-radius: 22%; background: rgba(255,255,255,0.6); border: 1px solid rgba(255,255,255,0.9); }
.dock-icon { filter: drop-shadow(0 8px 14px rgba(28,17,64,0.28)); }
.signin { display: grid; grid-template-columns: 1.1fr 1fr; background: ${ink[100]}; margin-top: 20px; }
.signin-story { padding: 40px 44px; display: flex; flex-direction: column; gap: 44px; justify-content: space-between; }
.signin-story h4 { font-size: 40px; line-height: 1.1; letter-spacing: -0.04em; font-weight: 650; font-variation-settings: "opsz" 32; margin: 10px 0 14px; }
.signin-story p { color: ${ink[600]}; max-width: 360px; margin: 0; font-size: 14px; }
.signin-story small { color: #64646D; font-size: 11px; }
.signin-art { display: flex; align-items: center; justify-content: center; padding: 28px; border-left: 1px solid ${ink[200]}; background: #FFFFFF; }
.signin-art svg { width: 100%; max-width: 400px; height: auto; }
.terminal { margin: 0; background: ${night.page}; color: #D4D4D8; font-family: var(--tl-font-mono); font-size: 13px; line-height: 1.3; padding: 22px 24px; border-color: ${night.page} !important; min-height: 230px; }
.terminal .v { color: ${violet[400]}; font-family: "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.terminal .dim { color: #8B8B96; }
.terminal b { color: #FFFFFF; font-weight: 600; }
footer { max-width: 1280px; margin: 0 auto; padding: 32px 80px 64px; border-top: 1px solid ${ink[200]}; font-size: 12.5px; color: ${ink[600]}; display: flex; justify-content: space-between; align-items: center; }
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
    <div class="cover-meta"><div><b>Version 1.0</b>Brand kit</div><div><b>Thread Violet</b>${brand.violet}</div><div><b>Inter · JetBrains Mono</b>Typefaces</div></div>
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
<footer><img src="logo/threadline-logo.svg" height="20" alt="Threadline"><span>Threadline brand kit 1.0 · MIT licensed with the project · Inter and JetBrains Mono are under the SIL Open Font License</span></footer>
</body>
</html>
`;
}
