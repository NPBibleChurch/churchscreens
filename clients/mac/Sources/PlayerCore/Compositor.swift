import Foundation
import CoreImage
import CoreVideo
import CoreGraphics
import AppKit

/// Draws frames off-screen: fit/fill, crossfades and slates, into pooled BGRA pixel buffers.
public final class Compositor {
    public let width: Int
    public let height: Int
    private let ctx: CIContext
    private var pool: CVPixelBufferPool?
    private let black: CIImage
    private let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!

    public init(width: Int, height: Int) {
        self.width = width; self.height = height
        ctx = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!, .outputColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!])
        black = CIImage(color: .black).cropped(to: CGRect(x: 0, y: 0, width: width, height: height))
        let attrs: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
                                    kCVPixelBufferIOSurfacePropertiesKey as String: [:], kCVPixelBufferCGImageCompatibilityKey as String: true]
        CVPixelBufferPoolCreate(nil, [kCVPixelBufferPoolMinimumBufferCountKey as String: 4] as CFDictionary, attrs as CFDictionary, &pool)
    }

    public var canvas: CGRect { CGRect(x: 0, y: 0, width: width, height: height) }
    public var blackImage: CIImage { black }

    /// Scales `image` into the output size. `contain` letterboxes on black; otherwise it fills and crops.
    public func fit(_ image: CIImage, contain: Bool) -> CIImage {
        let e = image.extent
        guard e.width > 0, e.height > 0 else { return black }
        let sx = CGFloat(width) / e.width, sy = CGFloat(height) / e.height
        let s = contain ? min(sx, sy) : max(sx, sy)
        let w = e.width * s, h = e.height * s
        let scaled = image.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY)).transformed(by: CGAffineTransform(scaleX: s, y: s))
            .transformed(by: CGAffineTransform(translationX: (CGFloat(width) - w) / 2, y: (CGFloat(height) - h) / 2))
        return scaled.composited(over: black).cropped(to: canvas)
    }

    /// Cross-dissolve between two frames, `mix` 0 = `a`, 1 = `b`.
    public func blend(_ a: CIImage, _ b: CIImage, mix: Double) -> CIImage {
        let m = max(0, min(1, mix))
        if m <= 0 { return a }
        if m >= 1 { return b }
        let f = CIFilter(name: "CIDissolveTransition")!
        f.setValue(a, forKey: kCIInputImageKey); f.setValue(b, forKey: kCIInputTargetImageKey); f.setValue(m, forKey: kCIInputTimeKey)
        return (f.outputImage ?? b).cropped(to: canvas)
    }

    public func render(_ image: CIImage) -> CVPixelBuffer? {
        guard let pool else { return nil }
        var pbOut: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pbOut) == kCVReturnSuccess, let pb = pbOut else { return nil }
        ctx.render(image, to: pb, bounds: canvas, colorSpace: colorSpace)
        return pb
    }

    public func pngData(_ pb: CVPixelBuffer) -> Data? {
        let ci = CIImage(cvPixelBuffer: pb)
        return ctx.pngRepresentation(of: ci, format: .BGRA8, colorSpace: colorSpace)
    }
    public func cgImage(_ pb: CVPixelBuffer, maxWidth: Int = 640) -> CGImage? {
        var ci = CIImage(cvPixelBuffer: pb)
        let s = min(1, CGFloat(maxWidth) / ci.extent.width)
        if s < 1 { ci = ci.transformed(by: CGAffineTransform(scaleX: s, y: s)) }
        return ctx.createCGImage(ci, from: ci.extent, format: .BGRA8, colorSpace: colorSpace)
    }

    public func loadImage(_ url: URL) -> CIImage? {
        guard let img = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return nil }
        return img
    }
}

/// Full-frame slates drawn with Core Graphics: pairing code, identify, messages.
public enum Slate {
    static let pine900 = NSColor(srgbRed: 0.047, green: 0.125, blue: 0.106, alpha: 1)
    static let candle = NSColor(srgbRed: 0.914, green: 0.635, blue: 0.231, alpha: 1)

    private static func draw(width: Int, height: Int, _ body: (CGContext, CGFloat) -> Void) -> CIImage {
        let cs = CGColorSpace(name: CGColorSpace.sRGB)!
        let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        let scale = CGFloat(height) / 1080
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        body(ctx, scale)
        NSGraphicsContext.restoreGraphicsState()
        return CIImage(cgImage: ctx.makeImage()!)
    }
    private static func text(_ s: String, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor = .white, mono: Bool = false, kern: CGFloat = 0, in rect: CGRect, align: NSTextAlignment = .center) {
        let p = NSMutableParagraphStyle(); p.alignment = align; p.lineBreakMode = .byWordWrapping
        let font = mono ? NSFont.monospacedSystemFont(ofSize: size, weight: weight) : NSFont.systemFont(ofSize: size, weight: weight)
        (s as NSString).draw(in: rect, withAttributes: [.font: font, .foregroundColor: color, .paragraphStyle: p, .kern: kern])
    }
    private static func mark(_ ctx: CGContext, center: CGPoint, scale: CGFloat) {
        // The ChurchScreens arch: pine body with a candle-lit inner arch.
        let w = 120 * scale, h = 150 * scale
        let r = w / 2
        let path = CGMutablePath()
        path.move(to: CGPoint(x: center.x - r, y: center.y - h / 2))
        path.addLine(to: CGPoint(x: center.x - r, y: center.y + h / 2 - r))
        path.addArc(center: CGPoint(x: center.x, y: center.y + h / 2 - r), radius: r, startAngle: .pi, endAngle: 0, clockwise: true)
        path.addLine(to: CGPoint(x: center.x + r, y: center.y - h / 2))
        path.closeSubpath()
        ctx.setFillColor(NSColor(srgbRed: 0.18, green: 0.36, blue: 0.30, alpha: 1).cgColor); ctx.addPath(path); ctx.fillPath()
        let r2 = r * 0.55
        let inner = CGMutablePath()
        inner.move(to: CGPoint(x: center.x - r2, y: center.y - h / 2))
        inner.addLine(to: CGPoint(x: center.x - r2, y: center.y + h / 2 - r - (r - r2) * 0.4 - r2 + r2))
        inner.addArc(center: CGPoint(x: center.x, y: center.y + h / 2 - r - (r - r2) * 0.4), radius: r2, startAngle: .pi, endAngle: 0, clockwise: true)
        inner.addLine(to: CGPoint(x: center.x + r2, y: center.y - h / 2))
        inner.closeSubpath()
        ctx.setFillColor(candle.cgColor); ctx.addPath(inner); ctx.fillPath()
    }

    public static func pairing(code: String, server: String, width: Int, height: Int) -> CIImage {
        draw(width: width, height: height) { ctx, s in
            ctx.setFillColor(pine900.cgColor); ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
            let cx = CGFloat(width) / 2
            mark(ctx, center: CGPoint(x: cx, y: CGFloat(height) - 230 * s), scale: s)
            text("Pair this screen", size: 56 * s, weight: .bold, in: CGRect(x: 0, y: CGFloat(height) - 450 * s, width: CGFloat(width), height: 80 * s))
            text(code, size: 190 * s, weight: .semibold, color: candle, mono: true, kern: 8 * s, in: CGRect(x: 0, y: CGFloat(height) - 700 * s, width: CGFloat(width), height: 230 * s))
            text("In ChurchScreens, open Screens → Pair a screen and enter this code.", size: 34 * s, color: NSColor.white.withAlphaComponent(0.85), in: CGRect(x: 100 * s, y: CGFloat(height) - 800 * s, width: CGFloat(width) - 200 * s, height: 50 * s))
            text(server, size: 26 * s, color: NSColor.white.withAlphaComponent(0.55), mono: true, in: CGRect(x: 100 * s, y: 70 * s, width: CGFloat(width) - 200 * s, height: 40 * s))
        }
    }
    public static func message(_ title: String, detail: String? = nil, width: Int, height: Int) -> CIImage {
        draw(width: width, height: height) { ctx, s in
            ctx.setFillColor(pine900.cgColor); ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
            mark(ctx, center: CGPoint(x: CGFloat(width) / 2, y: CGFloat(height) / 2 + 120 * s), scale: s * 0.8)
            text(title, size: 60 * s, weight: .bold, in: CGRect(x: 80 * s, y: CGFloat(height) / 2 - 90 * s, width: CGFloat(width) - 160 * s, height: 90 * s))
            if let d = detail { text(d, size: 32 * s, color: NSColor.white.withAlphaComponent(0.75), in: CGRect(x: 120 * s, y: CGFloat(height) / 2 - 190 * s, width: CGFloat(width) - 240 * s, height: 90 * s)) }
        }
    }
    /// Shown on top of content for a few seconds when an admin presses "Identify".
    public static func identify(name: String, ndiName: String, width: Int, height: Int) -> CIImage {
        draw(width: width, height: height) { ctx, s in
            ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
            let box = CGRect(x: CGFloat(width) * 0.12, y: CGFloat(height) * 0.32, width: CGFloat(width) * 0.76, height: CGFloat(height) * 0.36)
            ctx.setFillColor(candle.cgColor); ctx.addPath(CGPath(roundedRect: box, cornerWidth: 28 * s, cornerHeight: 28 * s, transform: nil)); ctx.fillPath()
            text(name, size: 130 * s, weight: .bold, color: NSColor(srgbRed: 0.1, green: 0.08, blue: 0.02, alpha: 1), in: CGRect(x: box.minX, y: box.midY - 20 * s, width: box.width, height: 160 * s))
            text(ndiName, size: 36 * s, weight: .medium, color: NSColor(srgbRed: 0.1, green: 0.08, blue: 0.02, alpha: 0.8), mono: true, in: CGRect(x: box.minX, y: box.minY + 40 * s, width: box.width, height: 50 * s))
        }
    }
}
