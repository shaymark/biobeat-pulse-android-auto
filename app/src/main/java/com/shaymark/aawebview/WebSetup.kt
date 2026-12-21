package com.shaymark.aawebview

import android.annotation.SuppressLint
import android.graphics.Color
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

object WebSetup {
    val START_URL: String = BuildConfig.START_URL
    private val NET_ERRORS = setOf(
        WebViewClient.ERROR_HOST_LOOKUP, WebViewClient.ERROR_CONNECT, WebViewClient.ERROR_TIMEOUT, WebViewClient.ERROR_IO,
        WebViewClient.ERROR_PROXY_AUTHENTICATION, WebViewClient.ERROR_FAILED_SSL_HANDSHAKE, WebViewClient.ERROR_UNKNOWN)

    /** Main-frame URL per WebView, readable from JavaBridge threads (WebView.getUrl() is UI-thread only). */
    private val urls = java.util.Collections.synchronizedMap(java.util.WeakHashMap<WebView, String?>())
    fun trusted(webView: WebView): Boolean = MediaSupport.isTrusted(urls[webView])

    @SuppressLint("SetJavaScriptEnabled")
    fun configure(webView: WebView, onPage: ((String?) -> Unit)? = null, chrome: WebChromeClient? = null, onFinished: ((WebView, String?) -> Unit)? = null) {
        webView.setBackgroundColor(Color.BLACK)
        val appCtx = webView.context.applicationContext
        HubCache.init(appCtx)   // offline support: disk cache + bundled copy of the hub (2.15)
        AdBlocker.init(appCtx)  // Brave-style ad & tracker blocker (2.36)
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
            setSupportMultipleWindows(true) // 2.36: handle target="_blank" & user window.open in same WebView via ChromeClient
            setGeolocationEnabled(true)
        }
        // Sign-in cookies (YouTube bb_yt) must survive restarts: accept them explicitly (2.19).
        CookieManager.getInstance().setAcceptCookie(true)
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.webViewClient = object : WebViewClient() {
            // Keep every http(s) navigation inside this single view.
            // tel: on a trusted CarHub page places a call (or opens the dialer) instead of being dropped.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme?.lowercase(java.util.Locale.US) ?: return true
                if (scheme == "http" || scheme == "https") return false
                if (scheme == "tel" && request.isForMainFrame && trusted(view)) {
                    val raw = PhoneCall.rawFromTelParts(request.url.schemeSpecificPart, request.url.fragment)
                    PhoneCall.place(view.context, raw, CarJsBridge.carNav)
                }
                return true
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                urls[view] = url
                onPage?.invoke(url)
            }
            override fun onPageFinished(view: WebView, url: String?) {
                urls[view] = url
                AdBlocker.injectCosmetic(view, url)
                CarWebRenderer.current?.onPageLoaded(view)   // 2.40: re-apply --aa-* safe-area insets
                onFinished?.invoke(view, url)
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                urls[view] = url
                onPage?.invoke(url)
            }
            // Phone music/video files, ad-blocker (2.36), and offline hub cache.
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (request.url.host == MediaLibrary.HOST) return MediaLibrary.intercept(appCtx, request)
                AdBlocker.intercept(request, AdBlockerCore.hostOf(urls[view]))?.let { return it }
                return HubCache.intercept(appCtx, request)
            }
            // A page that could not load at all (no network / server down): friendly Hebrew page that retries by itself.
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (!request.isForMainFrame) return
                val sch = request.url.scheme
                if (sch != "http" && sch != "https") return
                val code = error.errorCode
                if (code in NET_ERRORS) {
                    val u = request.url.toString()
                    view.loadDataWithBaseURL(u, OfflinePage.html(u, !HubCache.isOnline()), "text/html", "utf-8", u)
                }
            }
        }
        webView.webChromeClient = chrome ?: WebChromeClient()
    }

    /** Write cookies to disk now (called when a screen goes to the background / away). */
    fun flushCookies() { runCatching { CookieManager.getInstance().flush() } }
}
