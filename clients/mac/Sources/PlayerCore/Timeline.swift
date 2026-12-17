import Foundation

/// What should be on screen at an instant, and for how much longer.
public struct Playing: Equatable {
    public var segment: TimelineSegment
    public var entry: TimelineEntry
    public var indexInSequence: Int
    /// Seconds into this entry (for videos, where to seek).
    public var offsetSec: Double
    public var remainingSec: Double
    /// Identifies "the same showing" across frames; changes on each loop iteration of the same slide.
    public var showing: String
}

public enum TimelineEngine {
    /// Finds the segment covering `now`. Segments are sorted and non-overlapping, so a binary search would do,
    /// but a manifest has at most a few hundred and this runs once per frame, so a linear scan is fine.
    public static func segment(at now: Date, in timeline: Timeline) -> TimelineSegment? {
        timeline.segments.first { $0.from <= now && now < $0.to }
    }

    /// Mirrors `entryAt` in packages/shared: a segment's sequence loops, anchored to the segment start.
    public static func playing(at now: Date, in timeline: Timeline) -> Playing? {
        guard let seg = segment(at: now, in: timeline), !seg.sequence.isEmpty else { return nil }
        let loop = seg.sequence.reduce(0.0) { $0 + max(0.1, $1.durationSec) }
        guard loop > 0 else { return nil }
        let elapsed = now.timeIntervalSince(seg.from)
        let iteration = Int(floor(elapsed / loop))
        var pos = elapsed - Double(iteration) * loop
        for (i, e) in seg.sequence.enumerated() {
            let d = max(0.1, e.durationSec)
            if pos < d {
                return Playing(segment: seg, entry: e, indexInSequence: i, offsetSec: pos, remainingSec: d - pos,
                               showing: "\(seg.from.timeIntervalSince1970)-\(iteration)-\(i)-\(e.slideId)")
            }
            pos -= d
        }
        return nil
    }

    /// The next entry after the current one, used to pre-load media a moment before it is needed.
    public static func upcoming(after p: Playing, in timeline: Timeline) -> TimelineEntry? {
        let seq = p.segment.sequence
        if seq.count > 1 { return seq[(p.indexInSequence + 1) % seq.count] }
        let t = p.segment.to
        return segment(at: t, in: timeline)?.sequence.first
    }

    /// Every asset hash the timeline needs inside `horizon` seconds from `now`. Used to prioritise downloads.
    public static func neededHashes(from now: Date, horizon: TimeInterval, in timeline: Timeline) -> [String] {
        var seen = Set<String>(); var out: [String] = []
        for s in timeline.segments where s.to > now && s.from < now.addingTimeInterval(horizon) {
            for e in s.sequence { if let h = e.sha256, seen.insert(h).inserted { out.append(h) } }
        }
        return out
    }

    public static func allHashes(in timeline: Timeline) -> Set<String> {
        Set(timeline.segments.flatMap { $0.sequence.compactMap { $0.sha256 } })
    }
}
