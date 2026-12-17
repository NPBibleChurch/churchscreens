import Foundation
import AVFoundation
import MediaToolbox
import AudioToolbox

/// Copies a playing item's audio to the NDI sender (32-bit float planar) and silences the local output,
/// so the Mac itself stays quiet while ProPresenter or any NDI receiver gets the sound.
final class AudioTap {
    final class Box {
        let sender: NDISender
        var sampleRate = 48000
        var channels = 2
        var interleaved = false
        var scratch = [Float]()
        init(sender: NDISender) { self.sender = sender }
    }
    private let box: Box
    private var tap: MTAudioProcessingTap?

    init(sender: NDISender) { box = Box(sender: sender) }

    func attach(to item: AVPlayerItem, asset: AVAsset) {
        Task { [weak self] in
            guard let self, let track = try? await asset.loadTracks(withMediaType: .audio).first else { return }
            var callbacks = MTAudioProcessingTapCallbacks(
                version: kMTAudioProcessingTapCallbacksVersion_0,
                clientInfo: Unmanaged.passRetained(self.box).toOpaque(),
                init: { _, clientInfo, storageOut in storageOut.pointee = clientInfo },
                finalize: { tap in Unmanaged<Box>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release() },
                prepare: { tap, _, format in
                    let b = Unmanaged<Box>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
                    let f = format.pointee
                    b.sampleRate = Int(f.mSampleRate); b.channels = Int(f.mChannelsPerFrame)
                    b.interleaved = (f.mFormatFlags & kAudioFormatFlagIsNonInterleaved) == 0
                },
                unprepare: { _ in },
                process: { tap, frames, _, bufferList, framesOut, flagsOut in
                    guard MTAudioProcessingTapGetSourceAudio(tap, frames, bufferList, flagsOut, nil, framesOut) == noErr else { return }
                    let b = Unmanaged<Box>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
                    let n = Int(framesOut.pointee)
                    let list = UnsafeMutableAudioBufferListPointer(bufferList)
                    let ch = max(1, min(b.channels, 8))
                    if b.scratch.count < n * ch { b.scratch = [Float](repeating: 0, count: n * ch) }
                    b.scratch.withUnsafeMutableBufferPointer { out in
                        if b.interleaved, let src = list.first?.mData?.assumingMemoryBound(to: Float.self) {
                            for c in 0..<ch { for i in 0..<n { out[c * n + i] = src[i * ch + c] } }
                        } else {
                            for c in 0..<min(ch, list.count) { if let src = list[c].mData?.assumingMemoryBound(to: Float.self) { for i in 0..<n { out[c * n + i] = src[i] } } }
                        }
                        b.sender.sendAudio(planar: out.baseAddress!, channels: ch, samples: n, sampleRate: b.sampleRate)
                    }
                    for buf in list { if let d = buf.mData { memset(d, 0, Int(buf.mDataByteSize)) } }   // local output stays silent
                })
            var tapOut: MTAudioProcessingTap?
            guard MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tapOut) == noErr, let t = tapOut else { return }
            self.tap = t
            let params = AVMutableAudioMixInputParameters(track: track)
            params.audioTapProcessor = self.tap
            let mix = AVMutableAudioMix(); mix.inputParameters = [params]
            item.audioMix = mix
        }
    }
    func detach() { tap = nil }
}
