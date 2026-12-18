package io.churchscreens.player.core

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecList
import android.util.DisplayMetrics
import android.view.Display

/**
 * What this TV can play, sent to the server with every manifest request. The server uses it to skip 4K copies on screens
 * that can't show them.
 */
object Capabilities {
    /** Size of the panel in pixels. Capped at 3840x2160. */
    fun displaySize(ctx: Context): Pair<Int, Int> {
        val dm = ctx.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val d = dm.getDisplay(Display.DEFAULT_DISPLAY)
        val mode = d?.mode
        var w = mode?.physicalWidth ?: 0
        var h = mode?.physicalHeight ?: 0
        if (w <= 0 || h <= 0) {
            val m = DisplayMetrics(); @Suppress("DEPRECATION") d?.getRealMetrics(m)
            w = m.widthPixels; h = m.heightPixels
        }
        if (w <= 0 || h <= 0) { w = 1920; h = 1080 }
        return minOf(w, 3840) to minOf(h, 2160)
    }

    /** Refresh rate of the TV in Hz (30 fps content on a 60 Hz panel is normal). */
    fun refreshRate(ctx: Context): Int {
        val dm = ctx.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        return Math.round(dm.getDisplay(Display.DEFAULT_DISPLAY)?.refreshRate ?: 60f)
    }

    private fun decodesH264At4k(): Boolean = try {
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
            !info.isEncoder && info.supportedTypes.any { it.equals("video/avc", true) } &&
                info.getCapabilitiesForType("video/avc").videoCapabilities?.isSizeSupported(3840, 2160) == true
        }
    } catch (_: Exception) { false }

    fun detect(ctx: Context): List<String> {
        val caps = mutableListOf("hls", "video-h264")
        if (displaySize(ctx).first >= 3840 && decodesH264At4k()) caps += "max4k"
        return caps
    }
}
