import AppKit
import SwiftUI

/// Threadline brand mark (brand/src/logo.mjs) on its 48-unit grid: a line, a thread, and a knot.
struct ThreadlineMark: View {
    var size: CGFloat = 15

    var body: some View {
        Canvas { context, canvasSize in
            let scale = min(canvasSize.width, canvasSize.height) / 48
            let xOffset = (canvasSize.width - 48 * scale) / 2
            let yOffset = (canvasSize.height - 48 * scale) / 2
            let pt = { (x: CGFloat, y: CGFloat) in CGPoint(x: xOffset + x * scale, y: yOffset + y * scale) }

            var strokes = Path()
            // The line: M9 9H39
            strokes.move(to: pt(9, 9))
            strokes.addLine(to: pt(39, 9))
            // The thread: M24 9V24A12 12 0 0 0 36 36 (quarter-circle cubic approximation)
            strokes.move(to: pt(24, 9))
            strokes.addLine(to: pt(24, 24))
            strokes.addCurve(to: pt(36, 36), control1: pt(24, 30.6274), control2: pt(29.3726, 36))

            context.stroke(
                strokes,
                with: .foreground,
                style: StrokeStyle(lineWidth: 6 * scale, lineCap: .round, lineJoin: .round)
            )
            let knot = Path(ellipseIn: CGRect(x: xOffset + 30 * scale, y: yOffset + 30 * scale,
                                              width: 12 * scale, height: 12 * scale))
            context.fill(knot, with: .foreground)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    /// Programmatic template NSImage fallback when MenuBarIcon.png is not in the bundle (e.g. `swift run`).
    static func templateImage(size: CGFloat = 18) -> NSImage {
        let image = NSImage(size: NSSize(width: size, height: size), flipped: false) { rect in
            NSGraphicsContext.saveGraphicsState()
            let glyph = min(rect.width, rect.height) * 1.04
            let insetX = (rect.width - glyph) / 2
            let insetY = (rect.height - glyph) / 2
            let transform = AffineTransform(translationByX: insetX, byY: rect.height - insetY)
            let native = NSAffineTransform(transform: transform)
            native.scaleX(by: glyph / 48, yBy: -glyph / 48)
            native.concat()

            let strokes = NSBezierPath()
            strokes.move(to: NSPoint(x: 9, y: 9))
            strokes.line(to: NSPoint(x: 39, y: 9))
            strokes.move(to: NSPoint(x: 24, y: 9))
            strokes.line(to: NSPoint(x: 24, y: 24))
            strokes.appendArc(withCenter: NSPoint(x: 36, y: 24), radius: 12,
                              startAngle: 180, endAngle: 90, clockwise: true)
            strokes.lineWidth = 6
            strokes.lineCapStyle = .round
            strokes.lineJoinStyle = .round
            NSColor.black.setStroke()
            strokes.stroke()

            NSColor.black.setFill()
            NSBezierPath(ovalIn: NSRect(x: 30, y: 30, width: 12, height: 12)).fill()
            NSGraphicsContext.restoreGraphicsState()
            return true
        }
        image.isTemplate = true
        return image
    }
}
