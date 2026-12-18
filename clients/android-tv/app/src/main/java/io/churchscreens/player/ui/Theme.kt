package io.churchscreens.player.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The ChurchScreens palette, shared with the Mac player and the web admin. */
object Brand {
    val Pine900 = Color(0xFF0C201B)
    val Pine = Color(0xFF0C3C30)
    val Pine700 = Color(0xFF124D3D)
    val PineLight = Color(0xFF1C6B55)
    val Candle = Color(0xFFE9A23B)
    val Ink = Color(0xFF1A1405)
    val Live = Color(0xFF2E9E66)
    val Offline = Color(0xFFC74538)
}

/** The mark: an arch with a candle-lit inner arch. */
@Composable
fun Mark(size: Dp = 96.dp) {
    Canvas(Modifier.size(width = size * 0.8f, height = size)) {
        fun arch(x: Float, y: Float, w: Float, h: Float, color: Color) {
            val r = w / 2
            val p = Path().apply {
                moveTo(x, y + h); lineTo(x, y + r)
                arcTo(androidx.compose.ui.geometry.Rect(Offset(x, y), Size(w, w)), 180f, 180f, false)
                lineTo(x + w, y + h); close()
            }
            drawPath(p, color)
        }
        arch(0f, 0f, this.size.width, this.size.height, Brand.PineLight)
        val iw = this.size.width * 0.5f; val ih = this.size.height * 0.62f
        arch((this.size.width - iw) / 2, this.size.height - ih, iw, ih, Brand.Candle)
    }
}

/** A button that shows clearly which one the remote's D-pad is on. */
@Composable
fun TvButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, primary: Boolean = false, compact: Boolean = false) {
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(14.dp)
    Box(
        modifier
            .onFocusChanged { focused = it.isFocused }
            .clip(shape)
            .background(if (primary) Brand.Candle else Color.White.copy(alpha = 0.10f))
            .border(if (focused) 4.dp else 0.dp, if (primary) Color.White else Brand.Candle, shape)
            .clickable(onClick = onClick)
            .padding(horizontal = if (compact) 22.dp else 32.dp, vertical = if (compact) 11.dp else 16.dp),
    ) {
        Text(text, color = if (primary) Brand.Ink else Color.White, fontSize = if (compact) 17.sp else 20.sp, fontWeight = FontWeight.SemiBold)
    }
}
