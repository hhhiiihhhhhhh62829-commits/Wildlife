package com.example.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

class ElderwildViewModel : ViewModel() {

    private val _uiState = MutableStateFlow(ElderwildUiState())
    val uiState: StateFlow<ElderwildUiState> = _uiState.asStateFlow()
    private var forageToastJob: Job? = null
    private var mobToastJob: Job? = null

    fun onWorldReady() {
        _uiState.update {
            it.copy(
                isWorldReady = true,
                loadingProgress = 100,
                engineError = null,
            )
        }
        viewModelScope.launch {
            delay(6000)
            _uiState.update { it.copy(showControlsHint = false) }
        }
    }

    fun onLoadProgress(percent: Int, stage: String) {
        _uiState.update {
            it.copy(
                loadingProgress = percent.coerceIn(0, 100),
                loadingStage = stage,
            )
        }
    }

    fun onEngineError(message: String) {
        _uiState.update {
            it.copy(
                engineError = message.ifBlank { "WebGL failed to initialize on this device." },
            )
        }
    }

    fun resetForRetry() {
        _uiState.update {
            it.copy(
                isWorldReady = false,
                loadingProgress = 5,
                loadingStage = "",
                engineError = null,
            )
        }
    }

    fun selectTimeOfDay(timeOfDay: TimeOfDay) {
        _uiState.update { it.copy(selectedTimeOfDay = timeOfDay) }
    }

    fun selectGraphicsQuality(quality: GraphicsQuality) {
        _uiState.update { it.copy(graphicsQuality = quality) }
    }

    fun toggleSprint(): Boolean {
        val next = !_uiState.value.isSprinting
        _uiState.update { it.copy(isSprinting = next) }
        return next
    }

    fun toggleFirstPerson() {
        _uiState.update { it.copy(isFirstPerson = !it.isFirstPerson) }
    }

    fun toggleMute(): Boolean {
        val next = !_uiState.value.isMuted
        _uiState.update { it.copy(isMuted = next) }
        return next
    }

    fun setPaused(paused: Boolean) {
        _uiState.update { it.copy(isPaused = paused) }
    }

    fun dismissControlsHint() {
        _uiState.update { it.copy(showControlsHint = false) }
    }

    fun onShardCollected(count: Int) {
        _uiState.update { it.copy(shardsCollected = count, showShardToast = true) }
        viewModelScope.launch {
            delay(2400)
            _uiState.update { it.copy(showShardToast = false) }
        }
    }

    fun onFruitForaged(label: String, totalForaged: Int) {
        _uiState.update {
            it.copy(
                foragedCount = totalForaged,
                forageToastLabel = label,
                showForageToast = true,
            )
        }
        forageToastJob?.cancel()
        forageToastJob = viewModelScope.launch {
            delay(2500)
            _uiState.update { it.copy(showForageToast = false) }
        }
    }

    fun onMobDefeated(mobName: String) {
        _uiState.update {
            it.copy(
                defeatedMobName = mobName,
                showMobToast = true,
            )
        }
        mobToastJob?.cancel()
        mobToastJob = viewModelScope.launch {
            delay(2200)
            _uiState.update { it.copy(showMobToast = false) }
        }
    }

    fun onTelemetryJson(rawJson: String) {
        runCatching {
            val obj = JSONObject(rawJson)
            val mobObj = obj.optJSONObject("targetMob")
            _uiState.update { current ->
                current.copy(
                    posX = obj.optInt("x", current.posX),
                    elevation = obj.optDouble("y", current.elevation.toDouble()).toFloat(),
                    posZ = obj.optInt("z", current.posZ),
                    headingDeg = obj.optInt("heading", current.headingDeg),
                    biomeName = obj.optString("biome", current.biomeName),
                    activeChunks = obj.optInt("chunks", current.activeChunks),
                    fps = obj.optInt("fps", current.fps),
                    shardsCollected = obj.optInt("shards", current.shardsCollected),
                    nearestShardDist = obj.optInt("nearestShardDist", current.nearestShardDist),
                    nearestShardBearing = obj.optInt("nearestShardBearing", current.nearestShardBearing),
                    nearestPondBearing = obj.optInt("nearestPondBearing", current.nearestPondBearing),
                    nearestPeakBearing = obj.optInt("nearestPeakBearing", current.nearestPeakBearing),
                    nearestHerdBearing = obj.optInt("nearestHerdBearing", current.nearestHerdBearing),
                    isFirstPerson = obj.optBoolean("firstPerson", current.isFirstPerson),
                    isSwimming = obj.optBoolean("isSwimming", current.isSwimming),
                    isInWater = obj.optBoolean("isInWater", current.isInWater),
                    isClimbing = obj.optBoolean("isClimbing", current.isClimbing),
                    isGliding = obj.optBoolean("isGliding", current.isGliding),
                    hp = obj.optInt("hp", current.hp),
                    maxHp = obj.optInt("maxHp", current.maxHp),
                    hitFlash = obj.optBoolean("hitFlash", false),
                    stamina = obj.optInt("stamina", current.stamina),
                    buffRemainingSec = obj.optInt("buffRemaining", current.buffRemainingSec),
                    nearbyHarvestLabel = obj.optString("nearbyHarvestLabel", current.nearbyHarvestLabel),
                    foragedCount = obj.optInt("foragedCount", current.foragedCount),
                    targetMobName = mobObj?.optString("name", "") ?: "",
                    targetMobTier = mobObj?.optString("tier", "") ?: "",
                    targetMobHp = mobObj?.optInt("hp", 0) ?: 0,
                    targetMobMaxHp = mobObj?.optInt("maxHp", 100) ?: 100,
                    targetMobDist = mobObj?.optInt("dist", 0) ?: 0,
                )
            }
        }
    }
}
