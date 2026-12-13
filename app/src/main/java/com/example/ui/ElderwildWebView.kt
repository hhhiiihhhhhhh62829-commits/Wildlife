package com.example.ui

import android.annotation.SuppressLint
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.webkit.WebViewAssetLoader

class ElderwildEngineController {
    private var webView: WebView? = null

    internal fun attach(view: WebView) {
        webView = view
    }

    internal fun detach() {
        webView = null
    }

    fun setTimeOfDay(presetId: String) {
        eval("window.ElderwildBridge?.setTimeOfDay('$presetId');")
    }

    fun setJoystickInput(nx: Float, ny: Float) {
        eval("window.ElderwildBridge?.setJoystickInput($nx, $ny);")
    }

    fun setSprinting(active: Boolean) {
        eval("window.ElderwildBridge?.setSprinting($active);")
    }

    fun triggerJump() {
        eval("window.ElderwildBridge?.triggerJump();")
    }

    fun triggerHarvest() {
        eval("window.ElderwildBridge?.triggerHarvest();")
    }

    fun triggerAttack() {
        eval("window.ElderwildBridge?.triggerAttack();")
    }

    fun toggleCameraMode() {
        eval("window.ElderwildBridge?.toggleCameraMode();")
    }

    fun setGraphicsQuality(mode: String) {
        eval("window.ElderwildBridge?.setGraphicsQuality('$mode');")
    }

    fun setMuted(muted: Boolean) {
        eval("window.ElderwildBridge?.setMuted($muted);")
    }

    fun setPaused(paused: Boolean) {
        eval("window.ElderwildBridge?.setPaused($paused);")
    }

    fun reload() {
        val wv = webView ?: return
        wv.post {
            wv.loadUrl("https://appassets.androidplatform.net/assets/index.html")
        }
    }

    private fun eval(script: String) {
        val wv = webView ?: return
        wv.post {
            wv.evaluateJavascript(script, null)
        }
    }
}

private class ElderwildJsBridge(
    private val onWorldReady: () -> Unit,
    private val onLoadProgress: (Int, String) -> Unit,
    private val onEngineError: (String) -> Unit,
    private val onTelemetry: (String) -> Unit,
    private val onShardCollected: (Int) -> Unit,
    private val onFruitForaged: (String, Int) -> Unit,
    private val onMobDefeated: (String) -> Unit,
) {
    @JavascriptInterface
    fun onWorldReady() {
        onWorldReady.invoke()
    }

    @JavascriptInterface
    fun onLoadProgress(percent: Int, stage: String) {
        onLoadProgress.invoke(percent, stage)
    }

    @JavascriptInterface
    fun onEngineError(message: String) {
        onEngineError.invoke(message)
    }

    @JavascriptInterface
    fun onTelemetry(json: String) {
        onTelemetry.invoke(json)
    }

    @JavascriptInterface
    fun onShardCollected(count: Int) {
        onShardCollected.invoke(count)
    }

    @JavascriptInterface
    fun onFruitForaged(label: String, totalForaged: Int) {
        onFruitForaged.invoke(label, totalForaged)
    }

    @JavascriptInterface
    fun onMobDefeated(mobName: String) {
        onMobDefeated.invoke(mobName)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ElderwildWebView(
    controller: ElderwildEngineController,
    onWorldReady: () -> Unit,
    onLoadProgress: (Int, String) -> Unit,
    onEngineError: (String) -> Unit,
    onTelemetry: (String) -> Unit,
    onShardCollected: (Int) -> Unit,
    onFruitForaged: (String, Int) -> Unit,
    onMobDefeated: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    val assetLoader = remember(context) {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .build()
    }

    val webView = remember(context) {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(Color.parseColor("#0D1412"))
            isFocusable = true
            isFocusableInTouchMode = true

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError,
                ) {
                    if (request.isForMainFrame) {
                        val desc = error.description?.toString() ?: "Failed to load game assets"
                        post { onEngineError(desc) }
                    }
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    post { onEngineError("WebGL renderer stopped unexpectedly") }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    if (consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        android.util.Log.e(
                            "ELDERWILD_WEBGL",
                            "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})",
                        )
                    }
                    return super.onConsoleMessage(consoleMessage)
                }
            }

            addJavascriptInterface(
                ElderwildJsBridge(
                    onWorldReady = { post { onWorldReady() } },
                    onLoadProgress = { pct, stage -> post { onLoadProgress(pct, stage) } },
                    onEngineError = { msg -> post { onEngineError(msg) } },
                    onTelemetry = { json -> post { onTelemetry(json) } },
                    onShardCollected = { count -> post { onShardCollected(count) } },
                    onFruitForaged = { label, total -> post { onFruitForaged(label, total) } },
                    onMobDefeated = { mobName -> post { onMobDefeated(mobName) } },
                ),
                "AndroidBridge",
            )

            loadUrl("https://appassets.androidplatform.net/assets/index.html")
        }
    }

    DisposableEffect(lifecycleOwner, webView) {
        controller.attach(webView)
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    webView.onResume()
                    controller.setPaused(false)
                }
                Lifecycle.Event.ON_PAUSE -> {
                    controller.setPaused(true)
                    webView.onPause()
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            controller.detach()
            webView.destroy()
        }
    }

    AndroidView(
        factory = { webView },
        modifier = modifier,
    )
}
