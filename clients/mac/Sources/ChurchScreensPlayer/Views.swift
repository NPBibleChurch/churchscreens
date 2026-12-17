import SwiftUI
import PlayerCore
import ServiceManagement

struct StatusDot: View {
    var color: Color
    var body: some View { Circle().fill(color).frame(width: 8, height: 8) }
}

struct Row: View {
    var label: String; var value: String; var mono = false
    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.system(size: 12)).foregroundStyle(.secondary).frame(width: 78, alignment: .leading)
            Text(value).font(mono ? .system(size: 12, design: .monospaced) : .system(size: 12.5)).lineLimit(2).textSelection(.enabled)
            Spacer(minLength: 0)
        }
    }
}

struct PopoverView: View {
    @ObservedObject var engine: PlayerEngine
    @Environment(\.openWindow) private var openWindow
    @State private var serverField = ""
    @State private var launchAtLogin = SMAppService.mainApp.status == .enabled
    @State private var updating = false
    @State private var updateError: String?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            header
            Divider()
            switch engine.state {
            case .needsServer: setup
            case .pairing(let code): pairing(code)
            case .connecting: HStack { ProgressView().controlSize(.small); Text("Connecting…").font(.callout) }
            case .error(let m): errorView(m)
            case .running: running
            }
            if engine.state != .needsServer { Divider(); footer }
        }
        .padding(16)
        .frame(width: 340)
        .onAppear { serverField = engine.settings.serverURL }
    }

    var header: some View {
        HStack(spacing: 10) {
            Mark(size: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text("ChurchScreens Player").font(.system(size: 14, weight: .semibold))
                Text(engine.screen?.orgName ?? "Digital signage over NDI").font(.system(size: 11.5)).foregroundStyle(.secondary)
            }
            Spacer()
            if case .running = engine.state {
                HStack(spacing: 5) { StatusDot(color: engine.online ? Brand.live : Brand.offline); Text(engine.online ? "Online" : "Offline").font(.system(size: 11.5, weight: .medium)) }
                    .padding(.horizontal, 8).padding(.vertical, 3).background(Capsule().fill((engine.online ? Brand.live : Brand.offline).opacity(0.12)))
            }
        }
    }

    var setup: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Connect to your server").font(.system(size: 13, weight: .semibold))
            Text("Enter the address of your ChurchScreens server. You'll get a pairing code to approve in the admin.").font(.system(size: 12)).foregroundStyle(.secondary)
            TextField("screens.yourchurch.org", text: $serverField).textFieldStyle(.roundedBorder).onSubmit(connect)
            Button("Connect", action: connect).buttonStyle(.borderedProminent).tint(Brand.pine).disabled(serverField.trimmingCharacters(in: .whitespaces).isEmpty)
            Divider(); Button("Quit") { NSApp.terminate(nil) }.buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(.secondary)
        }
    }
    func connect() { engine.settings.serverURL = serverField; engine.start() }

    func pairing(_ code: String) -> some View {
        VStack(spacing: 10) {
            Text("Pair this screen").font(.system(size: 13, weight: .semibold))
            Text(code).font(.system(size: 40, weight: .semibold, design: .monospaced)).kerning(3).foregroundStyle(scheme == .dark ? Brand.candle : Brand.pine)
                .padding(.horizontal, 18).padding(.vertical, 10).background(RoundedRectangle(cornerRadius: 10).fill(Brand.candle.opacity(0.22)))
                .textSelection(.enabled)
            Text("In ChurchScreens, open **Screens → Pair a screen** and enter this code. It also shows on the NDI output.").font(.system(size: 12)).multilineTextAlignment(.center).foregroundStyle(.secondary)
            Text(engine.settings.serverURL).font(.system(size: 11, design: .monospaced)).foregroundStyle(.tertiary)
        }.frame(maxWidth: .infinity)
    }

    func errorView(_ m: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) { StatusDot(color: Brand.offline).padding(.top, 5); Text(m).font(.system(size: 12.5)) }
            Text(engine.settings.serverURL).font(.system(size: 11, design: .monospaced)).foregroundStyle(.secondary)
            HStack { Button("Retry") { engine.start() }; Button("Change server") { engine.settings.serverURL = ""; engine.start() } }
        }
    }

    var running: some View {
        VStack(alignment: .leading, spacing: 8) {
            Row(label: "Screen", value: engine.screen?.name ?? "—")
            Row(label: "Now playing", value: engine.nowPlayingTitle == "—" ? engine.segmentStatus : engine.nowPlayingTitle)
            Row(label: "Playlist", value: engine.playlistName)
            Divider().padding(.vertical, 2)
            Row(label: "NDI source", value: engine.ndiAvailable ? engine.ndiName : "Not available", mono: engine.ndiAvailable)
            if engine.ndiAvailable {
                Row(label: "Receivers", value: engine.ndiConnections == 0 ? "None connected" : "\(engine.ndiConnections) connected")
                Row(label: "Output", value: "\(engine.screen?.resolution.width ?? 0)×\(engine.screen?.resolution.height ?? 0) @ \(engine.screen?.frameRate ?? 0) fps · \(String(format: "%.0f", engine.fps)) fps actual\(engine.screen?.audioEnabled == true ? " · audio" : "")")
            } else {
                Text("Install the free NDI Tools from ndi.video, then relaunch. Playback still runs and keeps its cache.").font(.system(size: 11.5)).foregroundStyle(Brand.offline)
            }
            Divider().padding(.vertical, 2)
            Row(label: "Last sync", value: engine.lastSync.map { $0.formatted(date: .omitted, time: .standard) } ?? "—")
            Row(label: "Cache", value: ByteCountFormatter.string(fromByteCount: Int64(engine.cacheBytes), countStyle: .file) + (engine.downloading > 0 ? " · downloading \(engine.downloading)" : ""))
            if let u = engine.updateAvailable {
                HStack {
                    Image(systemName: "arrow.down.circle.fill").foregroundStyle(Brand.candle)
                    Text("Version \(u.version) is available").font(.system(size: 12))
                    Spacer()
                    Button(updating ? "Installing…" : "Update") { updating = true; Task { do { try await engine.installUpdate() } catch { updateError = error.localizedDescription }; updating = false } }.controlSize(.small).disabled(updating)
                }.padding(8).background(RoundedRectangle(cornerRadius: 8).fill(Brand.candle.opacity(0.16)))
                if let e = updateError { Text(e).font(.system(size: 11)).foregroundStyle(Brand.offline) }
            }
        }
    }

    var footer: some View {
        VStack(alignment: .leading, spacing: 8) {
            if case .running = engine.state {
                HStack(spacing: 8) {
                    Button { engine.previewEnabled = true; openWindow(id: "preview"); NSApp.activate(ignoringOtherApps: true) } label: { Label("Preview", systemImage: "rectangle.on.rectangle") }
                    Button { engine.identify() } label: { Label("Identify", systemImage: "eye") }
                    Button { engine.requestSync(force: true) } label: { Label("Sync", systemImage: "arrow.triangle.2.circlepath") }
                }.controlSize(.small)
            }
            Toggle("Launch at login", isOn: Binding(get: { launchAtLogin }, set: { on in
                do { if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }; launchAtLogin = on } catch { launchAtLogin = SMAppService.mainApp.status == .enabled }
            })).toggleStyle(.checkbox).font(.system(size: 12))
            HStack {
                Button("Log…") { openWindow(id: "log"); NSApp.activate(ignoringOtherApps: true) }
                Button("Unpair") { engine.unpair() }
                Spacer()
                Text("v\(AppInfo.version)").font(.system(size: 11)).foregroundStyle(.tertiary)
                Button("Quit") { NSApp.terminate(nil) }
            }.buttonStyle(.link).font(.system(size: 12))
        }
    }
}

struct PreviewWindow: View {
    @ObservedObject var engine: PlayerEngine
    var body: some View {
        ZStack {
            Color.black
            if let img = engine.previewImage { Image(decorative: img, scale: 1).resizable().aspectRatio(contentMode: .fit) }
            else { ProgressView() }
        }
        .frame(minWidth: 480, minHeight: 270)
        .onAppear { engine.previewEnabled = true }
        .onDisappear { engine.previewEnabled = false }
    }
}

struct LogWindow: View {
    @State private var lines: [PlayerLog.Line] = PlayerLog.shared.recent(300)
    let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 2) {
                ForEach(lines.reversed()) { l in
                    HStack(alignment: .top, spacing: 8) {
                        Text(l.at.formatted(date: .omitted, time: .standard)).foregroundStyle(.secondary)
                        Text(l.message).foregroundStyle(l.level == "error" ? Brand.offline : l.level == "warn" ? Brand.candle : Color.primary)
                        Spacer(minLength: 0)
                    }.font(.system(size: 11.5, design: .monospaced))
                }
            }.padding(12)
        }
        .frame(minWidth: 560, minHeight: 300)
        .onReceive(timer) { _ in lines = PlayerLog.shared.recent(300) }
    }
}
