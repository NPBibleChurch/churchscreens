import Foundation
import CryptoKit

/// Content-addressed media cache in ~/Library/Application Support/ChurchScreens/cache.
/// A file is only ever visible under its final name once its SHA-256 matches the manifest.
public final class AssetCache {
    public let directory: URL
    private let fm = FileManager.default
    private let lock = NSLock()
    private var inflight: [String: Task<URL, Error>] = [:]

    public init(directory: URL = PlayerPaths.cache) {
        self.directory = directory
        try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
        // Leftovers from an interrupted download.
        for u in (try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? [] where u.pathExtension == "part" { try? fm.removeItem(at: u) }
    }

    public static func fileExtension(for mime: String) -> String {
        switch mime.lowercased() {
        case "image/png": return "png"
        case "image/jpeg", "image/jpg": return "jpg"
        case "image/webp": return "webp"
        case "image/gif": return "gif"
        case "video/mp4": return "mp4"
        case "video/quicktime": return "mov"
        case "application/vnd.apple.mpegurl": return "m3u8"
        default: return "bin"
        }
    }
    private func path(_ sha: String, _ mime: String) -> URL { directory.appendingPathComponent("\(sha).\(Self.fileExtension(for: mime))") }

    public func url(for asset: ManifestAsset) -> URL? { let u = path(asset.sha256, asset.mime); return fm.fileExists(atPath: u.path) ? u : nil }
    /// Finds a cached file by hash alone (used by the timeline engine, which only knows the hash).
    public func url(forHash sha: String) -> URL? {
        guard let items = try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else { return nil }
        return items.first { $0.deletingPathExtension().lastPathComponent == sha && $0.pathExtension != "part" }
    }

    public static func sha256(of file: URL) throws -> String {
        let h = try FileHandle(forReadingFrom: file); defer { try? h.close() }
        var hasher = SHA256()
        while true {
            let chunk = h.readData(ofLength: 1 << 20)
            if chunk.isEmpty { break }
            hasher.update(data: chunk)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    /// Downloads (or returns the cached copy of) an asset. Concurrent callers for one hash share a single download.
    @discardableResult
    public func ensure(_ asset: ManifestAsset, api: DeviceAPI) async throws -> URL {
        if let u = url(for: asset) { return u }
        let task: Task<URL, Error> = {
            lock.lock(); defer { lock.unlock() }
            if let t = inflight[asset.sha256] { return t }
            let t = Task { [self] in
                defer { lock.lock(); inflight[asset.sha256] = nil; lock.unlock() }
                let final = path(asset.sha256, asset.mime)
                let part = final.appendingPathExtension("part")
                PlayerLog.shared.info("Downloading \(asset.sha256.prefix(8)) (\(asset.bytes / 1024) KB)")
                let (tmp, resp) = try await api.downloadSession.download(for: api.assetRequest(asset))
                if let http = resp as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                    try? fm.removeItem(at: tmp)
                    throw APIError.http(http.statusCode, "Download failed for \(asset.sha256.prefix(8))")
                }
                try? fm.removeItem(at: part)
                try fm.moveItem(at: tmp, to: part)
                let got = try Self.sha256(of: part)
                guard got == asset.sha256 else {
                    try? fm.removeItem(at: part)
                    throw APIError.http(0, "Checksum mismatch for \(asset.sha256.prefix(8)); discarded.")
                }
                try? fm.removeItem(at: final)
                try fm.moveItem(at: part, to: final)
                return final
            }
            inflight[asset.sha256] = t
            return t
        }()
        return try await task.value
    }

    /// Removes files the current manifest no longer references.
    public func prune(keep: Set<String>) {
        guard let items = try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else { return }
        for u in items where !keep.contains(u.deletingPathExtension().lastPathComponent) { try? fm.removeItem(at: u); PlayerLog.shared.info("Pruned \(u.lastPathComponent.prefix(12))") }
    }
    public var usedBytes: Int {
        ((try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.fileSizeKey])) ?? []).reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
    }
    public var freeBytes: Int {
        let v = try? directory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        return Int(v?.volumeAvailableCapacityForImportantUsage ?? 0)
    }
}
