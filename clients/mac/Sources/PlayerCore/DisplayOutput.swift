import Foundation
import AppKit
import CoreVideo
import QuartzCore
import CoreImage
import IOSurface

/// A connected display the player can take over.
public struct DisplayInfo: Identifiable, Equatable, Hashable {
    public let id: UInt32
    public let name: String
    public let width: Int
    public let height: Int
    public let isMain: Bool
    public var detail: String { "\(width)×\(height)\(isMain ? " · main" : "")" }
}

public enum Displays {
    public static func all() -> [DisplayInfo] {
        NSScreen.screens.compactMap { s in
            guard let id = s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32 else { return nil }
            let scale = s.backingScaleFactor
            return DisplayInfo(id: id, name: s.localizedName, width: Int(s.frame.width * scale), height: Int(s.frame.height * scale), isMain: s == NSScreen.screens.first)
        }
    }
    /// 0 means "automatic": the first display that isn't the main one (the one with the menu bar), else the main one.
    public static func resolve(_ id: UInt32) -> NSScreen? {
        let screens = NSScreen.screens
        func num(_ s: NSScreen) -> UInt32? { s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32 }
        if id != 0, let s = screens.first(where: { num($0) == id }) { return s }
        return screens.dropFirst().first ?? screens.first
    }
}

/// Plays the output full screen, borderless, on one display. Frames arrive from the render queue.
public final class DisplayOutput {
    private var window: NSWindow?
    private var layer: CALayer?
    private var held: [CVPixelBuffer] = []         // keeps the last few buffers out of the pool while the layer scans them
    private let lock = NSLock()
    private var pending = false
    public private(set) var currentScreenID: UInt32 = 0

    public init() {}

    /// Main thread.
    public func show(on screen: NSScreen) {
        let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32 ?? 0
        if window == nil || currentScreenID != id { close() ; build(on: screen, id: id) }
        else { window?.setFrame(screen.frame, display: true) }
        window?.orderFrontRegardless()
    }

    public func close() {
        window?.orderOut(nil); window?.contentView = nil; window = nil; layer = nil; held.removeAll()
    }

    private func build(on screen: NSScreen, id: UInt32) {
        final class Blank: NSWindow { override var canBecomeKey: Bool { false }; override var canBecomeMain: Bool { false }
            override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r } }
        let w = Blank(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false, screen: screen)
        w.isReleasedWhenClosed = false; w.backgroundColor = .black; w.hasShadow = false; w.isOpaque = true
        // On the display that has the menu bar, stay below it so the player's menu stays reachable.
        w.level = id == Displays.all().first(where: { $0.isMain })?.id ? .floating : .statusBar
        w.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        let v = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
        v.wantsLayer = true
        let l = CALayer(); l.backgroundColor = NSColor.black.cgColor; l.contentsGravity = .resizeAspect; l.frame = v.bounds
        l.autoresizingMask = [.layerWidthSizable, .layerHeightSizable]; l.magnificationFilter = .linear; l.minificationFilter = .trilinear
        v.layer?.addSublayer(l); v.layer?.backgroundColor = NSColor.black.cgColor
        w.contentView = v; w.setFrame(screen.frame, display: true)
        window = w; layer = l; currentScreenID = id
    }

    /// What the window's layer is showing right now, as PNG. For verification where screen capture isn't permitted.
    public func contentsPNG() -> Data? {
        guard let l = layer, let c = l.contents, CFGetTypeID(c as CFTypeRef) == IOSurfaceGetTypeID() else { return nil }
        let ci = CIImage(ioSurface: unsafeBitCast(c as AnyObject, to: IOSurfaceRef.self))
        return CIContext().pngRepresentation(of: ci, format: .BGRA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    }
    public var windowInfo: String { window.map { "\($0.frame) level \($0.level.rawValue) visible \($0.isVisible)" } ?? "no window" }

    /// Any thread. Drops a frame rather than queueing if the main thread is behind.
    public func enqueue(_ pb: CVPixelBuffer) {
        lock.lock(); if pending { lock.unlock(); return }; pending = true; lock.unlock()
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.lock.lock(); self.pending = false; self.lock.unlock()
            guard let layer = self.layer else { return }
            CATransaction.begin(); CATransaction.setDisableActions(true)
            if let surface = CVPixelBufferGetIOSurface(pb)?.takeUnretainedValue() { layer.contents = surface }
            CATransaction.commit()
            self.held.append(pb); if self.held.count > 3 { self.held.removeFirst() }
        }
    }
}
