package io.churchscreens.player

import android.app.Application
import io.churchscreens.player.core.Capabilities
import io.churchscreens.player.core.PlayerEngine

class PlayerApp : Application() {
    /** One engine for the whole process, so sync and the push socket keep going when the Activity is recreated. */
    val engine: PlayerEngine by lazy { PlayerEngine(this, Capabilities.detect(this)) }
}
