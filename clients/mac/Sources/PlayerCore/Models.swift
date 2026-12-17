import Foundation

// MARK: - Device protocol models (see spec §6). Decoding is lenient: unknown fields are ignored.

public struct Resolution: Codable, Equatable {
    public var width: Int
    public var height: Int
    public init(width: Int, height: Int) { self.width = width; self.height = height }
}

public struct ScreenInfo: Codable, Equatable {
    public var id: String
    public var name: String
    public var orgName: String?
    public var resolution: Resolution
    public var frameRate: Int
    public var audioEnabled: Bool
    public var timezone: String?
    public init(id: String, name: String, orgName: String?, resolution: Resolution, frameRate: Int, audioEnabled: Bool, timezone: String?) {
        self.id = id; self.name = name; self.orgName = orgName; self.resolution = resolution; self.frameRate = frameRate; self.audioEnabled = audioEnabled; self.timezone = timezone
    }
}

public struct StreamTakeover: Codable, Equatable {
    public var assetId: String?
    public var url: String
}

public struct TimelineEntry: Codable, Equatable {
    public var slideId: String
    public var title: String
    public var kind: String          // image | video | url | stream
    public var rendition: String?    // "sha256:<hex>"
    public var durationSec: Double
    public var fit: String           // cover | contain
    public var streamUrl: String?

    public var sha256: String? { rendition.map { $0.hasPrefix("sha256:") ? String($0.dropFirst(7)) : $0 } }
    public var isVideo: Bool { kind == "video" }
    public var contain: Bool { fit == "contain" }
}

public struct TimelineSegment: Codable, Equatable {
    public var from: Date
    public var to: Date
    public var level: String
    public var blockName: String?
    public var playlistId: String?
    public var playlistName: String?
    public var streamTakeover: StreamTakeover?
    public var sequence: [TimelineEntry]
    public var loopSec: Double
}

public struct Timeline: Codable, Equatable {
    public var generatedAt: Date?
    public var timezone: String?
    public var segments: [TimelineSegment]
}

public struct ManifestAsset: Codable, Equatable {
    public var sha256: String
    public var bytes: Int
    public var mime: String
    public var kind: String
    public var width: Int?
    public var height: Int?
    public var url: String
}

public struct Manifest: Codable, Equatable {
    public var etag: String
    public var serverTime: Date?
    public var screen: ScreenInfo
    public var timeline: Timeline
    public var assets: [ManifestAsset]
    public var capabilities: [String]?
}

public enum JSON {
    /// The server sends ISO-8601 with milliseconds ("2026-12-17T13:00:00.000Z"); accept without too.
    public static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            if let date = ISO.parse(s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()
    public static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, enc in var c = enc.singleValueContainer(); try c.encode(ISO.string(date)) }
        e.outputFormatting = [.sortedKeys]
        return e
    }()
}

public enum ISO {
    private static let frac: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    private static let plain: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime]; return f }()
    public static func parse(_ s: String) -> Date? { frac.date(from: s) ?? plain.date(from: s) }
    public static func string(_ d: Date) -> String { frac.string(from: d) }
}
