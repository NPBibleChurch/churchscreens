package io.churchscreens.player.core

import kotlin.math.floor
import kotlin.math.max

/** What should be on screen at an instant, and for how much longer. */
data class Playing(
    val segment: TimelineSegment,
    val entry: TimelineEntry,
    val index: Int,
    /** Seconds into this entry (for videos, where to seek). */
    val offsetSec: Double,
    val remainingSec: Double,
    /** Identifies "the same showing" across ticks. It changes on each loop iteration of the same slide. */
    val showing: String,
)

/** A port of the Mac player's TimelineEngine and of `entryAt` in packages/shared. Pure, so it is unit tested. */
object TimelineEngine {
    private fun dur(e: TimelineEntry) = max(0.1, e.durationSec)

    fun segmentAt(nowMs: Long, tl: Timeline): TimelineSegment? = tl.segments.firstOrNull { it.from <= nowMs && nowMs < it.to }

    /** A segment's sequence loops, anchored to the segment start. */
    fun playing(nowMs: Long, tl: Timeline): Playing? {
        val seg = segmentAt(nowMs, tl) ?: return null
        if (seg.sequence.isEmpty()) return null
        val loop = seg.sequence.sumOf { dur(it) }
        if (loop <= 0) return null
        val elapsed = (nowMs - seg.from) / 1000.0
        val iteration = floor(elapsed / loop).toLong()
        var pos = elapsed - iteration * loop
        seg.sequence.forEachIndexed { i, e ->
            val d = dur(e)
            if (pos < d) return Playing(seg, e, i, pos, d - pos, "${seg.from}-$iteration-$i-${e.slideId}")
            pos -= d
        }
        return null
    }

    /** The entry after the current one, used to decode a picture a moment before it is needed. */
    fun upcoming(p: Playing, tl: Timeline): TimelineEntry? {
        val seq = p.segment.sequence
        if (seq.size > 1) return seq[(p.index + 1) % seq.size]
        return segmentAt(p.segment.to, tl)?.sequence?.firstOrNull()
    }

    /** Every asset hash the timeline needs inside the horizon, soonest first. Used to prioritize downloads. */
    fun neededHashes(nowMs: Long, horizonMs: Long, tl: Timeline): List<String> {
        val seen = LinkedHashSet<String>()
        for (s in tl.segments) {
            if (s.to > nowMs && s.from < nowMs + horizonMs) s.sequence.forEach { e -> e.sha256?.let(seen::add) }
        }
        return seen.toList()
    }
}
