package io.churchscreens.player.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsTest {
    // Shaped like a real /device/v1/manifest response, including fields this player doesn't know about.
    private val manifestJson = """
    {
      "etag": "abc123",
      "serverTime": "2026-12-17T13:00:00.250Z",
      "screen": { "id": "s1", "name": "Lobby", "orgName": "Grace Church", "resolution": {"width": 1920, "height": 1080}, "frameRate": 30, "audioEnabled": false, "timezone": "America/New_York", "somethingNew": true },
      "timeline": {
        "generatedAt": "2026-12-17T12:00:00.000Z", "timezone": "America/New_York",
        "segments": [
          { "from": "2026-12-17T13:00:00.000Z", "to": "2026-12-17T15:30:00.000Z", "level": "weekly", "blockName": "Sunday", "playlistId": "p1", "playlistName": "Pre-service loop",
            "streamTakeover": null, "loopSec": 25,
            "sequence": [
              { "slideId": "a", "title": "Welcome", "kind": "image", "rendition": "sha256:aa", "durationSec": 10, "fit": "cover" },
              { "slideId": "b", "title": "Promo", "kind": "video", "rendition": "sha256:bb", "durationSec": 15, "fit": "contain", "newField": 1 }
            ] },
          { "from": "2026-12-17T15:30:00Z", "to": "2026-12-17T16:00:00Z", "streamTakeover": {"url": "https://example.org/live.m3u8"}, "sequence": [] }
        ]
      },
      "assets": [ { "sha256": "aa", "bytes": 1234, "mime": "image/jpeg", "kind": "image", "width": 1920, "height": 1080, "url": "http://localhost:8080/device/v1/assets/aa?exp=1&sig=x" } ],
      "capabilities": ["hls", "max4k"]
    }
    """.trimIndent()

    @Test fun decodesAManifestAndIgnoresFieldsItDoesNotKnow() {
        val m = PlayerJson.decodeFromString<Manifest>(manifestJson)
        assertEquals("abc123", m.etag)
        assertEquals("Lobby", m.screen.name)
        assertEquals(2, m.timeline.segments.size)
        val s = m.timeline.segments[0]
        assertEquals("Pre-service loop", s.playlistName)
        assertEquals("aa", s.sequence[0].sha256)
        assertTrue(s.sequence[1].isVideo)
        assertTrue(s.sequence[1].contain)
        assertEquals(1, m.assets.size)
        assertEquals(1234L, m.assets[0].bytes)
    }

    @Test fun readsDatesWithAndWithoutMilliseconds() {
        val m = PlayerJson.decodeFromString<Manifest>(manifestJson)
        assertEquals(java.time.Instant.parse("2026-12-17T13:00:00Z").toEpochMilli(), m.timeline.segments[0].from)
        assertEquals(m.timeline.segments[0].to, m.timeline.segments[1].from)   // 15:30:00.000Z equals 15:30:00Z
        assertEquals(1800L, (m.timeline.segments[1].to - m.timeline.segments[1].from) / 1000)
    }

    @Test fun parsesIsoTimesWithAnOffset() {
        assertEquals(EpochMillisSerializer.parseIso("2026-12-17T13:00:00Z"), EpochMillisSerializer.parseIso("2026-12-17T08:00:00-05:00"))
    }

    @Test fun streamTakeoverIsReadWhenPresent() {
        val m = PlayerJson.decodeFromString<Manifest>(manifestJson)
        assertNull(m.timeline.segments[0].streamTakeover)
        assertEquals("https://example.org/live.m3u8", m.timeline.segments[1].streamTakeover?.url)
    }

    @Test fun aManifestSurvivesBeingSavedAndReloaded() {
        val m = PlayerJson.decodeFromString<Manifest>(manifestJson)
        val again = PlayerJson.decodeFromString<Manifest>(PlayerJson.encodeToString(Manifest.serializer(), m))
        assertEquals(m, again)
    }
}
