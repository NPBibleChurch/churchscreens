import SwiftUI
import AppKit
import PlayerCore

@MainActor let sharedEngine = PlayerEngine()

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        // --show-popover: host the popover in an ordinary window so it can be captured with screencapture -l.
        // --debug-state <case>: fill the engine with canned state (no server needed) so the real controls can be captured.
        let argv = CommandLine.arguments
        let debugState = argv.firstIndex(of: "--debug-state").flatMap { $0 + 1 < argv.count ? argv[$0 + 1] : nil }
        if let dbg = debugState { DebugCases.apply(dbg, to: sharedEngine) }
        if CommandLine.arguments.contains("--show-popover") {
            let w = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 340, height: 520), styleMask: [.titled, .closable], backing: .buffered, defer: false)
            NSApp.setActivationPolicy(.regular)
            w.contentView = NSHostingView(rootView: PopoverView(engine: sharedEngine).background(Color(nsColor: .windowBackgroundColor))); w.title = "Popover"; w.isReleasedWhenClosed = false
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
        // --display-png out.png: after a few seconds write what the full-screen window is showing, then quit.
        if let i = argv.firstIndex(of: "--display-png"), i + 1 < argv.count {
            let out = argv[i + 1]
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
                let (png, info) = sharedEngine.displayDebug()
                print("display window: \(info)")
                if let png { try? png.write(to: URL(fileURLWithPath: out)); print("wrote \(out)"); exit(0) } else { print("display has no frame"); exit(2) }
            }
        }
        if CommandLine.arguments.contains("--snapshot") || debugState != nil { return }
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
                let cases = DebugCases.all
                for name in cases {
                    for scheme in [ColorScheme.light, .dark] {
                        let e = PlayerEngine(settings: PlayerSettings(suite: "cs.render"))
                        DebugCases.apply(name, to: e)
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


/// Canned engine states for screenshots and layout checks.
@MainActor enum DebugCases {
    static let all = ["running", "running-both", "running-display", "ndi-missing", "pairing", "setup", "offline", "error"]
    static func apply(_ name: String, to e: PlayerEngine) {
        e.settings.serverURL = "https://screens.example.org"
        let scr = ScreenInfo(id: "s", name: "Lobby", orgName: "Grace Community Church", resolution: .init(width: 1920, height: 1080), frameRate: 30, audioEnabled: false, timezone: nil)
        let long = "Christmas Eve Candlelight Service: Join us at 5 PM and 7 PM"
        switch name {
        case "running": e.debugFill(state: .running, screen: scr, nowPlaying: "Welcome to Grace", playlist: "Weekday loop", receivers: 1)
        case "running-both": e.debugFill(state: .running, screen: scr, nowPlaying: long, playlist: "Pre-service loop with a long playlist name", receivers: 0, display: true)
        case "running-display": e.debugFill(state: .running, screen: scr, nowPlaying: "Welcome to Grace", playlist: "Weekday loop", display: true, ndiOn: false)
        case "ndi-missing": e.debugFill(state: .running, screen: scr, nowPlaying: "Welcome to Grace", playlist: "Weekday loop", ndi: false)
        case "pairing": e.debugFill(state: .pairing(code: "QPV-V3Z"), screen: nil, ndi: true)
        case "setup": e.debugFill(state: .needsServer, screen: nil)
        case "offline": e.debugFill(state: .running, screen: scr, online: false, nowPlaying: "Welcome to Grace", playlist: "Weekday loop")
        default: e.debugFill(state: .error("Couldn't reach https://screens.example.org"), screen: nil)
        }
    }
}
