package io.churchscreens.player.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import io.churchscreens.player.core.NowPlaying
import io.churchscreens.player.core.PlayerEngine
import io.churchscreens.player.core.PlayerLog
import io.churchscreens.player.core.Playing
import io.churchscreens.player.core.TimelineEngine
import io.churchscreens.player.core.TimelineEntry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import java.io.File

/** What the screen is showing right now. Compared by identity, so two loads of one picture still crossfade. */
sealed class Shown {
    object Black : Shown()
    class Picture(val bitmap: Bitmap, val contain: Boolean) : Shown()
    class Clip(val uri: Uri, val startMs: Long, val live: Boolean, val contain: Boolean, val onFail: () -> Unit) : Shown()
}

/**
 * Decides, a few times a second, which slide should be on screen according to the schedule, loads it, and swaps it in once
 * it is ready (so there is never a blank flash). It follows the same rules as the Mac player's frame producer:
 * a live-stream takeover wins while it plays and falls back to the playlist for 30 seconds if it fails.
 */
class PlaybackController(private val engine: PlayerEngine, private val targetW: Int, private val targetH: Int) {
    var shown by mutableStateOf<Shown>(Shown.Black); private set
    var fadeMs by mutableIntStateOf(0); private set

    private var showingKey: String? = null
    private var contentKey: String? = null
    private var streamFailedUntil = 0L
    private var prefetch: Pair<String, Bitmap>? = null

    suspend fun run() {
        while (currentCoroutineContext().isActive) {
            try { step() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { PlayerLog.warn("Playback: ${e.message}") }
            delay(250)
        }
    }

    private fun swap(next: Shown, key: String, content: String?) {
        // Cutting between videos avoids two hardware decoders running at once, which many TV boxes can't do.
        fadeMs = if (shown is Shown.Clip || next is Shown.Clip) 0 else 600
        shown = next; showingKey = key; contentKey = content
    }

    private fun black() { if (shown !== Shown.Black) { fadeMs = 600; shown = Shown.Black }; showingKey = null; contentKey = null }

    private suspend fun step() {
        val m = engine.manifest.value
        val now = engine.now()
        val p = m?.let { TimelineEngine.playing(now, it.timeline) }
        if (m == null || p == null) { engine.nowPlaying = null; black(); return }

        val takeover = p.segment.streamTakeover
        val useTakeover = takeover != null && now >= streamFailedUntil
        val key = if (useTakeover) "takeover-${p.segment.from}" else p.showing
        engine.nowPlaying = NowPlaying(p.entry.slideId, if (useTakeover) "Live stream" else p.entry.title, p.segment.playlistName)

        if (key != showingKey) {
            if (useTakeover) {
                swap(Shown.Clip(Uri.parse(takeover!!.url), 0, live = true, contain = true, onFail = ::streamFailed), key, null)
            } else {
                val e = p.entry
                val ck = contentKeyOf(e)
                if (ck != null && ck == contentKey && shown is Shown.Picture) {
                    showingKey = key                       // the same picture again (a one-slide loop): nothing to reload
                } else {
                    load(p)?.let { (shownNext, content) -> swap(shownNext, key, content) }
                }
            }
        }
        prefetchNext(p)
    }

    private fun streamFailed() {
        PlayerLog.warn("Live stream failed; showing the playlist for 30 seconds")
        streamFailedUntil = engine.now() + 30_000
        showingKey = null
    }

    private fun contentKeyOf(e: TimelineEntry): String? = e.sha256?.let { "$it|${e.fit}" }

    private suspend fun load(p: Playing): Pair<Shown, String?>? {
        val e = p.entry
        if (e.kind == "stream" && e.streamUrl != null) {
            return Shown.Clip(Uri.parse(e.streamUrl), 0, live = true, contain = e.contain, onFail = ::streamFailed) to null
        }
        val sha = e.sha256 ?: return null
        val file = engine.cache.file(sha) ?: return null      // still downloading: keep what is on screen and try again
        if (e.isVideo) return Shown.Clip(Uri.fromFile(file), (p.offsetSec * 1000).toLong(), live = false, contain = e.contain, onFail = ::videoFailed) to null
        val ck = contentKeyOf(e)!!
        val bmp = prefetch?.takeIf { it.first == sha }?.second ?: decode(file) ?: run { PlayerLog.warn("Couldn't read picture ${sha.take(8)}"); return null }
        prefetch = null
        return Shown.Picture(bmp, e.contain) to ck
    }

    private fun videoFailed() { PlayerLog.warn("A video failed to play"); showingKey = null; black() }

    /** Decodes the next picture shortly before it's due, so the change is instant. */
    private suspend fun prefetchNext(p: Playing) {
        if (p.remainingSec > 3.0) return
        val next = engine.manifest.value?.let { TimelineEngine.upcoming(p, it.timeline) } ?: return
        val sha = next.sha256 ?: return
        if (next.isVideo || next.kind == "stream" || prefetch?.first == sha || contentKeyOf(next) == contentKey) return
        val file = engine.cache.file(sha) ?: return
        decode(file)?.let { prefetch = sha to it }
    }

    /** Decodes no larger than the screen needs (a 4K JPEG would otherwise cost 33 MB for a 1080p panel). */
    private suspend fun decode(file: File): Bitmap? = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= targetW && bounds.outHeight / (sample * 2) >= targetH) sample *= 2
        BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
    }
}

@Composable
fun PlayerScreen(engine: PlayerEngine, targetW: Int, targetH: Int) {
    val generation by engine.generation.collectAsState()
    val manifest by engine.manifest.collectAsState()
    // A new controller for each "reboot", so every player and picture is released.
    val controller = remember(generation) { PlaybackController(engine, targetW, targetH) }
    LaunchedEffect(controller) { controller.run() }
    val audio = manifest?.screen?.audioEnabled == true

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        Crossfade(targetState = controller.shown, animationSpec = tween(controller.fadeMs), label = "slide") { s ->
            when (s) {
                Shown.Black -> Box(Modifier.fillMaxSize())
                is Shown.Picture -> Image(
                    bitmap = s.bitmap.asImageBitmap(), contentDescription = null, modifier = Modifier.fillMaxSize(),
                    contentScale = if (s.contain) ContentScale.Fit else ContentScale.Crop,
                )
                is Shown.Clip -> ClipLayer(s, audio)
            }
        }
    }
}

@Composable
private fun ClipLayer(clip: Shown.Clip, audioOn: Boolean) {
    val ctx = LocalContext.current
    val player = remember(clip) {
        ExoPlayer.Builder(ctx).build().apply {
            setMediaItem(MediaItem.fromUri(clip.uri), clip.startMs)
            repeatMode = Player.REPEAT_MODE_OFF
            volume = if (audioOn) 1f else 0f
            addListener(object : Player.Listener {
                override fun onPlayerError(error: PlaybackException) { PlayerLog.warn("Playback error: ${error.errorCodeName}"); clip.onFail() }
            })
            playWhenReady = true
            prepare()
        }
    }
    DisposableEffect(player) { onDispose { player.release() } }
    LaunchedEffect(audioOn) { player.volume = if (audioOn) 1f else 0f }
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { c ->
            PlayerView(c).apply {
                useController = false
                setShutterBackgroundColor(android.graphics.Color.BLACK)
                resizeMode = if (clip.contain) AspectRatioFrameLayout.RESIZE_MODE_FIT else AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                this.player = player
            }
        },
    )
}
