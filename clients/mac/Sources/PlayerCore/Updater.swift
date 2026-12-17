import Foundation
import CryptoKit
import AppKit

/// Self-update: the server lists a release (version, url, sha256, ed25519 signature over the sha256 hex).
/// The public key is embedded in the app (Info.plist `CSUpdatePublicKey`, base64 raw 32 bytes). Without a key,
/// updates are offered but never installed automatically.
public enum Updater {
    public static func isNewer(_ a: String, than b: String) -> Bool {
        let pa = a.split(separator: ".").map { Int($0) ?? 0 }, pb = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(pa.count, pb.count) {
            let x = i < pa.count ? pa[i] : 0, y = i < pb.count ? pb[i] : 0
            if x != y { return x > y }
        }
        return false
    }

    public static func verify(sha256Hex: String, signatureBase64: String, publicKeyBase64: String) -> Bool {
        guard let keyData = Data(base64Encoded: publicKeyBase64), let sig = Data(base64Encoded: signatureBase64),
              let key = try? Curve25519.Signing.PublicKey(rawRepresentation: keyData) else { return false }
        return key.isValidSignature(sig, for: Data(sha256Hex.utf8))
    }

    public enum UpdateError: LocalizedError {
        case noKey, badSignature, badHash, badArchive
        public var errorDescription: String? {
            switch self {
            case .noKey: return "This build has no update key, so it can't verify updates. Install the new version from the DMG."
            case .badSignature: return "The update's signature didn't verify. It was not installed."
            case .badHash: return "The update downloaded incorrectly. It was not installed."
            case .badArchive: return "The update archive was not what was expected."
            }
        }
    }

    /// Downloads a zip containing the new .app, verifies it, swaps it in and relaunches.
    public static func install(_ rel: UpdateInfo, session: URLSession) async throws {
        guard let key = Bundle.main.object(forInfoDictionaryKey: "CSUpdatePublicKey") as? String, !key.isEmpty else { throw UpdateError.noKey }
        guard verify(sha256Hex: rel.sha256, signatureBase64: rel.signature, publicKeyBase64: key) else { throw UpdateError.badSignature }
        guard let url = URL(string: rel.url) else { throw UpdateError.badArchive }
        let (tmp, _) = try await session.download(from: url)
        guard try AssetCache.sha256(of: tmp) == rel.sha256 else { throw UpdateError.badHash }
        let work = FileManager.default.temporaryDirectory.appendingPathComponent("cs-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        let zip = work.appendingPathComponent("u.zip"); try FileManager.default.moveItem(at: tmp, to: zip)
        let unzip = Process(); unzip.executableURL = URL(fileURLWithPath: "/usr/bin/ditto"); unzip.arguments = ["-x", "-k", zip.path, work.path]
        try unzip.run(); unzip.waitUntilExit()
        guard let app = try FileManager.default.contentsOfDirectory(at: work, includingPropertiesForKeys: nil).first(where: { $0.pathExtension == "app" }) else { throw UpdateError.badArchive }
        let dest = Bundle.main.bundleURL
        // Swap after this process exits.
        let script = "sleep 1; rm -rf \"\(dest.path)\"; mv \"\(app.path)\" \"\(dest.path)\"; open \"\(dest.path)\""
        let sh = Process(); sh.executableURL = URL(fileURLWithPath: "/bin/sh"); sh.arguments = ["-c", script]
        try sh.run()
        await MainActor.run { NSApp.terminate(nil) }
    }
}
