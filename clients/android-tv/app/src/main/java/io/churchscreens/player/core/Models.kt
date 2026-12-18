package io.churchscreens.player.core

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.OffsetDateTime

// Device protocol models (spec section 6). Decoding is lenient: unknown fields are ignored, so a newer server
// never breaks an older player.

val PlayerJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
    encodeDefaults = true
}

/** The server sends ISO-8601 with milliseconds ("2026-12-17T13:00:00.000Z"). Kept as epoch milliseconds. */
object EpochMillisSerializer : KSerializer<Long> {
    override val descriptor = PrimitiveSerialDescriptor("EpochMillis", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): Long = parseIso(decoder.decodeString())
    override fun serialize(encoder: Encoder, value: Long) = encoder.encodeString(Instant.ofEpochMilli(value).toString())

    fun parseIso(s: String): Long =
        try { Instant.parse(s).toEpochMilli() } catch (_: Exception) { OffsetDateTime.parse(s).toInstant().toEpochMilli() }
}

@Serializable
data class Resolution(val width: Int = 1920, val height: Int = 1080)

@Serializable
data class ScreenInfo(
    val id: String,
    val name: String,
    val orgName: String? = null,
    val resolution: Resolution = Resolution(),
    val frameRate: Int = 30,
    val audioEnabled: Boolean = false,
    val timezone: String? = null,
)

@Serializable
data class StreamTakeover(val assetId: String? = null, val url: String)

@Serializable
data class TimelineEntry(
    val slideId: String,
    val title: String = "",
    /** image | video | url | stream. A `url` slide is played from its snapshot image. */
    val kind: String = "image",
    /** "sha256:<hex>" */
    val rendition: String? = null,
    val durationSec: Double = 10.0,
    /** cover | contain */
    val fit: String = "cover",
    val streamUrl: String? = null,
) {
    val sha256: String? get() = rendition?.removePrefix("sha256:")
    val isVideo: Boolean get() = kind == "video"
    val contain: Boolean get() = fit == "contain"
}

@Serializable
data class TimelineSegment(
    @Serializable(with = EpochMillisSerializer::class) val from: Long,
    @Serializable(with = EpochMillisSerializer::class) val to: Long,
    val level: String = "",
    val blockName: String? = null,
    val playlistId: String? = null,
    val playlistName: String? = null,
    val streamTakeover: StreamTakeover? = null,
    val sequence: List<TimelineEntry> = emptyList(),
    val loopSec: Double = 0.0,
)

@Serializable
data class Timeline(
    val timezone: String? = null,
    val segments: List<TimelineSegment> = emptyList(),
)

@Serializable
data class ManifestAsset(
    val sha256: String,
    val bytes: Long = 0,
    val mime: String = "",
    val kind: String = "",
    val width: Int? = null,
    val height: Int? = null,
    val url: String = "",
)

@Serializable
data class Manifest(
    val etag: String,
    val serverTime: String? = null,
    val screen: ScreenInfo,
    val timeline: Timeline = Timeline(),
    val assets: List<ManifestAsset> = emptyList(),
    val capabilities: List<String> = emptyList(),
)

@Serializable
data class PairStartResponse(val code: String, val expiresAt: String? = null)

@Serializable
data class PairPollResponse(val status: String = "waiting", val token: String? = null, val screenId: String? = null)

/** What the screen reports as playing, for the dashboard. */
data class NowPlaying(val slideId: String?, val title: String?, val playlist: String?)
