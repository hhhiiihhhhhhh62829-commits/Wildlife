package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.ui.ElderwildEngineController
import com.example.ui.ElderwildHud
import com.example.ui.ElderwildViewModel
import com.example.ui.ElderwildWebView
import com.example.ui.theme.ElderwildTheme

class MainActivity : ComponentActivity() {

    private val viewModel: ElderwildViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            ElderwildTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                val engineController = remember { ElderwildEngineController() }

                BackHandler {
                    val nextPaused = !state.isPaused
                    viewModel.setPaused(nextPaused)
                    engineController.setPaused(nextPaused)
                }

                Box(modifier = Modifier.fillMaxSize()) {
                    ElderwildWebView(
                        controller = engineController,
                        onWorldReady = viewModel::onWorldReady,
                        onLoadProgress = viewModel::onLoadProgress,
                        onEngineError = viewModel::onEngineError,
                        onTelemetry = viewModel::onTelemetryJson,
                        onShardCollected = viewModel::onShardCollected,
                        onFruitForaged = viewModel::onFruitForaged,
                        onMobDefeated = viewModel::onMobDefeated,
                        modifier = Modifier.fillMaxSize(),
                    )

                    ElderwildHud(
                        state = state,
                        onSelectTimeOfDay = { preset ->
                            viewModel.selectTimeOfDay(preset)
                            engineController.setTimeOfDay(preset.id)
                        },
                        onSelectGraphicsQuality = { quality ->
                            viewModel.selectGraphicsQuality(quality)
                            engineController.setGraphicsQuality(quality.id)
                        },
                        onJoystickMove = { nx, ny ->
                            engineController.setJoystickInput(nx, ny)
                        },
                        onToggleSprint = {
                            val nextSprinting = viewModel.toggleSprint()
                            engineController.setSprinting(nextSprinting)
                        },
                        onJump = {
                            engineController.triggerJump()
                        },
                        onHarvest = {
                            engineController.triggerHarvest()
                        },
                        onAttack = {
                            engineController.triggerAttack()
                        },
                        onToggleCamera = {
                            viewModel.toggleFirstPerson()
                            engineController.toggleCameraMode()
                        },
                        onToggleMute = {
                            val nextMuted = viewModel.toggleMute()
                            engineController.setMuted(nextMuted)
                        },
                        onResume = {
                            viewModel.setPaused(false)
                            engineController.setPaused(false)
                        },
                        onExit = {
                            finish()
                        },
                        onRetryLoad = {
                            viewModel.resetForRetry()
                            engineController.reload()
                        },
                        onDismissHint = viewModel::dismissControlsHint,
                    )
                }
            }
        }

        window.decorView.post { applyImmersiveSystemBars() }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveSystemBars()
        }
    }

    private fun applyImmersiveSystemBars() {
        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }
}
