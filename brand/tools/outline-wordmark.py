#!/usr/bin/env python3
"""Outline the Threadline wordmark from Inter and write brand/src/wordmark.json.

The wordmark ships as outlines so no logo file depends on an installed font.
Run this only to change the wordmark's weight, tracking or text:

    python3 -m venv /tmp/tl-brand && /tmp/tl-brand/bin/pip install fonttools brotli uharfbuzz
    /tmp/tl-brand/bin/python brand/tools/outline-wordmark.py
    node brand/build.mjs

The font comes from the app's own dependency (run `bun install` first).
"""
import io
import json
import pathlib

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parents[2]
FONT = ROOT / "node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2"
OUT = ROOT / "brand/src/wordmark.json"

TEXT = "Threadline"
WEIGHT = 650      # between Semibold and Bold: holds up next to the 6-unit mark stroke
OPTICAL_SIZE = 32  # Inter Display
TRACKING = -0.025  # em, added between glyphs after kerning
UNITS = 1000       # units per em of the written outline


def main() -> None:
    source = TTFont(FONT)
    source.flavor = None
    instance = instancer.instantiateVariableFont(source, {"opsz": OPTICAL_SIZE, "wght": WEIGHT})
    data = io.BytesIO()
    instance.save(data)
    font = TTFont(io.BytesIO(data.getvalue()))
    upm = font["head"].unitsPerEm
    glyphs = font.getGlyphSet()
    order = font.getGlyphOrder()

    buffer = hb.Buffer()
    buffer.add_str(TEXT)
    buffer.guess_segment_properties()
    hb.shape(hb.Font(hb.Face(data.getvalue())), buffer)

    scale = UNITS / upm
    x = 0.0
    commands = []
    bounds = BoundsPen(glyphs)
    last = len(buffer.glyph_infos) - 1
    for index, (info, position) in enumerate(zip(buffer.glyph_infos, buffer.glyph_positions)):
        glyph = glyphs[order[info.codepoint]]
        # Flip y: font outlines are y-up, SVG is y-down. The baseline is y = 0.
        matrix = (scale, 0, 0, -scale, (x + position.x_offset) * scale, 0)
        pen = SVGPathPen(glyphs, ntos=lambda value: ("%.2f" % value).rstrip("0").rstrip("."))
        glyph.draw(TransformPen(pen, matrix))
        glyph.draw(TransformPen(bounds, matrix))
        commands.append(pen.getCommands())
        x += position.x_advance + (TRACKING * upm if index < last else 0)

    OUT.write_text(json.dumps({
        "text": TEXT,
        "font": "Inter Display (Inter Variable, opsz %d)" % OPTICAL_SIZE,
        "weight": WEIGHT,
        "tracking": TRACKING,
        "unitsPerEm": UNITS,
        "advance": round(x * scale, 2),
        "bounds": [round(value, 2) for value in bounds.bounds],
        "capHeight": round(font["OS/2"].sCapHeight * scale, 2),
        "xHeight": round(font["OS/2"].sxHeight * scale, 2),
        "d": "".join(commands),
    }, indent=2) + "\n")
    print("wrote", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()
