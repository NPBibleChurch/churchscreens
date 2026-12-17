import Foundation
import CoreVideo

// The NDI SDK is free but not redistributable, so the player loads the runtime at launch with dlopen and
// declares the few structs it needs by hand. That keeps the app buildable (and runnable, minus NDI) on a
// Mac without the SDK installed. Layouts below follow Processing.NDI.structs.h (NDI 5/6).

private struct NDIlib_send_create_t {
    var p_ndi_name: UnsafePointer<CChar>?
    var p_groups: UnsafePointer<CChar>?
    var clock_video: Bool
    var clock_audio: Bool
}
private struct NDIlib_video_frame_v2_t {
    var xres: Int32
    var yres: Int32
    var FourCC: UInt32
    var frame_rate_N: Int32
    var frame_rate_D: Int32
    var picture_aspect_ratio: Float
    var frame_format_type: Int32
    var timecode: Int64
    var p_data: UnsafeMutablePointer<UInt8>?
    var line_stride_in_bytes: Int32
    var p_metadata: UnsafePointer<CChar>?
    var timestamp: Int64
}
private struct NDIlib_audio_frame_v3_t {
    var sample_rate: Int32
    var no_channels: Int32
    var no_samples: Int32
    var timecode: Int64
    var FourCC: UInt32
    var p_data: UnsafeMutablePointer<UInt8>?
    var channel_stride_in_bytes: Int32
    var p_metadata: UnsafePointer<CChar>?
    var timestamp: Int64
}

private func fourCC(_ a: Character, _ b: Character, _ c: Character, _ d: Character) -> UInt32 {
    UInt32(a.asciiValue!) | UInt32(b.asciiValue!) << 8 | UInt32(c.asciiValue!) << 16 | UInt32(d.asciiValue!) << 24
}
private let FOURCC_BGRX = fourCC("B", "G", "R", "X")
private let FOURCC_FLTP = fourCC("F", "L", "T", "p")
private let NDI_TIMECODE_SYNTHESIZE = Int64.max
private let NDI_FRAME_PROGRESSIVE: Int32 = 1

public final class NDIRuntime {
    public static let shared = NDIRuntime()
    public private(set) var path: String?
    public private(set) var version: String = ""
    private var handle: UnsafeMutableRawPointer?

    typealias InitFn = @convention(c) () -> Bool
    typealias DestroyFn = @convention(c) () -> Void
    typealias VersionFn = @convention(c) () -> UnsafePointer<CChar>?
    typealias CreateFn = @convention(c) (UnsafeRawPointer?) -> UnsafeMutableRawPointer?
    typealias DestroySendFn = @convention(c) (UnsafeMutableRawPointer?) -> Void
    typealias SendVideoFn = @convention(c) (UnsafeMutableRawPointer?, UnsafeRawPointer?) -> Void
    typealias SendAudioFn = @convention(c) (UnsafeMutableRawPointer?, UnsafeRawPointer?) -> Void
    typealias ConnFn = @convention(c) (UnsafeMutableRawPointer?, UInt32) -> Int32
    fileprivate var sendCreate: CreateFn?
    fileprivate var sendDestroy: DestroySendFn?
    fileprivate var sendVideo: SendVideoFn?
    fileprivate var sendAudio: SendAudioFn?
    fileprivate var connections: ConnFn?
    private var destroyAll: DestroyFn?

    public static var candidatePaths: [String] {
        var p: [String] = []
        if let e = ProcessInfo.processInfo.environment["CHURCHSCREENS_NDI_LIB"] { p.append(e) }
        if let f = Bundle.main.privateFrameworksPath { p.append(f + "/libndi.dylib") }
        p += ["/usr/local/lib/libndi.dylib", "/opt/homebrew/lib/libndi.dylib", "/Library/NDI SDK for Apple/lib/macOS/libndi.dylib", "/Library/NDI Advanced SDK for Apple/lib/macOS/libndi_advanced.dylib"]
        // Apps that bundle the runtime. Any of them will do; they all speak the same ABI.
        for app in ["NDI Scan Converter", "NDI Video Monitor", "NDI Test Patterns", "NDI Virtual Input", "NDI Discovery", "ProPresenter", "OBS"] {
            for lib in ["libndi.dylib", "libndi_advanced.dylib"] { p.append("/Applications/\(app).app/Contents/Frameworks/\(lib)") }
        }
        return p
    }

    private init() {}

    /// Loads and initialises the runtime once. Returns false if no libndi could be found or the CPU is unsupported.
    @discardableResult
    public func load() -> Bool {
        if handle != nil { return true }
        for candidate in Self.candidatePaths where FileManager.default.fileExists(atPath: candidate) {
            guard let h = dlopen(candidate, RTLD_NOW | RTLD_LOCAL) else { continue }
            func sym<T>(_ n: String, _ t: T.Type) -> T? { dlsym(h, n).map { unsafeBitCast($0, to: t) } }
            guard let initialize = sym("NDIlib_initialize", InitFn.self), initialize() else { dlclose(h); continue }
            handle = h; path = candidate
            destroyAll = sym("NDIlib_destroy", DestroyFn.self)
            sendCreate = sym("NDIlib_send_create", CreateFn.self)
            sendDestroy = sym("NDIlib_send_destroy", DestroySendFn.self)
            sendVideo = sym("NDIlib_send_send_video_v2", SendVideoFn.self)
            sendAudio = sym("NDIlib_send_send_audio_v3", SendAudioFn.self)
            connections = sym("NDIlib_send_get_no_connections", ConnFn.self)
            if let v = sym("NDIlib_version", VersionFn.self)?() { version = String(cString: v) }
            guard sendCreate != nil, sendVideo != nil else { handle = nil; continue }
            PlayerLog.shared.info("NDI runtime loaded from \(candidate) (\(version))")
            return true
        }
        PlayerLog.shared.warn("NDI runtime not found. Install the free NDI Tools from ndi.video to enable the output.")
        return false
    }
    public var isAvailable: Bool { handle != nil }
}

/// One NDI source. Video is sent with clock_video on, so `send(_:)` paces itself to the frame rate.
public final class NDISender {
    private var instance: UnsafeMutableRawPointer?
    private let rt = NDIRuntime.shared
    private let nameC: UnsafeMutablePointer<CChar>
    public let name: String
    public let frameRateN: Int32
    public let frameRateD: Int32
    private let audioLock = NSLock()

    public init?(name: String, frameRate: Int, clockVideo: Bool = true) {
        guard rt.load(), let create = rt.sendCreate else { return nil }
        self.name = name
        self.nameC = strdup(name)
        self.frameRateN = Int32(frameRate) * 1000; self.frameRateD = 1000
        var cfg = NDIlib_send_create_t(p_ndi_name: UnsafePointer(nameC), p_groups: nil, clock_video: clockVideo, clock_audio: false)
        guard let inst = withUnsafePointer(to: &cfg, { create(UnsafeRawPointer($0)) }) else { return nil }   // deinit frees nameC
        instance = inst
    }
    deinit { if let i = instance { rt.sendDestroy?(i) }; free(nameC) }

    public var connectionCount: Int { guard let i = instance else { return 0 }; return Int(rt.connections?(i, 0) ?? 0) }

    /// Sends one BGRA frame. NDI copies the data before returning.
    public func send(_ pb: CVPixelBuffer) {
        guard let i = instance, let fn = rt.sendVideo else { return }
        CVPixelBufferLockBaseAddress(pb, .readOnly); defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(pb) else { return }
        let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb)
        var frame = NDIlib_video_frame_v2_t(xres: Int32(w), yres: Int32(h), FourCC: FOURCC_BGRX, frame_rate_N: frameRateN, frame_rate_D: frameRateD,
                                            picture_aspect_ratio: Float(w) / Float(h), frame_format_type: NDI_FRAME_PROGRESSIVE, timecode: NDI_TIMECODE_SYNTHESIZE,
                                            p_data: base.assumingMemoryBound(to: UInt8.self), line_stride_in_bytes: Int32(CVPixelBufferGetBytesPerRow(pb)), p_metadata: nil, timestamp: 0)
        withUnsafePointer(to: &frame) { fn(i, UnsafeRawPointer($0)) }
    }

    /// Sends 32-bit float planar audio (one contiguous plane per channel).
    public func sendAudio(planar: UnsafeMutablePointer<Float>, channels: Int, samples: Int, sampleRate: Int) {
        guard let i = instance, let fn = rt.sendAudio else { return }
        audioLock.lock(); defer { audioLock.unlock() }
        var frame = NDIlib_audio_frame_v3_t(sample_rate: Int32(sampleRate), no_channels: Int32(channels), no_samples: Int32(samples), timecode: NDI_TIMECODE_SYNTHESIZE, FourCC: FOURCC_FLTP,
                                            p_data: UnsafeMutableRawPointer(planar).assumingMemoryBound(to: UInt8.self), channel_stride_in_bytes: Int32(samples * MemoryLayout<Float>.size), p_metadata: nil, timestamp: 0)
        withUnsafePointer(to: &frame) { fn(i, UnsafeRawPointer($0)) }
    }
}
