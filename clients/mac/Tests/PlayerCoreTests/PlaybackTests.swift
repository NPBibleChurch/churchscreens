import XCTest
import CoreImage
import AVFoundation
@testable import PlayerCore

final class PlaybackTests: XCTestCase {
    /// A 2 s 1280×720 H.264 clip, generated with AVAssetWriter so the tests need no fixtures or ffmpeg.
    lazy var sample: URL = {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("cs-sample-\(UUID().uuidString).mp4")
        let w = try! AVAssetWriter(outputURL: url, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 1280, AVVideoHeightKey: 720])
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 1280, kCVPixelBufferHeightKey as String: 720])
        w.add(input); w.startWriting(); w.startSession(atSourceTime: .zero)
        let comp = Compositor(width: 1280, height: 720)
        for i in 0..<60 {
            while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.01) }
            let img = CIImage(color: CIColor(red: CGFloat(i) / 60, green: 0.3, blue: 0.5)).cropped(to: comp.canvas)
            adaptor.append(comp.render(img)!, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: 30))
        }
        input.markAsFinished()
        let g = DispatchSemaphore(value: 0); w.finishWriting { g.signal() }; g.wait()
        return url
    }()

    func testVideoSourceProducesFrames() throws {
        let v = VideoSource(url: sample, startAt: 0, audio: nil)
        let deadline = Date().addingTimeInterval(5)
        while !v.hasFrame && Date() < deadline { _ = v.frame(); RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
        XCTAssertTrue(v.hasFrame, "expected a decoded frame within 5 s")
        let img = try XCTUnwrap(v.frame())
        XCTAssertEqual(img.extent.width, 1280); XCTAssertEqual(img.extent.height, 720)
        v.stop()
    }

    func testCompositorFitModes() {
        let c = Compositor(width: 1920, height: 1080)
        let tall = CIImage(color: .red).cropped(to: CGRect(x: 0, y: 0, width: 1000, height: 2000))
        let cover = c.fit(tall, contain: false), contain = c.fit(tall, contain: true)
        XCTAssertEqual(cover.extent, c.canvas); XCTAssertEqual(contain.extent, c.canvas)
        // Contain letterboxes: the left edge is black, the middle is red. Cover fills edge to edge.
        func px(_ img: CIImage, _ x: Int) -> [UInt8] {
            let pb = c.render(img)!; CVPixelBufferLockBaseAddress(pb, .readOnly); defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
            let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self); let row = CVPixelBufferGetBytesPerRow(pb)
            let o = 540 * row + x * 4; return [base[o], base[o + 1], base[o + 2]]   // B G R
        }
        XCTAssertEqual(px(contain, 10), [0, 0, 0]); XCTAssertGreaterThan(px(contain, 960)[2], 200)
        XCTAssertGreaterThan(px(cover, 10)[2], 200)
    }

    func testCacheVerifiesChecksum() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cs-test-\(UUID().uuidString)")
        let cache = AssetCache(directory: dir)
        let sha = try AssetCache.sha256(of: sample)
        XCTAssertEqual(sha.count, 64)
        let asset = ManifestAsset(sha256: String(repeating: "0", count: 64), bytes: 1, mime: "video/mp4", kind: "playback", width: nil, height: nil, url: sample.absoluteString)
        let api = DeviceAPI(base: URL(string: "http://localhost")!, token: nil)
        do { _ = try await cache.ensure(asset, api: api); XCTFail("wrong hash must be rejected") } catch { /* expected */ }
        XCTAssertNil(cache.url(for: asset)); XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.path).count, 0)
        let good = ManifestAsset(sha256: sha, bytes: 1, mime: "video/mp4", kind: "playback", width: nil, height: nil, url: sample.absoluteString)
        let u = try await cache.ensure(good, api: api)
        XCTAssertTrue(FileManager.default.fileExists(atPath: u.path)); XCTAssertEqual(cache.url(forHash: sha)?.lastPathComponent, u.lastPathComponent)
        cache.prune(keep: []); XCTAssertNil(cache.url(forHash: sha))
    }

    /// A signature produced by tools/sign-release.mjs (Node's ed25519) verifies in the app's CryptoKit code.
    func testVerifiesSignatureFromNodeTool() {
        XCTAssertTrue(Updater.verify(sha256Hex: "71e5a40cb93b9c0782891c9bbc4472aa07a9c014a509048cee55041181eb05f3",
                                     signatureBase64: "3FNerGb45LiCdHx8+9usr/1Dk5Y5KCn34Leo7S3EDdwZD327LEWJqBPrUcZ4A0z2RtcdBdIz/Va1D1OVQB5DDA==",
                                     publicKeyBase64: "qNwc04XrxAWaxR7b0G+/yHDTe+4eQZG4hkZVV7ctmvw="))
    }

    func testUpdateVersionOrderAndSignature() throws {
        XCTAssertTrue(Updater.isNewer("1.0.1", than: "1.0.0")); XCTAssertTrue(Updater.isNewer("1.10", than: "1.9.9")); XCTAssertFalse(Updater.isNewer("1.0.0", than: "1.0.0")); XCTAssertFalse(Updater.isNewer("0.9", than: "1.0"))
        let key = Curve25519.Signing.PrivateKey()
        let hash = String(repeating: "ab", count: 32)
        let sig = try key.signature(for: Data(hash.utf8)).base64EncodedString()
        let pub = key.publicKey.rawRepresentation.base64EncodedString()
        XCTAssertTrue(Updater.verify(sha256Hex: hash, signatureBase64: sig, publicKeyBase64: pub))
        XCTAssertFalse(Updater.verify(sha256Hex: String(repeating: "cd", count: 32), signatureBase64: sig, publicKeyBase64: pub))
    }
}
import CryptoKit

final class OutputSettingsTests: XCTestCase {
    func testOutputDefaults() {
        let s = PlayerSettings(suite: "cs.test.outputs.\(UUID().uuidString)")
        XCTAssertTrue(s.ndiEnabled, "NDI stays on by default")
        XCTAssertFalse(s.displayEnabled, "a full-screen display is opt-in")
        XCTAssertEqual(s.displayID, 0, "0 means automatic")
        s.ndiEnabled = false; s.displayEnabled = true; s.displayID = 42
        XCTAssertFalse(s.ndiEnabled); XCTAssertTrue(s.displayEnabled); XCTAssertEqual(s.displayID, 42)
    }
    func testDisplayResolveFallsBackToAConnectedScreen() {
        // An unknown id (a display that was unplugged) falls back instead of returning nothing.
        if NSScreen.screens.isEmpty { return }
        XCTAssertNotNil(Displays.resolve(0)); XCTAssertNotNil(Displays.resolve(999_999))
        XCTAssertEqual(Displays.all().count, NSScreen.screens.count)
    }
}
