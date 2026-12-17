import Foundation
import Combine
import CoreImage
import CoreVideo
import AppKit

public enum PlayerState: Equatable {
    case needsServer
    case pairing(code: String)
    case connecting
    case running
    case error(String)
}

/// Owns everything: pairing, sync, cache, the render loop, NDI and the push socket.
@MainActor
public final class PlayerEngine: ObservableObject {
    @Published public private(set) var state: PlayerState = .connecting
    @Published public private(set) var screen: ScreenInfo?
    @Published public private(set) var nowPlayingTitle: String = "—"
    @Published public private(set) var playlistName: String = "—"
    @Published public private(set) var segmentStatus: String = "Idle"
    @Published public private(set) var online = false
    @Published public private(set) var lastSync: Date?
    @Published public private(set) var ndiAvailable = false
    @Published public private(set) var ndiName = ""
    @Published public private(set) var ndiConnections = 0
    @Published public private(set) var downloading = 0
    @Published public private(set) var previewImage: CGImage?
    @Published public private(set) var cacheBytes = 0
    @Published public private(set) var updateAvailable: UpdateInfo?
    @Published public private(set) var fps: Double = 0
    @Published public var previewEnabled = false
    @Published public private(set) var ndiEnabled = true
    @Published public private(set) var displayEnabled = false
    @Published public private(set) var displayID: UInt32 = 0
    @Published public private(set) var displays: [DisplayInfo] = []
    /// The display is actually showing the output right now (enabled and the chosen display is connected).
    @Published public private(set) var displayActive = false
    @Published public private(set) var displayName = ""

    public let settings: PlayerSettings
    private let cache = AssetCache()
    private var api: DeviceAPI?
    private var manifest: Manifest?
    private var etag: String?
    private var producer: FrameProducer?
    private var sender: NDISender?
    private let display = DisplayOutput()
    private var lastOutput: (width: Int, height: Int, fps: Int, name: String, audio: Bool)?
    private var screenObserver: NSObjectProtocol?
    private var timer: DispatchSourceTimer?
    private let renderQueue = DispatchQueue(label: "org.churchscreens.render", qos: .userInteractive)
    private var tasks: [Task<Void, Never>] = []
    private var socket: URLSessionWebSocketTask?
    private var frames = 0
    private var fpsStamp = Date()
    private var lastPreview = Date.distantPast
    private var renderedPlaying: Playing?

    public init(settings: PlayerSettings = .shared) {
        self.settings = settings
        ndiEnabled = settings.ndiEnabled; displayEnabled = settings.displayEnabled; displayID = settings.displayID
        displays = Displays.all()
        screenObserver = NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.displays = Displays.all(); self?.refreshDisplay() }
        }
    }

    /// Fills the published state without starting anything. Used only to render UI screenshots.
    public func debugFill(state: PlayerState, screen: ScreenInfo? = nil, online: Bool = true, nowPlaying: String = "—", playlist: String = "—", ndi: Bool = true, receivers: Int = 0, display: Bool = false, ndiOn: Bool = true) {
        self.state = state; self.screen = screen; self.online = online; nowPlayingTitle = nowPlaying; playlistName = playlist
        ndiAvailable = ndi; ndiName = screen.map { "CHURCHSCREENS (\($0.name))" } ?? ""; ndiConnections = receivers; lastSync = Date(); cacheBytes = 4_800_000; fps = 30
        ndiEnabled = ndiOn; displayEnabled = display; displayActive = display; displayName = "LG UltraFine"
        displays = [DisplayInfo(id: 1, name: "Built-in Retina Display", width: 3024, height: 1964, isMain: true), DisplayInfo(id: 2, name: "LG UltraFine", width: 3840, height: 2160, isMain: false)]; displayID = 2
    }

    // MARK: lifecycle

    public func start() {
        stop()
        NDIRuntime.shared.load(); ndiAvailable = NDIRuntime.shared.isAvailable
        displays = Displays.all(); refreshDisplay()
        guard let base = settings.serverBase else { state = .needsServer; showSlate(nil); return }
        api = DeviceAPI(base: base, token: settings.deviceToken)
        if settings.deviceToken == nil { beginPairing() } else { beginRunning() }
    }
    public func stop() {
        tasks.forEach { $0.cancel() }; tasks = []
        socket?.cancel(with: .goingAway, reason: nil); socket = nil
        timer?.cancel(); timer = nil
    }
    public func unpair() { settings.resetPairing(); start() }

    // MARK: outputs

    public func displayDebug() -> (Data?, String) { (display.contentsPNG(), display.windowInfo) }

    public func setNDIEnabled(_ on: Bool) {
        settings.ndiEnabled = on; ndiEnabled = on
        if let o = lastOutput { configureOutput(width: o.width, height: o.height, fps: o.fps, name: o.name, audio: o.audio) }
    }
    public func setDisplayEnabled(_ on: Bool) { settings.displayEnabled = on; displayEnabled = on; refreshDisplay() }
    public func setDisplayID(_ id: UInt32) { settings.displayID = id; displayID = id; refreshDisplay() }

    /// Shows or hides the full-screen window to match the settings and the connected displays.
    private func refreshDisplay() {
        guard displayEnabled, let screen = Displays.resolve(displayID) else {
            display.close(); displayActive = false; displayName = ""
            if displayEnabled { PlayerLog.shared.warn("The chosen display isn't connected.") }
            return
        }
        let wasActive = displayActive
        display.show(on: screen); displayActive = true; displayName = screen.localizedName
        if !wasActive { PlayerLog.shared.info("Full-screen output on \(screen.localizedName)") }
    }

    // MARK: pairing

    private func beginPairing() {
        state = .connecting
        configureOutput(width: 1920, height: 1080, fps: 30, name: "CHURCHSCREENS (Unpaired)", audio: false)
        let nonce = settings.pairingNonce
        tasks.append(Task { [weak self] in
            guard let self else { return }
            var attempt = 0
            while !Task.isCancelled {
                do {
                    guard let api = self.api else { return }
                    let start = try await api.pairStart(nonce: nonce, model: AppInfo.model)
                    self.state = .pairing(code: start.code)
                    self.showSlate(Slate.pairing(code: start.code, server: self.settings.serverURL, width: 1920, height: 1080))
                    PlayerLog.shared.info("Pairing code \(start.code)")
                    while !Task.isCancelled {
                        try await Task.sleep(nanoseconds: 3_000_000_000)
                        switch try await api.pairPoll(nonce: nonce) {
                        case .waiting: continue
                        case .expired: throw APIError.http(410, "expired")
                        case .paired(let token, let screenId):
                            self.settings.deviceToken = token; self.settings.screenId = screenId
                            PlayerLog.shared.info("Paired as screen \(screenId)")
                            self.start(); return
                        }
                    }
                } catch is CancellationError { return } catch {
                    attempt += 1
                    self.state = .error(error.localizedDescription)
                    self.showSlate(Slate.message("Can't reach the server", detail: self.settings.serverURL, width: 1920, height: 1080))
                    PlayerLog.shared.warn("Pairing: \(error.localizedDescription)")
                    try? await Task.sleep(nanoseconds: UInt64(min(30, 3 * attempt)) * 1_000_000_000)
                }
            }
        })
    }

    // MARK: running

    private func beginRunning() {
        state = .connecting
        // Start from the last known manifest so a reboot while offline still plays.
        if let data = try? Data(contentsOf: PlayerPaths.manifestFile), let m = try? JSON.decoder.decode(Manifest.self, from: data) { apply(m, persist: false); PlayerLog.shared.info("Loaded cached manifest") }
        tasks.append(Task { [weak self] in await self?.syncLoop() })
        tasks.append(Task { [weak self] in await self?.heartbeatLoop() })
        tasks.append(Task { [weak self] in await self?.socketLoop() })
        tasks.append(Task { [weak self] in await self?.uiLoop() })
        tasks.append(Task { [weak self] in await self?.updateLoop() })
    }

    private func syncLoop() async {
        var failures = 0
        while !Task.isCancelled {
            do {
                try await syncOnce()
                failures = 0; online = true
            } catch APIError.unauthorized(let m) {
                PlayerLog.shared.error("Removed from server: \(m)")
                settings.resetPairing(); start(); return
            } catch is CancellationError { return } catch {
                failures += 1; online = false
                PlayerLog.shared.warn("Sync failed: \(error.localizedDescription)")
                if manifest == nil { state = .error(error.localizedDescription) }
            }
            // Pushes arrive over the socket; this is the safety net.
            try? await Task.sleep(nanoseconds: UInt64(failures == 0 ? 60 : min(60, 5 * failures)) * 1_000_000_000)
        }
    }
    private var syncRequested = false
    public func requestSync(force: Bool = false) {
        if force { etag = nil }
        Task { try? await syncOnce() }
    }

    private func syncOnce() async throws {
        guard let api else { return }
        switch try await api.manifest(etag: etag) {
        case .notModified: lastSync = Date()
        case .changed(let m):
            apply(m, persist: true)
            lastSync = Date()
        }
        online = true
        if case .error = state { state = .running }
    }

    private func apply(_ m: Manifest, persist: Bool) {
        let prev = manifest?.screen
        manifest = m; etag = m.etag; screen = m.screen
        if persist, let d = try? JSON.encoder.encode(m) { try? d.write(to: PlayerPaths.manifestFile, options: .atomic) }
        let s = m.screen
        let name = "CHURCHSCREENS (\(s.name))"
        if prev?.resolution != s.resolution || prev?.frameRate != s.frameRate || prev?.audioEnabled != s.audioEnabled || prev?.name != s.name || producer == nil {
            configureOutput(width: s.resolution.width, height: s.resolution.height, fps: s.frameRate, name: name, audio: s.audioEnabled)
        }
        slateCode = nil
        producer?.slate = nil
        let tl = m.timeline
        renderQueue.async { [weak self] in self?.producer?.timeline = tl }
        state = .running
        cache.prune(keep: Set(m.assets.map { $0.sha256 }))
        Task { await self.downloadNeeded(m) }
    }

    private func downloadNeeded(_ m: Manifest) async {
        guard let api else { return }
        let needed = TimelineEngine.neededHashes(from: Date(), horizon: 14 * 86400, in: m.timeline)
        let bySha = Dictionary(m.assets.map { ($0.sha256, $0) }, uniquingKeysWith: { a, _ in a })
        let todo = needed.compactMap { bySha[$0] }.filter { cache.url(for: $0) == nil }
        downloading = todo.count
        for a in todo {
            if Task.isCancelled { return }
            do { try await cache.ensure(a, api: api) } catch { PlayerLog.shared.warn("Download: \(error.localizedDescription)") }
            downloading = max(0, downloading - 1)
        }
        cacheBytes = cache.usedBytes
    }

    // MARK: output

    private var slateCode: String?
    private func showSlate(_ img: CIImage?) {
        let image = img ?? Slate.message("Set up ChurchScreens", detail: "Click the menu-bar icon and enter your server address.", width: 1920, height: 1080)
        renderQueue.async { [weak self] in self?.producer?.slate = image }
        if producer == nil { configureOutput(width: 1920, height: 1080, fps: 30, name: "CHURCHSCREENS (Unpaired)", audio: false); renderQueue.async { [weak self] in self?.producer?.slate = image } }
    }

    private func configureOutput(width: Int, height: Int, fps: Int, name: String, audio: Bool) {
        timer?.cancel(); timer = nil
        lastOutput = (width, height, fps, name, audio)
        sender = nil   // destroys the previous NDI source before the new one registers its name
        let s = ndiEnabled ? NDISender(name: name, frameRate: fps) : nil
        sender = s; ndiName = name; ndiAvailable = NDIRuntime.shared.isAvailable
        let disp = display
        let comp = Compositor(width: width, height: height)
        let prod = FrameProducer(compositor: comp, cache: cache, audioSender: audio ? s : nil)
        prod.timeline = manifest?.timeline
        producer = prod
        let t = DispatchSource.makeTimerSource(queue: renderQueue)
        let interval = 1.0 / Double(max(1, fps))
        t.schedule(deadline: .now(), repeating: interval, leeway: .milliseconds(1))
        t.setEventHandler { [weak self, weak prod] in
            guard let prod else { return }
            let now = Date()
            let img = prod.frame(at: now)
            guard let pb = prod.compositor.render(img) else { return }
            s?.send(pb)
            disp.enqueue(pb)
            self?.afterFrame(pb, prod: prod, now: now)
        }
        t.resume(); timer = t
        PlayerLog.shared.info("Output \(width)×\(height) @ \(fps) fps \(ndiEnabled ? "as “\(name)”\(s == nil ? " (NDI unavailable)" : "")" : "(NDI off)")")
    }

    private nonisolated func afterFrame(_ pb: CVPixelBuffer, prod: FrameProducer, now: Date) {
        let wantPreview: Bool = DispatchQueue.main.sync { self.previewEnabled && now.timeIntervalSince(self.lastPreview) > 0.25 }
        var cg: CGImage?
        if wantPreview { cg = prod.compositor.cgImage(pb) }
        let playing = prod.nowPlaying; let status = prod.status
        DispatchQueue.main.async {
            self.frames += 1
            let dt = now.timeIntervalSince(self.fpsStamp)
            if dt >= 2 { self.fps = Double(self.frames) / dt; self.frames = 0; self.fpsStamp = now }
            if let cg { self.previewImage = cg; self.lastPreview = now }
            self.renderedPlaying = playing
            if self.segmentStatus != status { self.segmentStatus = status }
        }
    }

    private func uiLoop() async {
        while !Task.isCancelled {
            nowPlayingTitle = renderedPlaying?.entry.title ?? "—"
            playlistName = renderedPlaying?.segment.playlistName ?? "—"
            ndiConnections = sender?.connectionCount ?? 0
            cacheBytes = cache.usedBytes
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
    }

    /// Renders the current frame to PNG. Used by --snapshot and the "Save frame" menu item.
    public func snapshotPNG() async -> Data? {
        await withCheckedContinuation { cont in
            renderQueue.async { [weak self] in
                guard let prod = self?.producer, let pb = prod.compositor.render(prod.frame(at: Date())) else { cont.resume(returning: nil); return }
                cont.resume(returning: prod.compositor.pngData(pb))
            }
        }
    }

    // MARK: heartbeat, socket, commands

    private func heartbeatLoop() async {
        while !Task.isCancelled {
            await sendHeartbeat()
            try? await Task.sleep(nanoseconds: 30_000_000_000)
        }
    }
    private func sendHeartbeat() async {
        guard let api else { return }
        let p = renderedPlaying
        let outs = [sender != nil ? "NDI" : nil, displayActive ? "Display" : nil].compactMap { $0 }
        var health: [String: HealthValue] = ["ndi": .bool(sender != nil), "display": .bool(displayActive), "outputs": .string(outs.isEmpty ? "None" : outs.joined(separator: " + ")), "ndiConnections": .int(ndiConnections), "fps": .double((fps * 10).rounded() / 10),
                                             "downloading": .int(downloading), "status": .string(segmentStatus)]
        let thermal = ProcessInfo.processInfo.thermalState
        health["thermal"] = .string(["nominal", "fair", "serious", "critical"][thermal.rawValue])
        let hb = Heartbeat(agentVersion: AppInfo.version, capabilities: DeviceAPI.capabilities,
                           nowPlaying: p.map { .init(slideId: $0.entry.slideId, title: $0.entry.title, playlist: $0.segment.playlistName) },
                           cache: .init(usedBytes: cache.usedBytes, freeBytes: cache.freeBytes), health: health, etag: etag)
        do { try await api.heartbeat(hb); try await api.uploadLogs(PlayerLog.shared.takeUnsent()) }
        catch APIError.unauthorized { settings.resetPairing(); start() }
        catch { /* offline: next beat retries */ }
    }

    private func socketLoop() async {
        var delay: UInt64 = 2
        while !Task.isCancelled {
            guard let api, let req = api.socketRequest else { return }
            let ws = URLSession.shared.webSocketTask(with: req)
            socket = ws; ws.resume()
            do {
                while !Task.isCancelled {
                    let msg = try await ws.receive()
                    delay = 2
                    if case .string(let text) = msg, let o = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] { await handle(o) }
                }
            } catch { if Task.isCancelled { return } }
            ws.cancel(with: .goingAway, reason: nil)
            try? await Task.sleep(nanoseconds: delay * 1_000_000_000)
            delay = min(60, delay * 2)
        }
    }

    private func handle(_ o: [String: Any]) async {
        switch o["type"] as? String {
        case "manifest.changed": PlayerLog.shared.info("Schedule changed on the server"); try? await syncOnce()
        case "revoked": PlayerLog.shared.warn("This screen was removed from ChurchScreens."); settings.resetPairing(); start()
        case "command":
            guard let cmd = o["command"] as? String else { return }
            PlayerLog.shared.info("Command: \(cmd)")
            switch cmd {
            case "reload": etag = nil; producer.map { p in renderQueue.async { p.reset() } }; try? await syncOnce()
            case "identify": identify()
            case "reboot": try? await ackCommand(o); relaunch()
            default: break
            }
            try? await ackCommand(o)
        default: break
        }
    }
    private func ackCommand(_ o: [String: Any]) async throws { if let id = o["id"] as? String { try await api?.ack(command: id) } }

    public func identify(seconds: Double = 8) {
        guard let s = screen, let prod = producer else { return }
        let img = Slate.identify(name: s.name, ndiName: ndiEnabled ? ndiName : "", width: s.resolution.width, height: s.resolution.height)
        renderQueue.async { prod.overlay = img }
        renderQueue.asyncAfter(deadline: .now() + seconds) { prod.overlay = nil }
    }

    /// Restarts the app (the "reboot" command: pull everything fresh).
    public func relaunch() {
        let url = Bundle.main.bundleURL
        let cfg = NSWorkspace.OpenConfiguration(); cfg.createsNewApplicationInstance = true
        NSWorkspace.shared.openApplication(at: url, configuration: cfg) { _, _ in DispatchQueue.main.async { NSApp.terminate(nil) } }
    }

    // MARK: updates

    private func updateLoop() async {
        while !Task.isCancelled {
            if let api, let rel = try? await api.latestRelease() {
                updateAvailable = Updater.isNewer(rel.version, than: AppInfo.version) ? rel : nil
            }
            try? await Task.sleep(nanoseconds: 6 * 3600 * 1_000_000_000)
        }
    }
    public func installUpdate() async throws {
        guard let rel = updateAvailable, let api else { return }
        try await Updater.install(rel, session: api.downloadSession)
    }
}
