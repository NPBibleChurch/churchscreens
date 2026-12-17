import XCTest
@testable import PlayerCore

final class TimelineTests: XCTestCase {
    func entry(_ id: String, _ d: Double, kind: String = "image") -> TimelineEntry {
        TimelineEntry(slideId: id, title: id.uppercased(), kind: kind, rendition: "sha256:\(id)", durationSec: d, fit: "cover", streamUrl: nil)
    }
    func timeline() -> Timeline {
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        let a = TimelineSegment(from: t0, to: t0.addingTimeInterval(100), level: "screenWeekly", blockName: nil, playlistId: "p1", playlistName: "One", streamTakeover: nil, sequence: [entry("a", 10), entry("b", 20)], loopSec: 30)
        let b = TimelineSegment(from: t0.addingTimeInterval(100), to: t0.addingTimeInterval(160), level: "screenDefault", blockName: nil, playlistId: "p2", playlistName: "Two", streamTakeover: nil, sequence: [entry("c", 15)], loopSec: 15)
        return Timeline(generatedAt: nil, timezone: "UTC", segments: [a, b])
    }
    let t0 = Date(timeIntervalSince1970: 1_000_000)

    func testFirstEntryAtSegmentStart() {
        let p = TimelineEngine.playing(at: t0, in: timeline())!
        XCTAssertEqual(p.entry.slideId, "a"); XCTAssertEqual(p.offsetSec, 0, accuracy: 0.001); XCTAssertEqual(p.remainingSec, 10, accuracy: 0.001)
    }
    func testSecondEntryAndOffset() {
        let p = TimelineEngine.playing(at: t0.addingTimeInterval(14), in: timeline())!
        XCTAssertEqual(p.entry.slideId, "b"); XCTAssertEqual(p.offsetSec, 4, accuracy: 0.001); XCTAssertEqual(p.remainingSec, 16, accuracy: 0.001)
    }
    func testLoopsAnchoredToSegmentStart() {
        let p = TimelineEngine.playing(at: t0.addingTimeInterval(65), in: timeline())!   // 65 = 2 loops (60) + 5
        XCTAssertEqual(p.entry.slideId, "a"); XCTAssertEqual(p.offsetSec, 5, accuracy: 0.001)
    }
    func testShowingChangesEachLoop() {
        let a = TimelineEngine.playing(at: t0.addingTimeInterval(5), in: timeline())!
        let b = TimelineEngine.playing(at: t0.addingTimeInterval(35), in: timeline())!
        XCTAssertEqual(a.entry.slideId, b.entry.slideId); XCTAssertNotEqual(a.showing, b.showing)
    }
    func testSecondSegmentAndGap() {
        XCTAssertEqual(TimelineEngine.playing(at: t0.addingTimeInterval(101), in: timeline())!.entry.slideId, "c")
        XCTAssertNil(TimelineEngine.playing(at: t0.addingTimeInterval(500), in: timeline()))
        XCTAssertNil(TimelineEngine.playing(at: t0.addingTimeInterval(-5), in: timeline()))
    }
    func testBoundaryBelongsToNextSegment() {
        XCTAssertEqual(TimelineEngine.playing(at: t0.addingTimeInterval(100), in: timeline())!.segment.playlistId, "p2")
    }
    func testUpcomingWithinAndAcrossSegments() {
        let tl = timeline()
        XCTAssertEqual(TimelineEngine.upcoming(after: TimelineEngine.playing(at: t0, in: tl)!, in: tl)?.slideId, "b")
        let last = TimelineEngine.playing(at: t0.addingTimeInterval(25), in: tl)!          // "b" in segment one
        XCTAssertEqual(TimelineEngine.upcoming(after: last, in: tl)?.slideId, "a")           // loops back inside the segment
        let single = TimelineEngine.playing(at: t0.addingTimeInterval(110), in: tl)!
        XCTAssertNil(TimelineEngine.upcoming(after: single, in: tl))   // single-entry segment, nothing follows it
    }
    func testNeededHashesOrderAndDedup() {
        let tl = timeline()
        XCTAssertEqual(TimelineEngine.neededHashes(from: t0, horizon: 3600, in: tl), ["a", "b", "c"])
        XCTAssertEqual(TimelineEngine.neededHashes(from: t0, horizon: 50, in: tl), ["a", "b"])
    }
    func testDecodesServerManifest() throws {
        let json = """
        {"etag":"abc","serverTime":"2026-12-17T16:00:00.123Z","screen":{"id":"s1","name":"Lobby","orgName":"Church","resolution":{"width":1920,"height":1080},"frameRate":30,"audioEnabled":false,"timezone":"America/Chicago"},
         "timeline":{"generatedAt":"2026-12-17T16:00:00.000Z","timezone":"America/Chicago","segments":[{"from":"2026-12-17T13:00:00.000Z","to":"2026-12-17T22:00:00.000Z","level":"screenWeekly","scheduleId":"x","blockId":"l3","blockName":"Lobby weekly","playlistId":"p","playlistName":"Weekday","streamTakeover":null,"sequence":[{"slideId":"a","title":"A","kind":"image","rendition":"sha256:aa","durationSec":10,"fit":"cover"}],"loopSec":10}]},
         "assets":[{"sha256":"aa","bytes":10,"mime":"image/png","kind":"playback","width":1920,"height":1080,"url":"http://x/y"}],"capabilities":["hls"]}
        """
        let m = try JSON.decoder.decode(Manifest.self, from: Data(json.utf8))
        XCTAssertEqual(m.screen.name, "Lobby"); XCTAssertEqual(m.timeline.segments.count, 1); XCTAssertEqual(m.timeline.segments[0].sequence[0].sha256, "aa")
        XCTAssertEqual(m.timeline.segments[0].from.timeIntervalSince1970, 1_797_512_400, accuracy: 1)
    }
}
