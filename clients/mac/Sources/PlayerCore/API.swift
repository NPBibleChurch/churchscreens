import Foundation

public enum APIError: Error, LocalizedError {
    case notConfigured
    case unauthorized(String)       // revoked / deleted: pair again
    case http(Int, String)
    case transport(Error)
    public var errorDescription: String? {
        switch self {
        case .notConfigured: return "No server address set."
        case .unauthorized(let m): return m
        case .http(let s, let m): return "Server said \(s): \(m)"
        case .transport(let e): return e.localizedDescription
        }
    }
}

public struct PairStart: Decodable { public let code: String; public let expiresAt: Date }
public enum PairPoll { case waiting, paired(token: String, screenId: String), expired }
public enum ManifestResult { case notModified, changed(Manifest) }
public struct UpdateInfo: Decodable, Equatable {
    public let version: String
    public let url: String
    public let sha256: String
    public let signature: String
    public let notes: String?
}
public struct Heartbeat: Encodable {
    public var agentVersion: String
    public var capabilities: [String]
    public var nowPlaying: NowPlaying?
    public var cache: CacheStats?
    public var health: [String: HealthValue]
    public var etag: String?
    public struct NowPlaying: Encodable { public var slideId: String?; public var title: String?; public var playlist: String? }
    public struct CacheStats: Encodable { public var usedBytes: Int; public var freeBytes: Int }
}
public enum HealthValue: Encodable {
    case bool(Bool), int(Int), string(String), double(Double)
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self { case .bool(let v): try c.encode(v); case .int(let v): try c.encode(v); case .string(let v): try c.encode(v); case .double(let v): try c.encode(v) }
    }
}

public final class DeviceAPI {
    public let base: URL
    public var token: String?
    private let session: URLSession
    public static let capabilities = ["hls", "max4k", "video-h264", "ndi", "display"]

    public init(base: URL, token: String? = nil, session: URLSession? = nil) {
        self.base = base; self.token = token
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 20; cfg.waitsForConnectivity = false
        cfg.httpAdditionalHeaders = ["User-Agent": "ChurchScreensPlayer/\(AppInfo.version)"]
        self.session = session ?? URLSession(configuration: cfg)
    }

    private func url(_ path: String) -> URL { URL(string: base.absoluteString + "/device/v1" + path)! }

    func send(_ req: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, resp) = try await session.data(for: req)
            guard let http = resp as? HTTPURLResponse else { throw APIError.http(0, "No response") }
            return (data, http)
        } catch let e as APIError { throw e } catch { throw APIError.transport(error) }
    }
    private func message(_ data: Data) -> String {
        if let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let e = o["error"] as? [String: Any], let m = e["message"] as? String { return m }
        return String(data: data, encoding: .utf8)?.prefix(200).description ?? ""
    }
    private func authed(_ path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
        var r = URLRequest(url: url(path)); r.httpMethod = method
        if let t = token { r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        if let b = body { r.httpBody = b; r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        return r
    }
    private func check(_ data: Data, _ http: HTTPURLResponse) throws {
        if http.statusCode == 401 { throw APIError.unauthorized(message(data)) }
        if !(200..<300).contains(http.statusCode) && http.statusCode != 304 { throw APIError.http(http.statusCode, message(data)) }
    }

    // MARK: pairing
    public func pairStart(nonce: String, model: String) async throws -> PairStart {
        let body = try JSONSerialization.data(withJSONObject: ["platform": "macos", "model": model, "nonce": nonce, "agentVersion": AppInfo.version, "capabilities": Self.capabilities])
        var r = URLRequest(url: url("/pair/start")); r.httpMethod = "POST"; r.httpBody = body; r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (d, h) = try await send(r); try check(d, h)
        return try JSON.decoder.decode(PairStart.self, from: d)
    }
    public func pairPoll(nonce: String) async throws -> PairPoll {
        var comps = URLComponents(url: url("/pair/poll"), resolvingAgainstBaseURL: false)!; comps.queryItems = [.init(name: "nonce", value: nonce)]
        let (d, h) = try await send(URLRequest(url: comps.url!))
        if h.statusCode == 410 { return .expired }
        try check(d, h)
        if h.statusCode == 202 { return .waiting }
        let o = try JSONSerialization.jsonObject(with: d) as? [String: Any] ?? [:]
        guard let t = o["token"] as? String, let s = o["screenId"] as? String else { return .waiting }
        return .paired(token: t, screenId: s)
    }

    // MARK: sync
    public func manifest(etag: String?) async throws -> ManifestResult {
        var r = authed("/manifest")
        r.setValue(Self.capabilities.joined(separator: ","), forHTTPHeaderField: "X-Client-Capabilities")
        if let e = etag { r.setValue("\"\(e)\"", forHTTPHeaderField: "If-None-Match") }
        let (d, h) = try await send(r)
        if h.statusCode == 304 { return .notModified }
        try check(d, h)
        return .changed(try JSON.decoder.decode(Manifest.self, from: d))
    }
    public func heartbeat(_ hb: Heartbeat) async throws {
        let (d, h) = try await send(authed("/heartbeat", method: "POST", body: try JSON.encoder.encode(hb))); try check(d, h)
    }
    public func ack(command id: String) async throws { let (d, h) = try await send(authed("/commands/\(id)/ack", method: "POST", body: Data("{}".utf8))); try check(d, h) }
    public func uploadLogs(_ lines: [PlayerLog.Line]) async throws {
        guard !lines.isEmpty else { return }
        let entries = lines.map { ["at": ISO.string($0.at), "level": $0.level, "message": String($0.message.prefix(1900))] }
        let body = try JSONSerialization.data(withJSONObject: ["entries": entries])
        let (d, h) = try await send(authed("/logs", method: "POST", body: body)); try check(d, h)
    }
    public func latestRelease() async throws -> UpdateInfo? {
        var comps = URLComponents(url: url("/agent/latest"), resolvingAgainstBaseURL: false)!; comps.queryItems = [.init(name: "platform", value: "macos")]
        let (d, h) = try await send(URLRequest(url: comps.url!))
        if h.statusCode == 404 { return nil }
        try check(d, h)
        return try JSON.decoder.decode(UpdateInfo.self, from: d)
    }

    /// Request for a media file. The manifest URL is pre-signed, but the bearer token also works and never expires.
    public func assetRequest(_ asset: ManifestAsset) -> URLRequest {
        var r = URLRequest(url: URL(string: asset.url) ?? url("/assets/\(asset.sha256)"))
        if let t = token { r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        r.timeoutInterval = 120
        return r
    }
    public var downloadSession: URLSession { session }

    /// Socket URL for push updates (manifest.changed, commands).
    public var socketRequest: URLRequest? {
        guard let t = token else { return nil }
        var s = base.absoluteString.replacingOccurrences(of: "https://", with: "wss://").replacingOccurrences(of: "http://", with: "ws://")
        s += "/device/v1/socket"
        var r = URLRequest(url: URL(string: s)!); r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization")
        return r
    }
}
