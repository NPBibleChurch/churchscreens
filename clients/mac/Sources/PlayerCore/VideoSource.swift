import Foundation
import AVFoundation
import CoreImage
import CoreMedia

/// Plays one video (or HLS stream) off-screen and hands out the newest frame as a CIImage.
public final class VideoSource {
    public enum State { case loading, playing, failed(String) }
    public private(set) var state: State = .loading
    public let url: URL
    public let isLive: Bool
    private let player: AVPlayer
    private let item: AVPlayerItem
    private let output: AVPlayerItemVideoOutput
    private var lastImage: CIImage?
    private var audioTap: AudioTap?
    private var observation: NSKeyValueObservation?

    public var hasFrame: Bool { lastImage != nil }

    public init(url: URL, startAt offset: Double, live: Bool = false, audio: NDISender?) {
        self.url = url; self.isLive = live
        let asset = AVURLAsset(url: url)
        item = AVPlayerItem(asset: asset)
        output = AVPlayerItemVideoOutput(pixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferIOSurfacePropertiesKey as String: [:]])
        item.add(output)
        player = AVPlayer(playerItem: item)
        player.automaticallyWaitsToMinimizeStalling = false
        player.isMuted = audio == nil
        if let audio { audioTap = AudioTap(sender: audio); audioTap?.attach(to: item, asset: asset) }
        observation = item.observe(\.status, options: [.new]) { [weak self] it, _ in
            guard let self else { return }
            switch it.status {
            case .failed: self.state = .failed(it.error?.localizedDescription ?? "Playback failed")
            case .readyToPlay: self.state = .playing
            default: break
            }
        }
        if !live && offset > 0.25 {
            item.seek(to: CMTime(seconds: offset, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in self?.player.play() }
        } else { player.play() }
    }

    /// Newest frame, or the previous one if the decoder has not produced another yet.
    public func frame() -> CIImage? {
        let t = output.itemTime(forHostTime: CACurrentMediaTime())
        if output.hasNewPixelBuffer(forItemTime: t), let pb = output.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: nil) {
            lastImage = CIImage(cvPixelBuffer: pb)
        }
        return lastImage
    }

    public func stop() {
        observation?.invalidate(); observation = nil
        player.pause(); player.replaceCurrentItem(with: nil)
        audioTap?.detach(); audioTap = nil
    }
    deinit { stop() }
}
