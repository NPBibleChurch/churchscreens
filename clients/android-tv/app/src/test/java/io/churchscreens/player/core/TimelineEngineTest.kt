package io.churchscreens.player.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TimelineEngineTest {
    private fun entry(id: String, sec: Double, sha: String? = id) = TimelineEntry(slideId = id, title = id, rendition = sha?.let { "sha256:$it" }, durationSec = sec)
    private fun seg(from: Long, to: Long, vararg e: TimelineEntry) = TimelineSegment(from = from, to = to, sequence = e.toList())

    // Segment runs 10:00:00 to 11:00:00 UTC on an arbitrary day; times in ms.
    private val t0 = 1_800_000_000_000L
    private val tl = Timeline(segments = listOf(seg(t0, t0 + 3_600_000, entry("a", 10.0), entry("b", 5.0), entry("c", 15.0))))

    @Test fun picksTheEntryAtAnInstantAndHowFarIntoIt() {
        val p = TimelineEngine.playing(t0 + 12_500, tl)!!
        assertEquals("b", p.entry.slideId)
        assertEquals(1, p.index)
        assertEquals(2.5, p.offsetSec, 1e-6)
        assertEquals(2.5, p.remainingSec, 1e-6)
    }

    @Test fun loopsAnchoredToTheSegmentStart() {
        // The loop is 30 s, so 70 s in is the third lap, 10 s into it: slide b starts exactly then.
        val p = TimelineEngine.playing(t0 + 70_000, tl)!!
        assertEquals("b", p.entry.slideId)
        assertEquals(0.0, p.offsetSec, 1e-6)
    }

    @Test fun theShowingKeyChangesEachLapOfTheSameSlide() {
        val a = TimelineEngine.playing(t0 + 1_000, tl)!!
        val b = TimelineEngine.playing(t0 + 31_000, tl)!!
        assertEquals("a", a.entry.slideId); assertEquals("a", b.entry.slideId)
        assertNotEquals(a.showing, b.showing)
        assertEquals(a.showing, TimelineEngine.playing(t0 + 2_000, tl)!!.showing)
    }

    @Test fun nothingPlaysOutsideASegmentAndSegmentEndsAreExclusive() {
        assertNull(TimelineEngine.playing(t0 - 1, tl))
        assertNull(TimelineEngine.playing(t0 + 3_600_000, tl))
        assertEquals("a", TimelineEngine.playing(t0, tl)!!.entry.slideId)
    }

    @Test fun anEmptySegmentPlaysNothing() {
        assertNull(TimelineEngine.playing(t0 + 5, Timeline(segments = listOf(seg(t0, t0 + 10_000)))))
    }

    @Test fun veryShortDurationsAreClampedSoALoopNeverHasZeroLength() {
        val p = TimelineEngine.playing(t0 + 50, Timeline(segments = listOf(seg(t0, t0 + 10_000, entry("x", 0.0)))))!!
        assertEquals("x", p.entry.slideId)
    }

    @Test fun upcomingWrapsWithinAPlaylistAndCrossesIntoTheNextSegmentForASingleSlide() {
        val p = TimelineEngine.playing(t0 + 31_000 - 2_000, tl)!!     // inside c
        assertEquals("c", p.entry.slideId)
        assertEquals("a", TimelineEngine.upcoming(p, tl)!!.slideId)

        val two = Timeline(segments = listOf(seg(t0, t0 + 10_000, entry("solo", 5.0)), seg(t0 + 10_000, t0 + 20_000, entry("next", 5.0))))
        val q = TimelineEngine.playing(t0 + 1_000, two)!!
        assertEquals("next", TimelineEngine.upcoming(q, two)!!.slideId)
    }

    @Test fun neededHashesAreSoonestFirstWithoutDuplicatesAndStopAtTheHorizon() {
        val timeline = Timeline(segments = listOf(
            seg(t0, t0 + 1_000, entry("a", 5.0, "h1"), entry("b", 5.0, "h2")),
            seg(t0 + 1_000, t0 + 2_000, entry("a", 5.0, "h1"), entry("c", 5.0, "h3")),
            seg(t0 + 90_000_000, t0 + 91_000_000, entry("far", 5.0, "h9")),
            seg(t0 - 5_000, t0 - 1_000, entry("past", 5.0, "h0")),
        ))
        assertEquals(listOf("h1", "h2", "h3"), TimelineEngine.neededHashes(t0, 86_400_000, timeline))
        assertTrue("h9" in TimelineEngine.neededHashes(t0, 100_000_000, timeline))
    }
}
