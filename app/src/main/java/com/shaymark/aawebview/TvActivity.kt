package com.shaymark.aawebview

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Android TV / Google TV Leanback launcher activity.
 *
 * Runs the same CarHub web application in landscape fullscreen with:
 * - Full D-pad / TV remote spatial navigation & visible 10-foot focus rings ([TvDpadHelper])
 * - HTML5 fullscreen video support (onShowCustomView / onHideCustomView)
 * - Double-Back exit guard at the hub home screen
 * - Keep-screen-on and no phone-only permission dialogs
 */
class TvActivity : Activity() {
    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var chrome: TvChromeClient
    private var detachCar: (() -> Unit)? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private val exitGuard = TvDpadHelper.ExitGuard()

    private inner class TvChromeClient : MediaSupport.ChromeClient(this, inCar = false, onMissing = {}) {
        override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
            if (view == null) return
            if (customView != null) {
                callback?.onCustomViewHidden()
                return
            }
            customView = view
            customViewCallback = callback
            fullscreenContainer.removeAllViews()
            fullscreenContainer.addView(
                view,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ),
            )
            fullscreenContainer.visibility = View.VISIBLE
            webView.visibility = View.INVISIBLE
            hideSystemBars()
        }

        override fun onHideCustomView() {
            hideFullscreenVideo()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }
        webView = WebView(this).apply {
            isFocusable = true
            isFocusableInTouchMode = true
        }
        fullscreenContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            visibility = View.GONE
        }

        chrome = TvChromeClient()
        WebSetup.configure(
            webView = webView,
            onPage = { exitGuard.reset() },
            chrome = chrome,
            onFinished = { view, _ -> TvDpadHelper.install(view) },
        )
        detachCar = CarJsBridge.attach(this, webView)

        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        rootLayout.addView(
            fullscreenContainer,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(rootLayout)

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        else webView.loadUrl(WebSetup.START_URL)
        webView.requestFocus()
        hideSystemBars()
    }

    private fun hideFullscreenVideo(): Boolean {
        val view = customView ?: return false
        fullscreenContainer.removeView(view)
        fullscreenContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        customView = null
        val cb = customViewCallback
        customViewCallback = null
        cb?.onCustomViewHidden()
        webView.requestFocus()
        hideSystemBars()
        return true
    }

    private fun hideSystemBars() {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        Analytics.sessionStart(this, "tv")
    }

    override fun onPause() {
        Analytics.sessionEnd(this, "tv")
        webView.onPause()
        WebSetup.flushCookies()
        Speech.stop()
        super.onPause()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val action = TvDpadHelper.mapKeyCode(event.keyCode)
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (action) {
                TvDpadHelper.KeyAction.NAVIGATE -> {
                    if (customView != null) return super.dispatchKeyEvent(event)
                    TvDpadHelper.directionOf(event.keyCode)?.let { dir ->
                        exitGuard.reset()
                        webView.evaluateJavascript(TvDpadHelper.moveJs(dir), null)
                        return true
                    }
                }
                TvDpadHelper.KeyAction.ACTIVATE -> {
                    if (customView != null) {
                        webView.evaluateJavascript(TvDpadHelper.mediaJs("play_pause"), null)
                        return true
                    }
                    exitGuard.reset()
                    webView.evaluateJavascript(TvDpadHelper.activateJs(), null)
                    return true
                }
                TvDpadHelper.KeyAction.MEDIA_PLAY_PAUSE -> {
                    webView.evaluateJavascript(TvDpadHelper.mediaJs("play_pause"), null)
                    return true
                }
                TvDpadHelper.KeyAction.MEDIA_NEXT -> {
                    webView.evaluateJavascript(TvDpadHelper.mediaJs("next"), null)
                    return true
                }
                TvDpadHelper.KeyAction.MEDIA_PREV -> {
                    webView.evaluateJavascript(TvDpadHelper.mediaJs("prev"), null)
                    return true
                }
                TvDpadHelper.KeyAction.BACK -> {
                    handleTvBack()
                    return true
                }
                TvDpadHelper.KeyAction.PASS_THROUGH -> {}
            }
        } else if (event.action == KeyEvent.ACTION_UP) {
            if (action != TvDpadHelper.KeyAction.PASS_THROUGH && customView == null) {
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun handleTvBack() {
        if (hideFullscreenVideo()) return
        if (BackNav.apply(webView, WebSetup.START_URL, carScreen = false) != BackNav.Step.NONE) {
            exitGuard.reset()
            return
        }
        when (exitGuard.onHomeBack(SystemClock.elapsedRealtime())) {
            TvDpadHelper.ExitDecision.PROMPT -> {
                Toast.makeText(this, "לחץ שוב «חזרה» ליציאה", Toast.LENGTH_SHORT).show()
            }
            TvDpadHelper.ExitDecision.EXIT -> finish()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        handleTvBack()
    }

    override fun onDestroy() {
        hideFullscreenVideo()
        chrome.cancelFileChooser()
        detachCar?.invoke()
        webView.destroy()
        super.onDestroy()
    }
}
