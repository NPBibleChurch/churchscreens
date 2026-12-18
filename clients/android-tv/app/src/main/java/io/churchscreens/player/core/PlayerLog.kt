package io.churchscreens.player.core

import android.util.Log
import java.util.concurrent.ConcurrentLinkedDeque

/** A small ring buffer of log lines. Unsent lines ride along with the next heartbeat (POST /device/v1/logs). */
object PlayerLog {
    data class Line(val at: Long, val level: String, val message: String)

    private const val MAX = 300
    private val lines = ConcurrentLinkedDeque<Line>()
    @Volatile private var sentUpTo = 0L

    private fun add(level: String, message: String) {
        lines.addLast(Line(System.currentTimeMillis(), level, message))
        while (lines.size > MAX) lines.pollFirst()
        when (level) {
            "error" -> Log.e("ChurchScreens", message)
            "warn" -> Log.w("ChurchScreens", message)
            else -> Log.i("ChurchScreens", message)
        }
    }

    fun info(m: String) = add("info", m)
    fun warn(m: String) = add("warn", m)
    fun error(m: String) = add("error", m)

    /** Lines not yet uploaded. Call [markSent] with the last line's time once the upload succeeds. */
    fun unsent(): List<Line> = lines.filter { it.at > sentUpTo }.takeLast(100)
    fun markSent(upTo: Long) { sentUpTo = upTo }
}
