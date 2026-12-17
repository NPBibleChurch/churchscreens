import SwiftUI
import PlayerCore
import ServiceManagement

struct StatusDot: View {
    var color: Color
    var body: some View { Circle().fill(color).frame(width: 8, height: 8) }
}

/// A label/value pair. Values wrap instead of being cut off; `mono` ones (names, codes) shorten in the middle instead.
struct Row: View {
    var label: String; var value: String; var mono = false
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(label).font(.system(size: 12)).foregroundStyle(.secondary).frame(width: 84, alignment: .leading)
            Text(value).font(mono ? .system(size: 12, design: .monospaced) : .system(size: 12.5))
                .lineLimit(mono ? 1 : nil).truncationMode(.middle).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            Spacer(minLength: 0)
        }
    }
}

struct SectionLabel: View {
    var text: String
    init(_ t: String) { text = t }
    var body: some View { Text(text.uppercased()).font(.system(size: 10.5, weight: .semibold)).kerning(0.6).foregroundStyle(.tertiary) }
}

/// One way the player can send its picture out, with an on/off switch.
struct OutputRow<Detail: View>: View {
    var icon: String; var title: String
    @Binding var isOn: Bool
    @ViewBuilder var detail: Detail
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).font(.system(size: 13, weight: .medium)).foregroundStyle(isOn ? (scheme == .dark ? Brand.candle : Brand.pine) : .secondary)
                .frame(width: 28, height: 28).background(RoundedRectangle(cornerRadius: 7).fill(isOn ? Brand.pine.opacity(scheme == .dark ? 0.35 : 0.1) : Color.primary.opacity(0.06)))
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 13, weight: .semibold))
                detail.font(.system(size: 11.5)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Toggle("", isOn: $isOn).toggleStyle(.switch).labelsHidden().controlSize(.small).tint(Brand.pine).padding(.top, 3)
        }
        .padding(10).frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.primary.opacity(0.045)))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.primary.opacity(0.07)))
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
            case .connecting: HStack(spacing: 8) { ProgressView().controlSize(.small); Text("Connecting…").font(.callout) }
            case .error(let m): errorView(m)
            case .running: running
            }
            if engine.state != .needsServer { Divider(); footer }
        }
        .padding(16)
        .frame(width: 360)
        .onAppear { serverField = engine.settings.serverURL }
    }

    var header: some View {
        HStack(spacing: 10) {
            Mark(size: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text("ChurchScreens Player").font(.system(size: 14, weight: .semibold)).lineLimit(1)
                Text(engine.screen?.orgName ?? "Digital signage").font(.system(size: 11.5)).foregroundStyle(.secondary).lineLimit(1).truncationMode(.tail)
            }
            Spacer(minLength: 8)
            if case .running = engine.state {
                HStack(spacing: 5) { StatusDot(color: engine.online ? Brand.live : Brand.offline); Text(engine.online ? "Online" : "Offline").font(.system(size: 11.5, weight: .medium)) }
                    .padding(.horizontal, 8).padding(.vertical, 3).background(Capsule().fill((engine.online ? Brand.live : Brand.offline).opacity(0.12))).fixedSize()
            }
        }
    }

    var setup: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Connect to your server").font(.system(size: 13, weight: .semibold))
            Text("Enter the address of your ChurchScreens server. You'll get a pairing code to approve in the admin.").font(.system(size: 12)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            TextField("screens.yourchurch.org", text: $serverField).textFieldStyle(.roundedBorder).onSubmit(connect)
            Button("Connect", action: connect).buttonStyle(.borderedProminent).tint(Brand.pine).disabled(serverField.trimmingCharacters(in: .whitespaces).isEmpty)
            Divider(); Button("Quit") { NSApp.terminate(nil) }.buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(.secondary)
        }
    }
    func connect() { engine.settings.serverURL = serverField; engine.start() }

    func pairing(_ code: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(spacing: 10) {
                Text("Pair this screen").font(.system(size: 13, weight: .semibold))
                Text(code).font(.system(size: 38, weight: .semibold, design: .monospaced)).kerning(3).foregroundStyle(scheme == .dark ? Brand.candle : Brand.pine)
                    .padding(.horizontal, 18).padding(.vertical, 10).background(RoundedRectangle(cornerRadius: 10).fill(Brand.candle.opacity(0.22)))
                    .lineLimit(1).minimumScaleFactor(0.7).textSelection(.enabled)
                Text("In ChurchScreens, open **Screens → Pair a screen** and enter this code. It also shows on the output.").font(.system(size: 12)).multilineTextAlignment(.center).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                Text(engine.settings.serverURL).font(.system(size: 11, design: .monospaced)).foregroundStyle(.tertiary).lineLimit(1).truncationMode(.middle)
            }.frame(maxWidth: .infinity)
            outputs
        }
    }

    func errorView(_ m: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) { StatusDot(color: Brand.offline).padding(.top, 5); Text(m).font(.system(size: 12.5)).fixedSize(horizontal: false, vertical: true) }
            Text(engine.settings.serverURL).font(.system(size: 11, design: .monospaced)).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
            HStack { Button("Retry") { engine.start() }; Button("Change server") { engine.settings.serverURL = ""; engine.start() } }.controlSize(.small)
        }
    }

    // MARK: outputs

    var outputs: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionLabel("Outputs")
            OutputRow(icon: "dot.radiowaves.left.and.right", title: "NDI", isOn: Binding(get: { engine.ndiEnabled }, set: { engine.setNDIEnabled($0) })) {
                if !engine.ndiEnabled { Text("Off") }
                else if !engine.ndiAvailable { Text("NDI Tools aren't installed. Get them free from ndi.video, then relaunch.").foregroundStyle(Brand.offline) }
                else {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(engine.ndiName).font(.system(size: 11, design: .monospaced)).lineLimit(1).truncationMode(.middle)
                        Text(engine.ndiConnections == 0 ? "No receivers connected" : "\(engine.ndiConnections) receiver\(engine.ndiConnections == 1 ? "" : "s") connected")
                    }
                }
            }
            OutputRow(icon: "display", title: "Full-screen display", isOn: Binding(get: { engine.displayEnabled }, set: { engine.setDisplayEnabled($0) })) {
                if !engine.displayEnabled { Text("Off") }
                else if engine.displayActive { Text("Full screen on \(engine.displayName)") }
                else { Text("The chosen display isn't connected.").foregroundStyle(Brand.offline) }
                if engine.displayEnabled {
                    Picker("Display", selection: Binding(get: { engine.displayID }, set: { engine.setDisplayID($0) })) {
                        Text("Automatic").tag(UInt32(0))
                        ForEach(engine.displays) { d in Text("\(d.name) · \(d.detail)").tag(d.id) }
                    }.labelsHidden().pickerStyle(.menu).controlSize(.small).padding(.top, 2)
                }
            }
        }
    }

    var running: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                SectionLabel("Now playing")
                Text(engine.nowPlayingTitle == "—" ? engine.segmentStatus : engine.nowPlayingTitle).font(.system(size: 15, weight: .semibold)).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                Text([engine.screen?.name, engine.playlistName == "—" ? nil : engine.playlistName].compactMap { $0 }.joined(separator: " · ")).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
            outputs
            VStack(alignment: .leading, spacing: 6) {
                Row(label: "Resolution", value: "\(engine.screen?.resolution.width ?? 0)×\(engine.screen?.resolution.height ?? 0) at \(engine.screen?.frameRate ?? 0) fps (\(String(format: "%.0f", engine.fps)) actual)")
                if engine.screen?.audioEnabled == true && engine.ndiEnabled { Row(label: "Audio", value: "Sent over NDI") }
                Row(label: "Last sync", value: engine.lastSync.map { $0.formatted(date: .omitted, time: .shortened) } ?? "—")
                Row(label: "Cache", value: ByteCountFormatter.string(fromByteCount: Int64(engine.cacheBytes), countStyle: .file) + (engine.downloading > 0 ? " · downloading \(engine.downloading)" : ""))
            }
            if let u = engine.updateAvailable {
                HStack(spacing: 8) {
                    Image(systemName: "arrow.down.circle.fill").foregroundStyle(Brand.candle)
                    Text("Version \(u.version) is available").font(.system(size: 12))
                    Spacer(minLength: 4)
                    Button(updating ? "Installing…" : "Update") { updating = true; Task { do { try await engine.installUpdate() } catch { updateError = error.localizedDescription }; updating = false } }.controlSize(.small).disabled(updating)
                }.padding(8).background(RoundedRectangle(cornerRadius: 8).fill(Brand.candle.opacity(0.16)))
                if let e = updateError { Text(e).font(.system(size: 11)).foregroundStyle(Brand.offline).fixedSize(horizontal: false, vertical: true) }
            }
        }
    }

    var footer: some View {
        VStack(alignment: .leading, spacing: 10) {
            if case .running = engine.state {
                HStack(spacing: 6) {
                    Button { engine.previewEnabled = true; openWindow(id: "preview"); NSApp.activate(ignoringOtherApps: true) } label: { Label("Preview", systemImage: "rectangle.on.rectangle").frame(maxWidth: .infinity) }
                    Button { engine.identify() } label: { Label("Identify", systemImage: "eye").frame(maxWidth: .infinity) }
                    Button { engine.requestSync(force: true) } label: { Label("Sync", systemImage: "arrow.triangle.2.circlepath").frame(maxWidth: .infinity) }
                }.buttonStyle(.bordered).controlSize(.small)
            }
            Toggle("Launch at login", isOn: Binding(get: { launchAtLogin }, set: { on in
                do { if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }; launchAtLogin = on } catch { launchAtLogin = SMAppService.mainApp.status == .enabled }
            })).toggleStyle(.checkbox).font(.system(size: 12))
            HStack(spacing: 14) {
                Button("Log…") { openWindow(id: "log"); NSApp.activate(ignoringOtherApps: true) }
                Button("Unpair") { engine.unpair() }
                Spacer(minLength: 8)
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
