package com.shaymark.aawebview

import android.graphics.Color
import android.service.dreams.DreamService
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout

/**
 * Official Android TV / Android system screensaver (DreamService) showing CarHub's
 * Virtual Window (/virtual-window/?dream=1).
 *
 * Non-interactive by design (isInteractive = false) so any remote button press wakes the TV cleanly.
 * Uses WebSetup.configure (including HubCache offline bundle) so it launches immediately even offline.
 */
class CarHubDreamService : DreamService() {
    private var webView: WebView? = null

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = true

        HubCache.init(applicationContext)

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }
        val wv = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isFocusable = false
            isFocusableInTouchMode = false
        }
        WebSetup.configure(webView = wv, onPage = {})

        root.addView(
            wv,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(root)
        webView = wv

        val url = DreamPrefs.buildDreamUrl(WebSetup.START_URL, DreamPrefs.load(this))
        wv.loadUrl(url)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        webView?.onResume()
        webView?.resumeTimers()
    }

    override fun onDreamingStopped() {
        webView?.onPause()
        webView?.pauseTimers()
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        val wv = webView
        webView = null
        if (wv != null) {
            runCatching {
                wv.stopLoading()
                wv.loadUrl("about:blank")
                (wv.parent as? ViewGroup)?.removeView(wv)
                wv.destroy()
            }
        }
        super.onDetachedFromWindow()
    }
}
