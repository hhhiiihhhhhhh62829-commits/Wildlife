package com.example.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DirectionsRun
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Air
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Eco
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Landscape
import androidx.compose.material.icons.filled.NightsStay
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Pets
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.WaterDrop
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material.icons.filled.WbTwilight
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.ElderAmber
import com.example.ui.theme.ElderEmerald
import com.example.ui.theme.ElderForestDeep
import com.example.ui.theme.ElderGold
import com.example.ui.theme.ElderMoonBlue
import com.example.ui.theme.ElderMutedSage
import com.example.ui.theme.ElderObsidian
import com.example.ui.theme.ElderParchment
import com.example.ui.theme.ElderSlateGlass
import com.example.ui.theme.ElderTwilightViolet
import kotlin.math.hypot
import kotlin.math.roundToInt

@Composable
fun ElderwildHud(
    state: ElderwildUiState,
    onSelectTimeOfDay: (TimeOfDay) -> Unit,
    onSelectGraphicsQuality: (GraphicsQuality) -> Unit,
    onJoystickMove: (Float, Float) -> Unit,
    onToggleSprint: () -> Unit,
    onJump: () -> Unit,
    onHarvest: () -> Unit,
    onAttack: () -> Unit,
    onToggleCamera: () -> Unit,
    onToggleMute: () -> Unit,
    onResume: () -> Unit,
    onExit: () -> Unit,
    onRetryLoad: () -> Unit,
    onDismissHint: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(modifier = modifier.fillMaxSize()) {
        // Subtle crimson edge flash when taking damage
        AnimatedVisibility(
            visible = state.hitFlash,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.radialGradient(
                            colors = listOf(Color.Transparent, Color(0x66D62828)),
                        ),
                    ),
            )
        }

        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
        val isCompactWidth = maxWidth < 560.dp
        val compactTimeBar = maxWidth < 860.dp

        // Top Bar: Biome Telemetry (left) + Top Compass Bar (center) + Time-of-Day & Mute (right)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BiomeTelemetryPill(state = state)
                if (!isCompactWidth) {
                    ShardCounterPill(state = state)
                }
            }

            if (!isCompactWidth) {
                TopCompassBar(
                    state = state,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                HudIconButton(
                    icon = if (state.isMuted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                    contentDescription = stringResource(R.string.action_mute_audio),
                    isActive = !state.isMuted,
                    onClick = onToggleMute,
                    testTag = "mute_button",
                )
                TimeOfDaySwitcher(
                    selected = state.selectedTimeOfDay,
                    onSelect = onSelectTimeOfDay,
                    compact = compactTimeBar,
                )
            }
        }

        if (isCompactWidth) {
            TopCompassBar(
                state = state,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 56.dp),
            )
        }

        // Curved Stamina Arc beside the player (appears when sprinting, climbing, gliding, buffed, or stamina < 98%)
        val showStaminaArc =
            state.stamina < 98 ||
                state.isSprinting ||
                state.isClimbing ||
                state.isGliding ||
                state.buffRemainingSec > 0
        AnimatedVisibility(
            visible = state.isWorldReady && showStaminaArc,
            enter = fadeIn() + scaleIn(initialScale = 0.85f),
            exit = fadeOut() + scaleOut(targetScale = 0.85f),
            modifier = Modifier
                .align(Alignment.Center)
                .offset(x = 84.dp, y = (-12).dp),
        ) {
            CurvedStaminaArc(
                stamina = state.stamina,
                buffRemainingSec = state.buffRemainingSec,
            )
        }

        // Target / Nearby Creature Pill (shows Peaceful / Neutral / Provoked / Hostile & HP)
        AnimatedVisibility(
            visible = state.isWorldReady && state.targetMobName.isNotEmpty() && !state.showShardToast && !state.showForageToast && !state.showMobToast,
            enter = fadeIn() + scaleIn(initialScale = 0.92f),
            exit = fadeOut() + scaleOut(targetScale = 0.92f),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = if (isCompactWidth) 102.dp else 46.dp),
        ) {
            TargetMobPill(state = state)
        }

        // Center-Top Shard, Forage, or Mob Defeated Celebration Toast
        AnimatedVisibility(
            visible = state.showShardToast || state.showForageToast || state.showMobToast,
            enter = fadeIn() + scaleIn(initialScale = 0.85f),
            exit = fadeOut() + scaleOut(targetScale = 0.9f),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = if (isCompactWidth) 114.dp else 64.dp),
        ) {
            val toastText = when {
                state.showMobToast -> stringResource(R.string.mob_defeated_toast, state.defeatedMobName)
                state.showForageToast -> "${state.forageToastLabel} • ${stringResource(R.string.forage_buff_suffix)}"
                else -> stringResource(R.string.shard_collected_toast)
            }
            Surface(
                color = ElderForestDeep.copy(alpha = 0.92f),
                shape = RoundedCornerShape(24.dp),
                border = BorderStroke(1.2.dp, ElderGold),
                shadowElevation = 8.dp,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = when {
                            state.showMobToast -> Icons.Filled.Bolt
                            state.showForageToast -> Icons.Filled.Eco
                            else -> Icons.Filled.AutoAwesome
                        },
                        contentDescription = null,
                        tint = ElderGold,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = toastText,
                        style = MaterialTheme.typography.titleMedium,
                        color = ElderParchment,
                    )
                }
            }
        }

        // Bottom Controls Hint Banner
        AnimatedVisibility(
            visible = state.isWorldReady && state.showControlsHint,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 20.dp),
        ) {
            Surface(
                color = ElderSlateGlass,
                shape = RoundedCornerShape(20.dp),
                border = BorderStroke(1.dp, ElderGold.copy(alpha = 0.35f)),
                modifier = Modifier
                    .clickable(onClick = onDismissHint)
                    .testTag("controls_hint_pill"),
            ) {
                Text(
                    text = stringResource(R.string.controls_hint),
                    style = MaterialTheme.typography.bodyMedium,
                    color = ElderParchment,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }

        // Bottom-Left: Responsive Multitouch Virtual Analog Joystick
        VirtualJoystick(
            onMove = onJoystickMove,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(bottom = 8.dp),
        )

        // Bottom-Right: Contextual Harvest Prompt, POV Camera, Sprint/Climb, Harvest/Eat & Jump/Glide Cluster
        Column(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(bottom = 8.dp),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            AnimatedVisibility(
                visible = state.nearbyHarvestLabel.isNotEmpty(),
                enter = fadeIn() + scaleIn(initialScale = 0.9f),
                exit = fadeOut() + scaleOut(targetScale = 0.9f),
            ) {
                Surface(
                    onClick = onHarvest,
                    color = ElderForestDeep.copy(alpha = 0.92f),
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(1.dp, ElderGold),
                    modifier = Modifier
                        .minimumInteractiveComponentSize()
                        .testTag("harvest_prompt_pill"),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Eco,
                            contentDescription = null,
                            tint = ElderGold,
                            modifier = Modifier.size(16.dp),
                        )
                        Text(
                            text = state.nearbyHarvestLabel,
                            style = MaterialTheme.typography.labelMedium,
                            color = ElderParchment,
                        )
                    }
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                HudIconButton(
                    icon = if (state.isFirstPerson) Icons.Filled.Visibility else Icons.Filled.Person,
                    contentDescription = stringResource(R.string.action_camera_pov),
                    isActive = state.isFirstPerson,
                    onClick = onToggleCamera,
                    testTag = "camera_toggle_button",
                )
                HudIconButton(
                    icon = Icons.AutoMirrored.Filled.DirectionsRun,
                    contentDescription = stringResource(R.string.action_sprint),
                    isActive = state.isSprinting || state.isClimbing,
                    onClick = onToggleSprint,
                    testTag = "sprint_button",
                )
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Runic Blade Attack Button
                Surface(
                    onClick = onAttack,
                    shape = CircleShape,
                    color = Color(0xFF471B1E).copy(alpha = 0.92f),
                    border = BorderStroke(1.4.dp, ElderAmber.copy(alpha = 0.85f)),
                    shadowElevation = 5.dp,
                    modifier = Modifier
                        .size(56.dp)
                        .testTag("attack_button"),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Filled.Bolt,
                            contentDescription = stringResource(R.string.action_attack),
                            tint = ElderGold,
                            modifier = Modifier.size(25.dp),
                        )
                    }
                }

                // Harvest / Eat Fruit Button
                Surface(
                    onClick = onHarvest,
                    shape = CircleShape,
                    color = if (state.nearbyHarvestLabel.isNotEmpty()) {
                        ElderEmerald.copy(alpha = 0.94f)
                    } else {
                        ElderSlateGlass
                    },
                    border = BorderStroke(
                        width = 1.4.dp,
                        color = if (state.nearbyHarvestLabel.isNotEmpty()) ElderGold else ElderGold.copy(alpha = 0.45f),
                    ),
                    shadowElevation = 5.dp,
                    modifier = Modifier
                        .size(56.dp)
                        .testTag("harvest_button"),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Filled.Eco,
                            contentDescription = stringResource(R.string.action_harvest),
                            tint = if (state.nearbyHarvestLabel.isNotEmpty()) ElderGold else ElderParchment,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                // Primary Jump / Wind Glider Button
                Surface(
                    onClick = onJump,
                    shape = CircleShape,
                    color = if (state.isGliding) ElderEmerald.copy(alpha = 0.92f) else ElderForestDeep.copy(alpha = 0.88f),
                    border = BorderStroke(1.5.dp, ElderGold.copy(alpha = 0.85f)),
                    shadowElevation = 6.dp,
                    modifier = Modifier
                        .size(64.dp)
                        .testTag("jump_button"),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (state.isGliding) Icons.Filled.Air else Icons.Filled.ArrowUpward,
                            contentDescription = stringResource(R.string.action_jump),
                            tint = ElderGold,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                }
            }
        }

        // Android Back-Button Pause / Exit Overlay
        AnimatedVisibility(
            visible = state.isPaused,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(ElderObsidian.copy(alpha = 0.72f))
                    .clickable(enabled = false, onClick = {}),
                contentAlignment = Alignment.Center,
            ) {
                Surface(
                    color = ElderForestDeep.copy(alpha = 0.96f),
                    shape = RoundedCornerShape(24.dp),
                    border = BorderStroke(1.2.dp, ElderGold.copy(alpha = 0.65f)),
                    shadowElevation = 12.dp,
                    modifier = Modifier.testTag("pause_dialog"),
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 32.dp, vertical = 24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Image(
                            painter = painterResource(R.drawable.elderwild_app_icon_1797172206389),
                            contentDescription = stringResource(R.string.cd_game_logo),
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(64.dp)
                                .clip(RoundedCornerShape(18.dp))
                                .border(1.4.dp, ElderGold.copy(alpha = 0.85f), RoundedCornerShape(18.dp)),
                        )
                        Text(
                            text = stringResource(R.string.pause_title),
                            style = MaterialTheme.typography.titleLarge,
                            color = ElderGold,
                        )
                        Text(
                            text = stringResource(R.string.pause_subtitle),
                            style = MaterialTheme.typography.bodyMedium,
                            color = ElderMutedSage,
                        )
                        // Graphics Quality Selector for Smooth / Auto / AAA High
                        Text(
                            text = stringResource(R.string.graphics_quality_label),
                            style = MaterialTheme.typography.labelMedium,
                            color = ElderParchment,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            GraphicsQuality.entries.forEach { q ->
                                val selected = state.graphicsQuality == q
                                val labelRes = when (q) {
                                    GraphicsQuality.AUTO -> R.string.quality_auto
                                    GraphicsQuality.HIGH -> R.string.quality_high
                                    GraphicsQuality.SMOOTH -> R.string.quality_smooth
                                }
                                Surface(
                                    onClick = { onSelectGraphicsQuality(q) },
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (selected) ElderEmerald.copy(alpha = 0.9f) else ElderSlateGlass,
                                    border = BorderStroke(1.dp, if (selected) ElderGold else ElderGold.copy(alpha = 0.35f)),
                                    modifier = Modifier
                                        .minimumInteractiveComponentSize()
                                        .testTag("quality_${q.id}"),
                                ) {
                                    Text(
                                        text = stringResource(labelRes),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (selected) ElderGold else ElderParchment,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                    )
                                }
                            }
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            OutlinedButton(
                                onClick = onExit,
                                border = BorderStroke(1.dp, ElderGold.copy(alpha = 0.5f)),
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("exit_game_button"),
                            ) {
                                Text(text = stringResource(R.string.action_exit), color = ElderParchment)
                            }
                            Button(
                                onClick = onResume,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = ElderGold,
                                    contentColor = ElderObsidian,
                                ),
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("resume_game_button"),
                            ) {
                                Text(text = stringResource(R.string.action_resume), fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }

        }

        // Initial World Awakening Overlay (full-bleed splash banner + crest + progress/retry)
        AnimatedVisibility(
            visible = !state.isWorldReady,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    painter = painterResource(R.drawable.img_elderwild_banner_1797172207692),
                    contentDescription = stringResource(R.string.cd_splash_art),
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                colors = listOf(
                                    ElderObsidian.copy(alpha = 0.58f),
                                    ElderForestDeep.copy(alpha = 0.72f),
                                    ElderObsidian.copy(alpha = 0.90f),
                                ),
                            ),
                        ),
                )
                Column(
                    modifier = Modifier
                        .windowInsetsPadding(WindowInsets.safeDrawing)
                        .padding(horizontal = 24.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Image(
                        painter = painterResource(R.drawable.elderwild_app_icon_1797172206389),
                        contentDescription = stringResource(R.string.cd_game_logo),
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(88.dp)
                            .clip(RoundedCornerShape(24.dp))
                            .border(1.8.dp, ElderGold, RoundedCornerShape(24.dp)),
                    )
                    Text(
                        text = stringResource(R.string.app_name),
                        style = MaterialTheme.typography.displaySmall,
                        fontWeight = FontWeight.Bold,
                        color = ElderGold,
                    )
                    Text(
                        text = stringResource(R.string.world_subtitle),
                        style = MaterialTheme.typography.labelMedium,
                        color = ElderParchment.copy(alpha = 0.85f),
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    if (state.engineError != null) {
                        Surface(
                            color = ElderObsidian.copy(alpha = 0.84f),
                            shape = RoundedCornerShape(20.dp),
                            border = BorderStroke(1.dp, ElderAmber.copy(alpha = 0.75f)),
                            modifier = Modifier.testTag("engine_error_card"),
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 24.dp, vertical = 16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    text = stringResource(R.string.loading_error_title),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = ElderAmber,
                                )
                                Text(
                                    text = state.engineError,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ElderParchment.copy(alpha = 0.9f),
                                    textAlign = TextAlign.Center,
                                )
                                Button(
                                    onClick = onRetryLoad,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = ElderGold,
                                        contentColor = ElderObsidian,
                                    ),
                                    modifier = Modifier
                                        .minimumInteractiveComponentSize()
                                        .testTag("retry_load_button"),
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Refresh,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = stringResource(R.string.action_retry),
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                        }
                    } else {
                        val progressFraction = (state.loadingProgress / 100f).coerceIn(0f, 1f)
                        LinearProgressIndicator(
                            progress = { progressFraction },
                            color = ElderGold,
                            trackColor = ElderObsidian.copy(alpha = 0.72f),
                            modifier = Modifier
                                .width(260.dp)
                                .height(6.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .testTag("loading_progress_bar"),
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                text = state.loadingStage.ifEmpty { stringResource(R.string.loading_realm) },
                                style = MaterialTheme.typography.bodyMedium,
                                color = ElderParchment.copy(alpha = 0.9f),
                            )
                            Text(
                                text = "${state.loadingProgress}%",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = ElderGold,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopCompassBar(
    state: ElderwildUiState,
    modifier: Modifier = Modifier,
) {
    val cdCompass = stringResource(R.string.cd_compass_bar)
    val tapeWidthDp = 240.dp
    val density = LocalDensity.current
    val halfPx = with(density) { (tapeWidthDp * 0.5f).toPx() }
    val fovHalfDeg = 75f

    fun signedDeltaDeg(bearing: Int): Float {
        var d = ((bearing - state.headingDeg) % 360 + 540) % 360 - 180
        return d.toFloat()
    }

    Surface(
        color = ElderSlateGlass,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, ElderGold.copy(alpha = 0.35f)),
        modifier = modifier
            .width(tapeWidthDp)
            .height(38.dp)
            .semantics { contentDescription = cdCompass }
            .testTag("top_compass_bar"),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(18.dp)),
            contentAlignment = Alignment.Center,
        ) {
            // Cardinal markers (N, NE, E, SE, S, SW, W, NW)
            val cardinals = listOf(
                0 to "N",
                45 to "NE",
                90 to "E",
                135 to "SE",
                180 to "S",
                225 to "SW",
                270 to "W",
                315 to "NW",
            )
            cardinals.forEach { (deg, label) ->
                val delta = signedDeltaDeg(deg)
                if (kotlin.math.abs(delta) <= fovHalfDeg) {
                    val xOffsetPx = (delta / fovHalfDeg) * (halfPx - 16f)
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (label.length == 1) FontWeight.Bold else FontWeight.Medium,
                        color = if (label == "N") ElderGold else ElderParchment.copy(alpha = 0.78f),
                        modifier = Modifier.offset { IntOffset(xOffsetPx.roundToInt(), 0) },
                    )
                }
            }

            // World Beacon Icons: Pond, Peak, Herd, Sunshard
            val beacons = listOf(
                Triple(state.nearestPondBearing, Icons.Filled.WaterDrop, ElderMoonBlue),
                Triple(state.nearestPeakBearing, Icons.Filled.Landscape, ElderParchment),
                Triple(state.nearestHerdBearing, Icons.Filled.Pets, ElderAmber),
                Triple(state.nearestShardBearing, Icons.Filled.AutoAwesome, ElderGold),
            )
            beacons.forEach { (bearing, icon, tint) ->
                if (bearing >= 0) {
                    val delta = signedDeltaDeg(bearing).coerceIn(-fovHalfDeg, fovHalfDeg)
                    val xOffsetPx = (delta / fovHalfDeg) * (halfPx - 14f)
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = tint,
                        modifier = Modifier
                            .size(13.dp)
                            .offset { IntOffset(xOffsetPx.roundToInt(), 9) },
                    )
                }
            }

            // Center Heading Pip
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .size(width = 2.dp, height = 6.dp)
                    .background(ElderGold),
            )
        }
    }
}

@Composable
private fun CurvedStaminaArc(
    stamina: Int,
    buffRemainingSec: Int,
    modifier: Modifier = Modifier,
) {
    val staminaCd = stringResource(R.string.cd_stamina_bar)
    val frac by animateFloatAsState(
        targetValue = (stamina / 100f).coerceIn(0f, 1f),
        label = "curvedStamina",
    )
    val isBuffed = buffRemainingSec > 0

    Box(
        modifier = modifier
            .size(66.dp)
            .semantics { contentDescription = staminaCd }
            .testTag("curved_stamina_arc"),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokeW = 6.dp.toPx()
            val pad = strokeW
            val arcSize = Size(size.width - pad * 2, size.height - pad * 2)
            val topLeft = Offset(pad, pad)

            // Background curved track (-65° to +65° along right arc)
            drawArc(
                color = ElderObsidian.copy(alpha = 0.68f),
                startAngle = -68f,
                sweepAngle = 136f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeW + 2.dp.toPx(), cap = StrokeCap.Round),
            )

            // Active Stamina Fill Arc
            val fillColor = when {
                isBuffed -> ElderGold
                stamina < 25 -> ElderAmber
                else -> Color(0xFF56C271)
            }
            drawArc(
                color = fillColor,
                startAngle = 68f - 136f * frac,
                sweepAngle = 136f * frac,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeW, cap = StrokeCap.Round),
            )
        }

        if (isBuffed) {
            Text(
                text = stringResource(R.string.status_golden_buff, buffRemainingSec),
                style = MaterialTheme.typography.labelSmall,
                color = ElderGold,
                modifier = Modifier.offset(y = 32.dp),
            )
        }
    }
}

@Composable
private fun BiomeTelemetryPill(
    state: ElderwildUiState,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = ElderSlateGlass,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, ElderGold.copy(alpha = 0.35f)),
        modifier = modifier.testTag("biome_telemetry_pill"),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                imageVector = Icons.Filled.Explore,
                contentDescription = null,
                tint = ElderGold,
                modifier = Modifier.size(18.dp),
            )
            Column {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = state.biomeName,
                        style = MaterialTheme.typography.titleMedium,
                        color = ElderParchment,
                    )
                    if (state.isClimbing || state.isGliding || state.isSwimming || state.isInWater) {
                        val badgeColor = when {
                            state.isGliding -> ElderGold
                            state.isClimbing -> ElderAmber
                            else -> ElderMoonBlue
                        }
                        val badgeRes = when {
                            state.isGliding -> R.string.status_gliding
                            state.isClimbing -> R.string.status_climbing
                            state.isSwimming -> R.string.status_swimming
                            else -> R.string.status_wading
                        }
                        Surface(
                            color = badgeColor.copy(alpha = 0.22f),
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(0.8.dp, badgeColor.copy(alpha = 0.65f)),
                        ) {
                            Text(
                                text = stringResource(badgeRes),
                                style = MaterialTheme.typography.labelSmall,
                                color = badgeColor,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                    }
                }
                Text(
                    text = "${state.posX}m, ${state.posZ}m • ${state.elevation.toInt()}m alt • ${state.fps} FPS",
                    style = MaterialTheme.typography.labelSmall,
                    color = ElderMutedSage,
                )
                // Compact Explorer Health Bar
                Spacer(modifier = Modifier.height(3.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = Icons.Filled.Favorite,
                        contentDescription = stringResource(R.string.cd_health_bar),
                        tint = Color(0xFFE05252),
                        modifier = Modifier.size(11.dp),
                    )
                    val hpFrac = (state.hp.toFloat() / state.maxHp.coerceAtLeast(1)).coerceIn(0f, 1f)
                    Box(
                        modifier = Modifier
                            .width(96.dp)
                            .height(5.dp)
                            .clip(RoundedCornerShape(3.dp))
                            .background(ElderObsidian.copy(alpha = 0.8f)),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(hpFrac)
                                .height(5.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(
                                    if (hpFrac > 0.35f) Color(0xFF47C76F) else Color(0xFFE05252),
                                ),
                        )
                    }
                    Text(
                        text = "${state.hp}",
                        style = MaterialTheme.typography.labelSmall,
                        color = ElderParchment.copy(alpha = 0.85f),
                    )
                }
            }
        }
    }
}

@Composable
private fun TargetMobPill(
    state: ElderwildUiState,
    modifier: Modifier = Modifier,
) {
    val (tierLabelRes, tierColor) = when (state.targetMobTier) {
        "hostile" -> R.string.mob_tier_hostile to Color(0xFFE65353)
        "provoked" -> R.string.mob_tier_provoked to ElderAmber
        "neutral" -> R.string.mob_tier_neutral to ElderGold
        else -> R.string.mob_tier_passive to Color(0xFF56C271)
    }
    val hpFrac = (state.targetMobHp.toFloat() / state.targetMobMaxHp.coerceAtLeast(1)).coerceIn(0f, 1f)

    Surface(
        color = ElderSlateGlass,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, tierColor.copy(alpha = 0.65f)),
        modifier = modifier.testTag("target_mob_pill"),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = state.targetMobName,
                    style = MaterialTheme.typography.labelMedium,
                    color = ElderParchment,
                    fontWeight = FontWeight.SemiBold,
                )
                Surface(
                    color = tierColor.copy(alpha = 0.22f),
                    shape = RoundedCornerShape(6.dp),
                ) {
                    Text(
                        text = stringResource(tierLabelRes),
                        style = MaterialTheme.typography.labelSmall,
                        color = tierColor,
                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
                Text(
                    text = "${state.targetMobDist}m",
                    style = MaterialTheme.typography.labelSmall,
                    color = ElderMutedSage,
                )
            }
            Spacer(modifier = Modifier.height(3.dp))
            Box(
                modifier = Modifier
                    .width(136.dp)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(ElderObsidian.copy(alpha = 0.85f)),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(hpFrac)
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(tierColor),
                )
            }
        }
    }
}

@Composable
private fun ShardCounterPill(
    state: ElderwildUiState,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = ElderSlateGlass,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, ElderAmber.copy(alpha = 0.45f)),
        modifier = modifier.testTag("shard_counter_pill"),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = Icons.Filled.AutoAwesome,
                contentDescription = stringResource(R.string.cd_compass_shard),
                tint = ElderGold,
                modifier = Modifier.size(15.dp),
            )
            Text(
                text = if (state.nearestShardDist >= 0) {
                    "${state.shardsCollected} • ${state.nearestShardDist}m"
                } else {
                    "${state.shardsCollected}"
                },
                style = MaterialTheme.typography.labelMedium,
                color = ElderParchment,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TimeOfDaySwitcher(
    selected: TimeOfDay,
    onSelect: (TimeOfDay) -> Unit,
    compact: Boolean,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = ElderSlateGlass,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, ElderGold.copy(alpha = 0.3f)),
        modifier = modifier.testTag("time_of_day_switcher"),
    ) {
        FlowRow(
            modifier = Modifier.padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            TimeOfDay.entries.forEach { preset ->
                val isSelected = preset == selected
                val (icon, accentColor, labelRes) = when (preset) {
                    TimeOfDay.GOLDEN_HOUR -> Triple(Icons.Filled.WbTwilight, ElderAmber, R.string.time_golden_hour)
                    TimeOfDay.HIGH_NOON -> Triple(Icons.Filled.WbSunny, ElderGold, R.string.time_high_noon)
                    TimeOfDay.TWILIGHT -> Triple(Icons.Filled.NightsStay, ElderTwilightViolet, R.string.time_twilight)
                    TimeOfDay.MOONLIT_NIGHT -> Triple(Icons.Filled.Bedtime, ElderMoonBlue, R.string.time_moonlit_night)
                }
                val label = stringResource(labelRes)

                Surface(
                    onClick = { onSelect(preset) },
                    shape = RoundedCornerShape(14.dp),
                    color = if (isSelected) accentColor.copy(alpha = 0.22f) else Color.Transparent,
                    border = if (isSelected) BorderStroke(1.dp, accentColor.copy(alpha = 0.85f)) else null,
                    modifier = Modifier
                        .minimumInteractiveComponentSize()
                        .testTag("time_preset_${preset.id}"),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = if (compact) 8.dp else 10.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = label,
                            tint = if (isSelected) accentColor else ElderMutedSage,
                            modifier = Modifier.size(16.dp),
                        )
                        if (!compact || isSelected) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelMedium,
                                color = if (isSelected) ElderParchment else ElderMutedSage,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HudIconButton(
    icon: ImageVector,
    contentDescription: String,
    isActive: Boolean,
    onClick: () -> Unit,
    testTag: String,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (isActive) ElderEmerald.copy(alpha = 0.9f) else ElderSlateGlass,
        border = BorderStroke(
            width = 1.2.dp,
            color = if (isActive) ElderGold else ElderGold.copy(alpha = 0.35f),
        ),
        modifier = Modifier
            .size(48.dp)
            .testTag(testTag),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                tint = if (isActive) ElderGold else ElderParchment,
                modifier = Modifier.size(22.dp),
            )
        }
    }
}

@Composable
private fun VirtualJoystick(
    onMove: (Float, Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    val cdLabel = stringResource(R.string.cd_joystick)
    var knobX by remember { mutableFloatStateOf(0f) }
    var knobY by remember { mutableFloatStateOf(0f) }

    val animX by animateFloatAsState(
        targetValue = knobX,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "joyX",
    )
    val animY by animateFloatAsState(
        targetValue = knobY,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "joyY",
    )

    Box(
        modifier = modifier
            .size(124.dp)
            .clip(CircleShape)
            .background(ElderSlateGlass)
            .border(1.2.dp, ElderGold.copy(alpha = 0.38f), CircleShape)
            .semantics { contentDescription = cdLabel }
            .testTag("virtual_joystick")
            .pointerInput(Unit) {
                val maxRadius = size.width * 0.36f
                val centerX = size.width * 0.5f
                val centerY = size.height * 0.5f

                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    down.consume()

                    fun updateKnob(pos: Offset) {
                        val dx = pos.x - centerX
                        val dy = pos.y - centerY
                        val dist = hypot(dx, dy)
                        if (dist > maxRadius && dist > 0.001f) {
                            knobX = (dx / dist) * maxRadius
                            knobY = (dy / dist) * maxRadius
                        } else {
                            knobX = dx
                            knobY = dy
                        }
                        onMove(
                            (knobX / maxRadius).coerceIn(-1f, 1f),
                            (-knobY / maxRadius).coerceIn(-1f, 1f),
                        )
                    }

                    updateKnob(down.position)

                    while (true) {
                        val event = awaitPointerEvent()
                        val pointer = event.changes.firstOrNull { it.id == down.id }
                        if (pointer == null || !pointer.pressed) {
                            knobX = 0f
                            knobY = 0f
                            onMove(0f, 0f)
                            break
                        }
                        pointer.consume()
                        updateKnob(pointer.position)
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val center = Offset(size.width / 2f, size.height / 2f)
            drawCircle(
                color = ElderGold.copy(alpha = 0.16f),
                radius = size.minDimension * 0.34f,
                center = center,
                style = Stroke(width = 2f),
            )
            val thumbCenter = Offset(center.x + animX, center.y + animY)
            drawCircle(
                color = ElderGold.copy(alpha = 0.30f),
                radius = 24.dp.toPx(),
                center = thumbCenter,
            )
            drawCircle(
                color = ElderGold,
                radius = 18.dp.toPx(),
                center = thumbCenter,
            )
        }
    }
}
