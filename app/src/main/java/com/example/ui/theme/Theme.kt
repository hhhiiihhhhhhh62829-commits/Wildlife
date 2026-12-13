package com.example.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val ElderwildColorScheme = darkColorScheme(
    primary = ElderGold,
    onPrimary = ElderObsidian,
    primaryContainer = ElderForestDeep,
    onPrimaryContainer = ElderParchment,
    secondary = ElderAmber,
    onSecondary = ElderObsidian,
    secondaryContainer = ElderEmerald,
    onSecondaryContainer = ElderParchment,
    tertiary = ElderMoonBlue,
    background = ElderObsidian,
    onBackground = ElderParchment,
    surface = ElderSlateGlass,
    onSurface = ElderParchment,
    surfaceVariant = ElderForestDeep,
    onSurfaceVariant = ElderMutedSage,
    outline = ElderGold.copy(alpha = 0.35f),
)

@Composable
fun ElderwildTheme(
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = ElderwildColorScheme,
        typography = Typography,
        content = content,
    )
}
