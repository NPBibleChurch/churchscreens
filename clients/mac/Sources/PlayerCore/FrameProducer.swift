import Foundation
import CoreImage
import CoreVideo

/// Turns "what time is it" into a picture. Stateful (crossfades, open videos) and not thread-safe:
/// the engine calls it from one render queue only.
public final class FrameProducer {
    public let compositor: Compositor
    private let cache: AssetCache
    private let audioSender: NDISender?
    public var timeline: Timeline?
    /// A slate replaces content entirely (pairing code, errors). Nil = normal playback.
    public var slate: CIImage?
    /// Drawn over content (Identify).
    public var overlay: CIImage?
    public var fadeDuration: TimeInterval = 0.5

    private var images: [String: CIImage] = [:]            // fitted stills by "sha|fit"
    private var currentShowing: String?
    private var current: Content?
    private var pending: (key: String, content: Content, since: Date)?
    private var fadeFrom: CIImage?
    private var fadeStart: Date?
    private var lastOutput: CIImage
    private var lastRetry = Date.distantPast
    public private(set) var nowPlaying: Playing?
    public private(set) var status: String = "Idle"

    enum Content {
        case still(CIImage)
        case video(VideoSource, contain: Bool)
        func image(_ c: Compositor) -> CIImage? {
            switch self {
            case .still(let i): return i
            case .video(let v, let contain): return v.frame().map { c.fit($0, contain: contain) }
            }
        }
        var isReady: Bool { if case .video(let v, _) = self { return v.hasFrame }; return true }
        var failure: String? { if case .video(let v, _) = self, case .failed(let m) = v.state { return m }; return nil }
        func stop() { if case .video(let v, _) = self { v.stop() } }
    }

    public init(compositor: Compositor, cache: AssetCache, audioSender: NDISender?) {
        self.compositor = compositor; self.cache = cache; self.audioSender = audioSender
        lastOutput = compositor.blackImage
    }

    public func reset() {
        current?.stop(); pending?.content.stop(); current = nil; pending = nil; currentShowing = nil; fadeFrom = nil; fadeStart = nil; images.removeAll()
    }

    private func load(_ p: Playing, now: Date) -> Content? {
        let e = p.entry
        if let tk = p.segment.streamTakeover, let u = URL(string: tk.url), e.kind != "never" {
            // Live stream wins while it plays; failure falls back to the sequence on the next attempt.
            if streamFailedUntil < now { return .video(VideoSource(url: u, startAt: 0, live: true, audio: audioSender), contain: true) }
        }
        if e.kind == "stream", let s = e.streamUrl, let u = URL(string: s) {
            return .video(VideoSource(url: u, startAt: 0, live: true, audio: audioSender), contain: e.contain)
        }
        guard let sha = e.sha256, let file = cache.url(forHash: sha) else { return nil }
        if e.isVideo { return .video(VideoSource(url: file, startAt: p.offsetSec, live: false, audio: audioSender), contain: e.contain) }
        let key = "\(sha)|\(e.fit)"
        if let img = images[key] { return .still(img) }
        guard let src = compositor.loadImage(file) else { return nil }
        let fitted = compositor.fit(src, contain: e.contain)
        if images.count > 12 { images.removeAll() }
        images[key] = fitted
        return .still(fitted)
    }
    private var streamFailedUntil = Date.distantPast

    public func frame(at now: Date) -> CIImage {
        var out: CIImage
        if let s = slate { lastOutput = s; return s }
        guard let tl = timeline, let p = TimelineEngine.playing(at: now, in: tl) else {
            nowPlaying = nil; status = timeline == nil ? "Waiting for schedule" : "Nothing scheduled"
            if current != nil { current?.stop(); current = nil; currentShowing = nil }
            lastOutput = compositor.blackImage
            return withOverlay(compositor.blackImage)
        }
        nowPlaying = p
        status = "Playing"
        if p.showing != currentShowing, pending?.key != p.showing, now.timeIntervalSince(lastRetry) > 0.5 || pending == nil {
            lastRetry = now
            if let c = load(p, now: now) { pending?.content.stop(); pending = (p.showing, c, now) }
            else if currentShowing == nil { status = "Downloading media" }
        }
        // A pending item takes over once it has produced a picture, or immediately for stills.
        _ = pending?.content.image(compositor)   // lets a loading video decode its first frame
        if let pend = pending, pend.content.isReady || now.timeIntervalSince(pend.since) > 4 {
            if let f = pend.content.failure { PlayerLog.shared.warn("Playback failed: \(f)"); if p.segment.streamTakeover != nil { streamFailedUntil = now.addingTimeInterval(30) }; pend.content.stop(); pending = nil; currentShowing = p.showing }
            else {
                fadeFrom = current == nil ? nil : lastOutput; fadeStart = current == nil ? nil : now
                current?.stop(); current = pend.content; currentShowing = pend.key; pending = nil
            }
        }
        if let c = current, c.failure != nil { c.stop(); current = nil }
        let base = current?.image(compositor) ?? lastOutput
        out = base
        if let from = fadeFrom, let t0 = fadeStart {
            let m = now.timeIntervalSince(t0) / fadeDuration
            if m >= 1 { fadeFrom = nil; fadeStart = nil } else { out = compositor.blend(from, base, mix: m) }
        }
        lastOutput = out
        return withOverlay(out)
    }

    private func withOverlay(_ img: CIImage) -> CIImage {
        guard let o = overlay else { return img }
        return o.composited(over: img).cropped(to: compositor.canvas)
    }
}
