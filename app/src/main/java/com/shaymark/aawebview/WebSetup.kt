package com.shaymark.aawebview

import android.annotation.SuppressLint
import android.graphics.Color
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

object WebSetup {
    val START_URL: String = BuildConfig.START_URL

    /** Main-frame URL per WebView, readable from JavaBridge threads (WebView.getUrl() is UI-thread only). */
    private val urls = java.util.Collections.synchronizedMap(java.util.WeakHashMap<WebView, String?>())
    fun trusted(webView: WebView): Boolean = MediaSupport.isTrusted(urls[webView])

    @SuppressLint("SetJavaScriptEnabled")
    fun configure(webView: WebView, onPage: ((String?) -> Unit)? = null, chrome: WebChromeClient? = null) {
        webView.setBackgroundColor(Color.BLACK)
        val appCtx = webView.context.applicationContext
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = true
            displayZoomControls = false
            setSupportZoom(true)
            cacheMode = WebSettings.LOAD_DEFAULT
            javaScriptCanOpenWindowsAutomatically = false
            setGeolocationEnabled(true)
        }
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.webViewClient = object : WebViewClient() {
            // Keep every http(s) navigation inside this single view.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return true
                return !(scheme == "http" || scheme == "https")
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                urls[view] = url
                onPage?.invoke(url)
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                urls[view] = url
                onPage?.invoke(url)
            }
            // Phone music/video files and thumbnails for the /media/ tile (HTTP Range aware).
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.host == MediaLibrary.HOST) MediaLibrary.intercept(appCtx, request) else null
        }
        webView.webChromeClient = chrome ?: WebChromeClient()
    }
}
