import SwiftUI
import AppKit
import PlayerCore

@MainActor let sharedEngine = PlayerEngine()

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        // --show-popover: host the popover in an ordinary window so it can be captured with screencapture -l.
        if CommandLine.arguments.contains("--show-popover") {
            let w = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 340, height: 520), styleMask: [.titled, .closable], backing: .buffered, defer: false)
            w.contentView = NSHostingView(rootView: PopoverView(engine: sharedEngine)); w.title = "Popover"; w.isReleasedWhenClosed = false
            w.setContentSize(w.contentView!.fittingSize); w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
            // --popover-png out.png [--dark]: draw the live view hierarchy (real controls) to a PNG after a short wait, then quit.
            let a = CommandLine.arguments
            if let i = a.firstIndex(of: "--popover-png"), i + 1 < a.count {
                if a.contains("--dark") { w.appearance = NSAppearance(named: .darkAqua) } else { w.appearance = NSAppearance(named: .aqua) }
                let out = a[i + 1]
                DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
                    w.setContentSize(w.contentView!.fittingSize)
                    guard let v = w.contentView, let rep = v.bitmapImageRepForCachingDisplay(in: v.bounds) else { exit(3) }
                    v.cacheDisplay(in: v.bounds, to: rep)
                    try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: out)); print("wrote \(out)"); exit(0)
                }
            }
        }
        if CommandLine.arguments.contains("--snapshot") { return }
        let env = ProcessInfo.processInfo.environment
        Task { @MainActor in
            if let s = env["CS_SERVER"] { sharedEngine.settings.serverURL = s }
            if let t = env["CS_TOKEN"] { sharedEngine.settings.deviceToken = t }
            sharedEngine.start()
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}

@main
struct ChurchScreensPlayerApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @ObservedObject private var engine = sharedEngine

    init() {
        // Headless helpers for testing and for screenshots of the output.
        //   --snapshot out.png [--delay 4]   render the current frame to a PNG, then quit
        let args = CommandLine.arguments
        //   --render-ui outdir               render the popover in each state to PNGs, then quit
        if let i = args.firstIndex(of: "--render-ui"), i + 1 < args.count {
            let dir = URL(fileURLWithPath: args[i + 1], isDirectory: true)
            Task { @MainActor in
                try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let scr = ScreenInfo(id: "s", name: "Lobby", orgName: "New Palestine Bible Church", resolution: .init(width: 1920, height: 1080), frameRate: 30, audioEnabled: false, timezone: nil)
                let cases: [(String, PlayerState, ScreenInfo?, Bool, Int)] = [
                    ("popover-running", .running, scr, true, 1), ("popover-pairing", .pairing(code: "QPV-V3Z"), nil, true, 0),
                    ("popover-setup", .needsServer, nil, true, 0), ("popover-offline", .running, scr, false, 0), ("popover-error", .error("Couldn't reach https://screens.example.org"), nil, true, 0)]
                for (name, st, sc, on, rx) in cases {
                    for scheme in [ColorScheme.light, .dark] {
                        let e = PlayerEngine(settings: PlayerSettings(suite: "cs.render"))
                        e.settings.serverURL = "https://screens.newpalestine.church"
                        e.debugFill(state: st, screen: sc, online: on, nowPlaying: "Welcome to NPBC", playlist: "Weekday loop", receivers: rx)
                        let view = PopoverView(engine: e).background(Color(nsColor: .windowBackgroundColor)).environment(\.colorScheme, scheme)
                        let r = ImageRenderer(content: view); r.scale = 2
                        if let cg = r.cgImage, let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]) { try? png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png")) }
                    }
                }
                print("rendered UI to \(dir.path)"); exit(0)
            }
            return
        }
        if let i = args.firstIndex(of: "--snapshot"), i + 1 < args.count {
            let out = args[i + 1]
            let delay = args.firstIndex(of: "--delay").flatMap { $0 + 1 < args.count ? Double(args[$0 + 1]) : nil } ?? 4
            let env = ProcessInfo.processInfo.environment
            Task { @MainActor in
                let e = PlayerEngine()
                if let s = env["CS_SERVER"] { e.settings.serverURL = s }
                if let t = env["CS_TOKEN"] { e.settings.deviceToken = t }
                e.start()
                try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
                if let d = await e.snapshotPNG() { try? d.write(to: URL(fileURLWithPath: out)); print("wrote \(out)") } else { print("no frame"); exit(2) }
                print("state: \(e.state) now: \(e.nowPlayingTitle) ndi: \(e.ndiAvailable) \(e.ndiName)")
                exit(0)
            }
        }
    }

    var body: some Scene {
        MenuBarExtra {
            PopoverView(engine: engine)
        } label: {
            Image(systemName: statusSymbol)
        }
        .menuBarExtraStyle(.window)

        Window("Preview", id: "preview") { PreviewWindow(engine: engine) }.defaultSize(width: 800, height: 450)
        Window("Log", id: "log") { LogWindow() }.defaultSize(width: 680, height: 380)
    }

    var statusSymbol: String {
        switch engine.state {
        case .running: return engine.online ? "tv.fill" : "tv.slash"
        case .pairing: return "link"
        default: return "tv"
        }
    }
}
