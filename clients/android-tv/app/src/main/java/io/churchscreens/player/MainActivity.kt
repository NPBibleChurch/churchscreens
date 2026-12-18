package io.churchscreens.player

import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import io.churchscreens.player.core.Capabilities
import io.churchscreens.player.core.PlayerEngine
import io.churchscreens.player.core.UiState
import io.churchscreens.player.ui.IdentifyOverlay
import io.churchscreens.player.ui.InfoPanel
import io.churchscreens.player.ui.MessageScreen
import io.churchscreens.player.ui.PairingScreen
import io.churchscreens.player.ui.PlayerScreen
import io.churchscreens.player.ui.SetupScreen
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private val engine: PlayerEngine get() = (application as PlayerApp).engine
    private var panelVisible by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)   // a sign must never sleep
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        engine.ensureStarted()
        val (w, h) = Capabilities.displaySize(this)

        setContent {
            val state by engine.state.collectAsState()
            val identifyUntil by engine.identifyUntil.collectAsState()
            val manifest by engine.manifest.collectAsState()
            var identifying by remember { mutableStateOf(false) }
            LaunchedEffect(identifyUntil) {
                identifying = true
                val left = identifyUntil - System.currentTimeMillis()
                if (left > 0) { delay(left) }
                identifying = false
            }
            LaunchedEffect(panelVisible) { if (panelVisible) { delay(30_000); panelVisible = false } }

            Box(Modifier.fillMaxSize()) {
                when (val s = state) {
                    UiState.Setup -> SetupScreen(engine)
                    UiState.Starting -> MessageScreen("Starting…")
                    is UiState.Pairing -> PairingScreen(s.code, s.server, s.error, engine)
                    UiState.Connecting -> if (manifest == null) MessageScreen("Connecting…") else PlayerScreen(engine, w, h)
                    is UiState.Error -> MessageScreen("Can't reach the server", s.message, "Try again" to { engine.syncNow() })
                    UiState.Running -> PlayerScreen(engine, w, h)
                }
                if (state is UiState.Running) {
                    if (identifying && identifyUntil > 0) IdentifyOverlay(manifest?.screen?.name ?: "")
                    if (panelVisible) {
                        BackHandler { panelVisible = false }
                        InfoPanel(engine, onClose = { panelVisible = false }, onExit = { finishAndRemoveTask() })
                    } else {
                        // A sign shouldn't close by accident when someone bumps Back on the remote.
                        BackHandler { }
                    }
                }
            }
        }
    }

    /** Pressing OK or Menu while a schedule is playing opens the info panel. Otherwise keys go to the focused control. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (engine.state.value is UiState.Running && !panelVisible && event.keyCode in OPEN_PANEL_KEYS) {
            if (event.action == KeyEvent.ACTION_UP) panelVisible = true
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private companion object {
        val OPEN_PANEL_KEYS = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_BUTTON_A)
    }
}
