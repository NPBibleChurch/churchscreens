package io.churchscreens.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Opens the player when the TV starts. Newer Android versions limit what can start an app from the background,
 * so this is best-effort: for a screen that must always come back, also set ChurchScreens as the home app.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { context.startActivity(launch) } catch (_: Exception) { /* blocked by the system: the home-app route still works */ }
    }
}
