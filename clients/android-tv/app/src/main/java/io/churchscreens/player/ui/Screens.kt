package io.churchscreens.player.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.churchscreens.player.BuildConfig
import io.churchscreens.player.core.PlayerEngine
import kotlinx.coroutines.launch

@Composable
private fun Backdrop(top: Boolean = false, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(Brand.Pine900).padding(horizontal = 96.dp, vertical = if (top) 24.dp else 56.dp), contentAlignment = if (top) Alignment.TopCenter else Alignment.Center) { content() }
}

@Composable
fun SetupScreen(engine: PlayerEngine) {
    var address by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    // Always start in the box, however the screen was reached (first launch, or "Change server").
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }

    fun submit() {
        if (busy) return
        busy = true; error = null
        scope.launch { error = engine.setServer(address); busy = false }
    }

    // Laid out from the top, with the hint above the field: the on-screen keyboard covers the lower half of a TV.
    Backdrop(top = true) {
        Column(Modifier.width(820.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Mark(52.dp)
            Spacer(Modifier.height(14.dp))
            Text("Set up ChurchScreens", color = Color.White, fontSize = 36.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            Text("Enter the address of your ChurchScreens server.", color = Color.White.copy(alpha = 0.75f), fontSize = 22.sp, textAlign = TextAlign.Center)
            Spacer(Modifier.height(10.dp))
            Text(
                error ?: "A web address, or a number like 192.168.1.20:8080 for a server on your network.",
                color = if (error != null) Color(0xFFFF9C90) else Color.White.copy(alpha = 0.55f), fontSize = 18.sp, textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(14.dp))
            OutlinedTextField(
                value = address, onValueChange = { address = it; error = null },
                singleLine = true, modifier = Modifier.fillMaxWidth().focusRequester(focus),
                placeholder = { Text("screens.example.org", fontSize = 24.sp, color = Color.White.copy(alpha = 0.4f)) },
                textStyle = androidx.compose.ui.text.TextStyle(fontSize = 26.sp, color = Color.White, fontFamily = FontFamily.Monospace),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { submit() }),
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Brand.Candle, unfocusedBorderColor = Color.White.copy(alpha = 0.3f), cursorColor = Brand.Candle),
            )
            Spacer(Modifier.height(24.dp))
            TvButton(if (busy) "Checking…" else "Continue", { submit() }, primary = true)
        }
    }
}

@Composable
fun PairingScreen(code: String?, server: String, error: String?, engine: PlayerEngine) {
    Backdrop {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Mark(60.dp)
            Spacer(Modifier.height(14.dp))
            Text("Pair this screen", color = Color.White, fontSize = 38.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                code ?: "······", color = Brand.Candle, fontSize = 112.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace, letterSpacing = 8.sp,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                error ?: "In ChurchScreens, open Screens → Pair a screen and enter this code.",
                color = if (error != null) Color(0xFFFF9C90) else Color.White.copy(alpha = 0.85f), fontSize = 22.sp, textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            TvButton("Change server", { engine.changeServer() })
            Spacer(Modifier.height(14.dp))
            Text(server, color = Color.White.copy(alpha = 0.5f), fontSize = 18.sp, fontFamily = FontFamily.Monospace)
        }
    }
}

@Composable
fun MessageScreen(title: String, detail: String? = null, action: Pair<String, () -> Unit>? = null) {
    Backdrop {
        Column(Modifier.width(900.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Mark(80.dp)
            Spacer(Modifier.height(24.dp))
            Text(title, color = Color.White, fontSize = 40.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            if (detail != null) {
                Spacer(Modifier.height(12.dp))
                Text(detail, color = Color.White.copy(alpha = 0.75f), fontSize = 22.sp, textAlign = TextAlign.Center)
            }
            if (action != null) {
                Spacer(Modifier.height(32.dp))
                TvButton(action.first, action.second)
            }
        }
    }
}

/** Shown over the playing slides when someone presses OK on the remote. Gives an admin what they need standing at the TV. */
@Composable
fun InfoPanel(engine: PlayerEngine, onClose: () -> Unit, onExit: () -> Unit) {
    val manifest by engine.manifest.collectAsState()
    val online by engine.online.collectAsState()
    val downloading by engine.downloading.collectAsState()
    val playing by engine.nowPlayingFlow.collectAsState()
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { first.requestFocus() }
    val s = manifest?.screen

    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.CenterEnd) {
        Column(
            Modifier.padding(32.dp).width(520.dp).background(Brand.Pine900.copy(alpha = 0.96f), RoundedCornerShape(20.dp)).padding(26.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Mark(40.dp); Spacer(Modifier.width(14.dp))
                Column {
                    Text(s?.name ?: "ChurchScreens", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                    s?.orgName?.let { Text(it, color = Color.White.copy(alpha = 0.6f), fontSize = 16.sp) }
                }
            }
            Spacer(Modifier.height(14.dp))
            Fact("Status", if (online) "Online" else "Offline, playing saved schedule", if (online) Brand.Live else Brand.Offline)
            Fact("Server", engine.serverUrl ?: "")
            Fact("Now playing", playing?.title ?: "Nothing scheduled")
            Fact("Saved media", formatBytes(engine.cache.usedBytes) + if (downloading > 0) " (downloading $downloading)" else "")
            Fact("Version", BuildConfig.VERSION_NAME)
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TvButton("Close", onClose, Modifier.focusRequester(first), primary = true, compact = true)
                TvButton("Sync now", { engine.syncNow(); onClose() }, compact = true)
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TvButton("Unpair", { engine.unpair(); onClose() }, compact = true)
                TvButton("Exit app", onExit, compact = true)
            }
        }
    }
}

private fun formatBytes(b: Long): String = when {
    b >= 1_000_000_000 -> "%.1f GB".format(b / 1e9)
    b >= 1_000_000 -> "%.1f MB".format(b / 1e6)
    b >= 1_000 -> "%d KB".format(b / 1000)
    else -> "$b B"
}

@Composable
private fun Fact(label: String, value: String, color: Color = Color.White) {
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Text(label, color = Color.White.copy(alpha = 0.55f), fontSize = 17.sp, modifier = Modifier.width(140.dp))
        Text(value, color = color, fontSize = 17.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
    }
}

/** Overlay for the "Identify" command: the screen's name on a candle-coloured card. */
@Composable
fun IdentifyOverlay(name: String) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Box(
            Modifier.fillMaxWidth(0.76f).background(Brand.Candle, RoundedCornerShape(36.dp)).padding(vertical = 72.dp, horizontal = 48.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("THIS SCREEN IS", color = Brand.Ink.copy(alpha = 0.7f), fontSize = 30.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 4.sp)
                Spacer(Modifier.height(10.dp))
                Text(name, color = Brand.Ink, fontSize = 110.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 2)
            }
        }
    }
}
