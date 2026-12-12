import AppKit

// Threadline brand mark (brand/src/logo.mjs): a line, a thread, and a knot
// on a 48-unit grid (module u = 6, stroke = 6, round caps).
// App icon: Thread Violet (#7050D9) tile, white line and thread, pale violet knot (#DDD5FE).
// Menu bar template: monochrome black mark for automatic light/dark adaptation.
// Vector paths are rendered at every native icon size, never upscaled from a small PNG.
func markStrokes() -> NSBezierPath {
    let path = NSBezierPath()
    // The line: M9 9H39
    path.move(to: NSPoint(x: 9, y: 9))
    path.line(to: NSPoint(x: 39, y: 9))
    // The thread: M24 9V24A12 12 0 0 0 36 36
    path.move(to: NSPoint(x: 24, y: 9))
    path.line(to: NSPoint(x: 24, y: 24))
    path.appendArc(withCenter: NSPoint(x: 36, y: 24), radius: 12,
                   startAngle: 180, endAngle: 90, clockwise: true)
    path.lineWidth = 6
    path.lineCapStyle = .round
    path.lineJoinStyle = .round
    return path
}

func markKnot() -> NSBezierPath {
    // The knot: circle cx=36 cy=36 r=6
    NSBezierPath(ovalIn: NSRect(x: 30, y: 30, width: 12, height: 12))
}

func render(pixels: Int, template: Bool, to url: URL) throws {
    let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
    let context = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0,
                            space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
    let size = CGFloat(pixels)
    if !template {
        // Thread Violet (#7050D9) rounded tile following macOS icon margins (80% tile, ~22% corner radius).
        NSColor(srgbRed: 112/255, green: 80/255, blue: 217/255, alpha: 1).setFill()
        NSBezierPath(roundedRect: NSRect(x: size * 0.10, y: size * 0.10, width: size * 0.80, height: size * 0.80),
                     xRadius: size * 0.18, yRadius: size * 0.18).fill()
    }
    // Inside the 80% tile, the 48-unit grid spans 48/64 = 75% (0.60 of canvas), matching threadline-icon.svg.
    // Below 48 px, enlarge by 1.125× (matching favicon.svg) so the strokes and knot stay crisp.
    let glyph = template ? size * 1.04 : size * (pixels < 48 ? 0.675 : 0.60)
    let inset = (size - glyph) / 2
    let transform = AffineTransform(translationByX: inset, byY: size - inset)
    let native = NSAffineTransform(transform: transform)
    native.scaleX(by: glyph / 48, yBy: -glyph / 48)
    native.concat()
    (template ? NSColor.black : NSColor.white).setStroke()
    markStrokes().stroke()
    if template {
        NSColor.black.setFill()
    } else {
        // Knot (#DDD5FE): pale violet only inside the app icon.
        NSColor(srgbRed: 221/255, green: 213/255, blue: 254/255, alpha: 1).setFill()
    }
    markKnot().fill()
    NSGraphicsContext.restoreGraphicsState()
    let image = NSBitmapImageRep(cgImage: context.makeImage()!)
    try image.representation(using: .png, properties: [:])!.write(to: url)
}

let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let iconset = output.appendingPathComponent("AppIcon.iconset", isDirectory: true)
try FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: true)
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        try render(pixels: points * scale, template: false,
                   to: iconset.appendingPathComponent("icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"))
    }
}
for scale in [1, 2] {
    try render(pixels: 18 * scale, template: true,
               to: output.appendingPathComponent("MenuBarIcon\(scale == 2 ? "@2x" : "").png"))
}
