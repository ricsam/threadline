#!/usr/bin/env node
// Builds the Threadline brand kit from brand/src: logo SVGs, tokens, the brand sheet, and (with Playwright)
// the PNG, ICO and social-card exports.
//
//   node brand/build.mjs            everything; needs Playwright with Chromium for the raster files
//   node brand/build.mjs --svg      vector files, tokens and the brand sheet only (no dependencies)
//
// Playwright is not a dependency of the app. For the raster files, install it without saving:
//   bun add --no-save playwright-core && bunx playwright-core install chromium
// or point PLAYWRIGHT_FROM at a directory whose node_modules has playwright-core.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { iconSvg, logoFiles } from "./src/logo.mjs";
import { tokensCss, tokensJson } from "./src/tokens.mjs";
import { sheetHtml } from "./src/sheet.mjs";
import { socialCardHtml } from "./src/social.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const vectorOnly = process.argv.includes("--svg");

function write(path, content) {
  const target = join(here, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

// ---- Vector files, tokens, brand sheet ----
const svgs = Object.fromEntries(logoFiles());
for (const [path, content] of Object.entries(svgs)) write(path, content);
write("tokens/tokens.json", JSON.stringify(tokensJson(), null, 2) + "\n");
write("tokens/tokens.css", tokensCss());
write("index.html", sheetHtml());
console.log(`wrote ${Object.keys(svgs).length} SVG files, tokens and index.html`);
if (vectorOnly) process.exit(0);

// ---- Raster files ----
function loadChromium() {
  const bases = [process.env.PLAYWRIGHT_FROM && resolve(process.env.PLAYWRIGHT_FROM) + "/", import.meta.url].filter(Boolean);
  for (const base of bases) {
    for (const name of ["playwright-core", "playwright"]) {
      try {
        return createRequire(base)(name).chromium;
      } catch {}
    }
  }
  console.error("Raster files need Playwright: bun add --no-save playwright-core && bunx playwright-core install chromium (or run with --svg).");
  process.exit(1);
}

const browser = await loadChromium().launch();

async function renderSvg(svg, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const sized = svg.replace(/ width="[^"]*" height="[^"]*"/, ` width="${width}" height="${height}"`);
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${sized}`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } });
  await page.close();
  return png;
}

async function renderPage(html, width, height, { scale = 1, selector, baseUrl } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  if (baseUrl) await page.goto(baseUrl);
  else await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const png = selector
    ? await page.locator(selector).screenshot()
    : await page.screenshot({ clip: { x: 0, y: 0, width, height } });
  await page.close();
  return png;
}

/** An .ico that holds PNG images (supported everywhere that matters since Windows Vista). */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size === 256 ? 0 : size, entry);
    header.writeUInt8(size === 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.png)]);
}

// App icon, rounded, at the usual sizes.
const icon = svgs["icon/threadline-icon.svg"];
for (const size of [1024, 512, 256, 128, 64, 32]) write(`icon/threadline-icon-${size}.png`, await renderSvg(icon, size, size));

// Favicons: the small-size drawing (larger mark) up to 48 px, the regular icon above.
const small = svgs["favicon/favicon.svg"];
const smallPngs = [];
for (const size of [16, 32, 48]) smallPngs.push({ size, png: await renderSvg(small, size, size) });
write("favicon/favicon.ico", ico(smallPngs));
write("favicon/favicon-32.png", smallPngs[1].png);
const square = svgs["icon/threadline-icon-square.svg"];
write("favicon/apple-touch-icon.png", await renderSvg(square, 180, 180));
write("favicon/icon-192.png", await renderSvg(icon, 192, 192));
write("favicon/icon-512.png", await renderSvg(icon, 512, 512));
// Maskable: full bleed, mark inside the central 80 % safe zone.
write("favicon/icon-maskable-512.png", await renderSvg(iconSvg({ rounded: false, markScale: 0.9 }), 512, 512));

// Logos as transparent PNGs, 4× the 36-unit lockup height.
for (const name of ["threadline-logo", "threadline-logo-dark", "threadline-logo-ink", "threadline-logo-white", "threadline-logo-stacked", "threadline-logo-stacked-dark"]) {
  const source = svgs[`logo/${name}.svg`];
  const [, width, height] = source.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
  const factor = name.includes("stacked") ? 6 : 4;
  write(`logo/png/${name}.png`, await renderSvg(source, Math.round(width * factor), Math.round(height * factor)));
}
for (const name of ["threadline-mark", "threadline-mark-dark", "threadline-mark-ink", "threadline-mark-white"]) {
  write(`logo/png/${name}.png`, await renderSvg(svgs[`logo/${name}.svg`], 512, 512));
}

// Social cards.
const fontFile = join(here, "../node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2");
if (!existsSync(fontFile)) {
  console.error("Social cards need Inter from the app's dependencies: run `bun install` first.");
  process.exit(1);
}
const fontData = readFileSync(fontFile).toString("base64");
const monoData = readFileSync(join(here, "../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2")).toString("base64");
write("social/og-card.png", await renderPage(socialCardHtml({ width: 1200, height: 630, fontData, monoData }), 1200, 630));
write("social/github-social-preview.png", await renderPage(socialCardHtml({ width: 1280, height: 640, fontData, monoData }), 1280, 640));
write("social/og-card-light.png", await renderPage(socialCardHtml({ width: 1200, height: 630, fontData, monoData, theme: "light" }), 1200, 630));

// Previews of the brand sheet for brand/README.md.
const sheetUrl = pathToFileURL(join(here, "index.html")).href;
for (const section of ["cover", "logo", "color", "type", "language", "voice", "in-use"]) {
  write(`preview/${section}.png`, await renderPage(null, 1280, 900, { scale: 1, selector: `#${section}`, baseUrl: sheetUrl }));
}

await browser.close();
console.log("wrote PNG, ICO and social files");
