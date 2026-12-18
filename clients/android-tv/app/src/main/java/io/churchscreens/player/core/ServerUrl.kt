package io.churchscreens.player.core

import java.net.URI

object ServerUrl {
    private val ipv4 = Regex("""\d{1,3}(\.\d{1,3}){3}""")

    /**
     * Turns what someone typed on a TV remote into a base URL: "screens.example.org" becomes https://screens.example.org,
     * and a bare IP, a `.local` name or a single-label host (typical for a LAN server) becomes http://.
     * Returns null when it isn't a usable address.
     */
    fun normalize(input: String): String? {
        var s = input.trim()
        if (s.isEmpty()) return null
        if (!s.contains("://")) {
            val host = s.substringBefore('/').substringBefore(':')
            val local = ipv4.matches(host) || host.endsWith(".local") || host.endsWith(".lan") || host == "localhost" || !host.contains('.')
            s = (if (local) "http://" else "https://") + s
        }
        val uri = try { URI(s) } catch (_: Exception) { return null }
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host ?: return null
        val port = if (uri.port > 0) ":${uri.port}" else ""
        val path = (uri.rawPath ?: "").trimEnd('/')
        return "$scheme://$host$port$path"
    }
}
