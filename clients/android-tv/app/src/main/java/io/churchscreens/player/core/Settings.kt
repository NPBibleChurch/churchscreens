package io.churchscreens.player.core

import android.content.Context
import java.io.File
import java.security.SecureRandom

/** Where this player is set up: the server address, the device token and the pairing nonce. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("player", Context.MODE_PRIVATE)
    val manifestFile = File(context.filesDir, "manifest.json")

    var serverUrl: String?
        get() = prefs.getString("server", null)
        set(v) { prefs.edit().apply { if (v == null) remove("server") else putString("server", v) }.apply() }

    var token: String?
        get() = prefs.getString("token", null)
        set(v) { prefs.edit().apply { if (v == null) remove("token") else putString("token", v) }.apply() }

    /** Random value that ties a pairing code to this device. Kept until the code is claimed or expires. */
    fun nonce(): String = prefs.getString("nonce", null) ?: rotateNonce()
    fun rotateNonce(): String {
        val bytes = ByteArray(24).also { SecureRandom().nextBytes(it) }
        val n = bytes.joinToString("") { "%02x".format(it) }
        prefs.edit().putString("nonce", n).apply()
        return n
    }

    /** Forget the pairing but keep the server address, so the screen can be paired again. */
    fun resetPairing() { token = null; rotateNonce(); manifestFile.delete() }
}
