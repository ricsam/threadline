// The Threadline mark and its lockups, built from one geometry definition.
//
// The mark is drawn on a 48-unit grid with a 6-unit module (u):
//   the line    a horizontal stroke, 6u wide, on the top edge
//   the thread  drops from the middle of the line for 2.5u, then turns through a quarter circle of radius 2u
//   the knot    a disc of diameter 2u where the thread ends
// Every stroke is 1u wide with round caps, so the mark fills a 36 × 36 square with a 1u margin inside the grid.

import { readFileSync } from "node:fs";
import { brand } from "./tokens.mjs";

export const wordmark = JSON.parse(readFileSync(new URL("./wordmark.json", import.meta.url), "utf8"));

export const GRID = 48;
export const U = 6;
export const MARK = {
  stroke: U,
  line: "M9 9H39",
  thread: "M24 9V24A12 12 0 0 0 36 36",
  knot: { cx: 36, cy: 36, r: U },
  // Visual extent inside the grid.
  box: { x: 6, y: 6, size: 36 },
};

const number = (value) => String(Math.round(value * 1000) / 1000);

/** The mark's shapes in grid coordinates, as an SVG fragment. `knot` defaults to the line colour. */
export function markShapes({ line, knot = line, transform = "" } = {}) {
  const open = transform ? `<g transform="${transform}">` : "<g>";
  return `${open}<path d="${MARK.line}" fill="none" stroke="${line}" stroke-width="${MARK.stroke}" stroke-linecap="round"/><path d="${MARK.thread}" fill="none" stroke="${line}" stroke-width="${MARK.stroke}" stroke-linecap="round"/><circle cx="${MARK.knot.cx}" cy="${MARK.knot.cy}" r="${MARK.knot.r}" fill="${knot}"/></g>`;
}

const svg = (width, height, body, title = "Threadline") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${number(width)} ${number(height)}" width="${number(width)}" height="${number(height)}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;

/** The mark alone on its 48-unit grid (the 1u margin is part of the file). */
export function markSvg({ line, knot } = {}) {
  return svg(GRID, GRID, markShapes({ line, knot }));
}

/**
 * The app icon: a Thread Violet tile on a 64-unit grid with the mark in white and the knot in pale violet.
 * `rounded: false` gives the full-bleed square for platforms that apply their own mask.
 * `markScale` enlarges the mark around the centre; the favicon uses it to stay legible at 16 px.
 */
export function iconSvg({ rounded = true, markScale = 1, tile = brand.violet, line = "#FFFFFF", knot = brand.knot } = {}) {
  const size = 64;
  const offset = (size - GRID * markScale) / 2;
  const transform = `translate(${number(offset)} ${number(offset)})${markScale === 1 ? "" : ` scale(${number(markScale)})`}`;
  return svg(size, size, `<rect width="${size}" height="${size}"${rounded ? ' rx="14"' : ""} fill="${tile}"/>${markShapes({ line, knot, transform })}`);
}

function wordmarkPath({ x, baseline, capHeight, fill }) {
  const scale = capHeight / wordmark.capHeight;
  return {
    path: `<path transform="translate(${number(x - wordmark.bounds[0] * scale)} ${number(baseline)}) scale(${Number(scale.toFixed(6))})" d="${wordmark.d}" fill="${fill}"/>`,
    width: (wordmark.bounds[2] - wordmark.bounds[0]) * scale,
    scale,
  };
}

/** Horizontal lockup. Mark height is 1.25 × the wordmark's cap height; the gap is 2u. Tight view box. */
export function logoSvg({ mark = brand.violet, knot = mark, word = brand["logo-ink"] } = {}) {
  const height = MARK.box.size;
  const capHeight = height / 1.25;
  const baseline = (height + capHeight) / 2;
  const text = wordmarkPath({ x: height + 2 * U, baseline, capHeight, fill: word });
  const width = Math.ceil(height + 2 * U + text.width);
  return svg(width, height, markShapes({ line: mark, knot, transform: `translate(${-MARK.box.x} ${-MARK.box.y})` }) + text.path);
}

/** Stacked lockup: the mark centred above the wordmark. */
export function stackedSvg({ mark = brand.violet, knot = mark, word = brand["logo-ink"] } = {}) {
  const capHeight = 16;
  const gap = 11;
  const measure = wordmarkPath({ x: 0, baseline: 0, capHeight, fill: word });
  const width = Math.ceil(measure.width);
  const baseline = MARK.box.size + gap + capHeight;
  const text = wordmarkPath({ x: (width - measure.width) / 2, baseline, capHeight, fill: word });
  const markX = (width - MARK.box.size) / 2 - MARK.box.x;
  const height = baseline + Math.ceil(wordmark.bounds[3] * measure.scale * 10) / 10;
  return svg(width, height, markShapes({ line: mark, knot, transform: `translate(${number(markX)} ${-MARK.box.y})` }) + text.path);
}

/** The wordmark alone, cap height 24 units, cropped to the ink. */
export function wordmarkSvg({ word = brand["logo-ink"] } = {}) {
  const capHeight = 24;
  const scale = capHeight / wordmark.capHeight;
  const top = -wordmark.bounds[1] * scale;
  const text = wordmarkPath({ x: 0, baseline: top, capHeight, fill: word });
  return svg(Math.ceil(text.width), Math.ceil((top + wordmark.bounds[3] * scale) * 10) / 10, text.path);
}

/** The logo files the build writes: [path relative to brand/, svg]. The logo keeps its own ink (`logo-ink`). */
export function logoFiles() {
  const white = "#FFFFFF";
  const paper = brand["logo-paper"];
  const ink = brand["logo-ink"];
  return [
    ["logo/threadline-logo.svg", logoSvg()],
    ["logo/threadline-logo-dark.svg", logoSvg({ mark: brand.lilac, word: paper })],
    ["logo/threadline-logo-ink.svg", logoSvg({ mark: ink })],
    ["logo/threadline-logo-white.svg", logoSvg({ mark: white, word: white })],
    ["logo/threadline-logo-stacked.svg", stackedSvg()],
    ["logo/threadline-logo-stacked-dark.svg", stackedSvg({ mark: brand.lilac, word: paper })],
    ["logo/threadline-mark.svg", markSvg({ line: brand.violet })],
    ["logo/threadline-mark-dark.svg", markSvg({ line: brand.lilac })],
    ["logo/threadline-mark-ink.svg", markSvg({ line: ink })],
    ["logo/threadline-mark-white.svg", markSvg({ line: white })],
    ["logo/threadline-mark-currentcolor.svg", markSvg({ line: "currentColor" })],
    ["logo/threadline-wordmark.svg", wordmarkSvg()],
    ["logo/threadline-wordmark-white.svg", wordmarkSvg({ word: white })],
    ["icon/threadline-icon.svg", iconSvg()],
    ["icon/threadline-icon-square.svg", iconSvg({ rounded: false })],
    ["favicon/favicon.svg", iconSvg({ markScale: 1.125 })],
  ];
}
