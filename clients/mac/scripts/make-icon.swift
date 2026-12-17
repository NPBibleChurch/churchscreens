// Renders the ChurchScreens mark into AppIcon.icns. Run: swift scripts/make-icon.swift Resources/AppIcon.icns
import AppKit

func png(_ px: Int) -> Data {
    let s = CGFloat(px)
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let ctx = NSGraphicsContext.current!.cgContext
    let rect = CGRect(x: s * 0.07, y: s * 0.07, width: s * 0.86, height: s * 0.86)
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: s * 0.2, cornerHeight: s * 0.2, transform: nil)); ctx.clip()
    ctx.setFillColor(NSColor(srgbRed: 0.047, green: 0.125, blue: 0.106, alpha: 1).cgColor); ctx.fill(rect)
    func arch(_ w: CGFloat, _ h: CGFloat, _ color: NSColor, bottom: CGFloat) {
        let r = w / 2, cx = s / 2
        let p = CGMutablePath(); p.move(to: CGPoint(x: cx - r, y: bottom)); p.addLine(to: CGPoint(x: cx - r, y: bottom + h - r))
        p.addArc(center: CGPoint(x: cx, y: bottom + h - r), radius: r, startAngle: .pi, endAngle: 0, clockwise: true); p.addLine(to: CGPoint(x: cx + r, y: bottom)); p.closeSubpath()
        ctx.setFillColor(color.cgColor); ctx.addPath(p); ctx.fillPath()
    }
    arch(s * 0.46, s * 0.58, NSColor(srgbRed: 0.18, green: 0.36, blue: 0.30, alpha: 1), bottom: s * 0.2)
    arch(s * 0.24, s * 0.36, NSColor(srgbRed: 0.914, green: 0.635, blue: 0.231, alpha: 1), bottom: s * 0.2)
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.icns"
let set = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("cs.iconset")
try? FileManager.default.removeItem(at: set); try! FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! png(px).write(to: set.appendingPathComponent("icon_\(name).png"))
}
let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil"); p.arguments = ["-c", "icns", set.path, "-o", out]; try! p.run(); p.waitUntilExit()
print("wrote \(out)")
