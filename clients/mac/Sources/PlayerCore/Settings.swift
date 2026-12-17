import Foundation

/// Persistent player configuration. Tokens live in UserDefaults of the app's own domain; the data is a
/// device token that can only fetch this screen's content and can be revoked from the admin UI.
public final class PlayerSettings {
    public static let shared = PlayerSettings(suite: ProcessInfo.processInfo.environment["CS_SUITE"])
    private let d: UserDefaults
    public init(suite: String? = nil) { d = suite.flatMap { UserDefaults(suiteName: $0) } ?? .standard }

    public var serverURL: String { get { d.string(forKey: "serverURL") ?? "" } set { d.set(newValue, forKey: "serverURL") } }
    public var deviceToken: String? { get { d.string(forKey: "deviceToken") } set { d.set(newValue, forKey: "deviceToken") } }
    public var screenId: String? { get { d.string(forKey: "screenId") } set { d.set(newValue, forKey: "screenId") } }
    /// Outputs. NDI is on by default (the original behaviour); a full-screen display is opt-in.
    public var ndiEnabled: Bool { get { d.object(forKey: "ndiEnabled") as? Bool ?? true } set { d.set(newValue, forKey: "ndiEnabled") } }
    public var displayEnabled: Bool { get { d.bool(forKey: "displayEnabled") } set { d.set(newValue, forKey: "displayEnabled") } }
    /// CGDirectDisplayID of the chosen display; 0 = automatic.
    public var displayID: UInt32 { get { UInt32(d.integer(forKey: "displayID")) } set { d.set(Int(newValue), forKey: "displayID") } }
    public var showPreview: Bool { get { d.bool(forKey: "showPreview") } set { d.set(newValue, forKey: "showPreview") } }
    /// Stable across launches so that a half-finished pairing survives a restart.
    public var pairingNonce: String {
        if let n = d.string(forKey: "pairingNonce") { return n }
        let n = (0..<32).map { _ in String(format: "%x", Int.random(in: 0..<16)) }.joined()
        d.set(n, forKey: "pairingNonce"); return n
    }
    public func resetPairing() { d.removeObject(forKey: "deviceToken"); d.removeObject(forKey: "screenId"); d.removeObject(forKey: "pairingNonce") }

    public var serverBase: URL? {
        var s = serverURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        if !s.contains("://") { s = "https://" + s }
        while s.hasSuffix("/") { s.removeLast() }
        return URL(string: s)
    }
}

public enum PlayerPaths {
    public static var support: URL {
        // CS_DATA_DIR lets tests and screenshots run without touching the real cache.
        let base = ProcessInfo.processInfo.environment["CS_DATA_DIR"].map { URL(fileURLWithPath: $0, isDirectory: true) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("ChurchScreens", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base
    }
    public static var cache: URL { let u = support.appendingPathComponent("cache", isDirectory: true); try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true); return u }
    public static var manifestFile: URL { support.appendingPathComponent("manifest.json") }
}

public enum AppInfo {
    public static let version: String = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"
    public static var model: String {
        var size = 0; sysctlbyname("hw.model", nil, &size, nil, 0)
        var m = [CChar](repeating: 0, count: max(size, 1)); sysctlbyname("hw.model", &m, &size, nil, 0)
        return String(cString: m)
    }
}
