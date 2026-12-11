package app.ytlite.mobile

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver

val Violet = Color(0xFF8B5CF6)                    // the logo colour, as on desktop
val Accents = listOf("Red" to 0xFFFF3E55L, "Violet" to 0xFF8B5CF6L, "Blue" to 0xFF3B82F6L, "Green" to 0xFF22C55EL, "Orange" to 0xFFF59E0BL)

/** Same palette as the desktop app: flat neutral surfaces, one accent colour, light and dark follow the system. */
@Composable
fun YtTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val acc = Color(Store.accent.value)
    val bg = if (dark) Color(0xFF0E0E10) else Color(0xFFFAFAFA)
    val tint = acc.copy(alpha = 0.16f).compositeOver(bg)
    val scheme = if (dark) darkColorScheme(
        primary = acc, onPrimary = Color.White, background = bg, surface = bg, onBackground = Color(0xFFF2F2F4), onSurface = Color(0xFFF2F2F4),
        surfaceVariant = Color(0xFF1F1F23), onSurfaceVariant = Color(0xFF9B9BA5), surfaceContainer = Color(0xFF17171A), surfaceContainerHigh = Color(0xFF1F1F23),
        secondaryContainer = tint, onSecondaryContainer = acc, primaryContainer = tint, onPrimaryContainer = acc,
        outlineVariant = Color(0x17FFFFFF), outline = Color(0x33FFFFFF), inverseSurface = Color(0xFFF2F2F4), inverseOnSurface = Color(0xFF0E0E10)
    ) else lightColorScheme(
        primary = acc, onPrimary = Color.White, background = bg, surface = bg, onBackground = Color(0xFF16161A), onSurface = Color(0xFF16161A),
        surfaceVariant = Color(0xFFF0F0F2), onSurfaceVariant = Color(0xFF66666F), surfaceContainer = Color.White, surfaceContainerHigh = Color(0xFFF0F0F2),
        secondaryContainer = tint, onSecondaryContainer = acc, primaryContainer = tint, onPrimaryContainer = acc,
        outlineVariant = Color(0x1A000000), outline = Color(0x33000000), inverseSurface = Color(0xFF16161A), inverseOnSurface = Color(0xFFFAFAFA)
    )
    MaterialTheme(colorScheme = scheme, content = content)
}
