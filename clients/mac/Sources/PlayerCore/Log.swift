import Foundation
import os

/// Small in-memory ring buffer so the menu-bar app can show recent activity and ship it to the server.
public final class PlayerLog {
    public struct Line: Identifiable, Equatable { public let id: Int; public let at: Date; public let level: String; public let message: String }
    public static let shared = PlayerLog()
    private let lock = NSLock()
    private var lines: [Line] = []
    private var counter = 0
    private var sentThrough = 0
    private let os = Logger(subsystem: "org.churchscreens.player", category: "player")
    public var onLine: ((Line) -> Void)?
    private let capacity = 500

    public func info(_ m: String) { add("info", m) }
    public func warn(_ m: String) { add("warn", m) }
    public func error(_ m: String) { add("error", m) }

    private func add(_ level: String, _ message: String) {
        lock.lock(); counter += 1
        let l = Line(id: counter, at: Date(), level: level, message: message)
        lines.append(l); if lines.count > capacity { lines.removeFirst(lines.count - capacity) }
        lock.unlock()
        switch level { case "error": os.error("\(message, privacy: .public)"); case "warn": os.warning("\(message, privacy: .public)"); default: os.info("\(message, privacy: .public)") }
        if ProcessInfo.processInfo.environment["CS_VERBOSE"] != nil { FileHandle.standardError.write(Data("[\(level)] \(message)\n".utf8)) }
        onLine?(l)
    }
    public func recent(_ n: Int = 100) -> [Line] { lock.lock(); defer { lock.unlock() }; return Array(lines.suffix(n)) }
    /// Lines not yet uploaded; marks them sent.
    public func takeUnsent(max: Int = 200) -> [Line] {
        lock.lock(); defer { lock.unlock() }
        let out = Array(lines.filter { $0.id > sentThrough }.suffix(max))
        if let last = out.last { sentThrough = last.id }
        return out
    }
}
