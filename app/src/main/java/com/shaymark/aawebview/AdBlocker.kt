package com.shaymark.aawebview

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicInteger

/**
 * Native Brave-style ad & tracker blocker shared across both Car and Phone WebViews.
 *
 * - Blocklist loaded once from assets/adblock_hosts.txt (~3,500 curated ad/tracker hosts).
 * - Toggle persisted in SharedPreferences (default: ON).
 * - Intercepts ad subresources in WebViewClient.shouldInterceptRequest with an empty response.
 * - Injects light cosmetic CSS on external pages in onPageFinished.
 */
object AdBlocker {
    private const val PREFS = "carhub_adblock"
    private const val KEY_ENABLED = "enabled"
    private const val ASSET = "adblock_hosts.txt"

    @Volatile private var core: AdBlockerCore = AdBlockerCore(emptySet())
    @Volatile private var inited = false
    @Volatile private var enabled = true
    private val blocked = AtomicInteger(0)

    @Synchronized
    fun init(ctx: Context) {
        if (inited) return
        val app = ctx.applicationContext
        enabled = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, true)
        val hosts = runCatching {
            app.assets.open(ASSET).bufferedReader(Charsets.UTF_8).use { reader ->
                AdBlockerCore.parseHosts(reader.lineSequence())
            }
        }.getOrElse { emptySet() }
        core = AdBlockerCore(hosts)
        inited = true
        Diag.log("adblock", "init enabled=$enabled hosts=${core.hostCount}")
    }

    fun isEnabled(ctx: Context): Boolean {
        if (!inited) init(ctx)
        return enabled
    }

    fun setEnabled(ctx: Context, on: Boolean) {
        if (!inited) init(ctx)
        enabled = on
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_ENABLED, on).apply()
        Diag.log("adblock", "setEnabled=$on")
    }

    fun blockedCount(): Int = blocked.get()
    fun hostCount(): Int = core.hostCount
    fun noteBlocked(): Int = blocked.incrementAndGet()

    fun isAdPopup(url: String?): Boolean = enabled && core.isAdPopupUrl(url)

    fun intercept(request: WebResourceRequest, pageHost: String?): WebResourceResponse? {
        if (!enabled || request.isForMainFrame) return null
        val url = request.url?.toString() ?: return null
        if (!core.shouldBlock(url, pageHost, isMainFrame = false)) return null
        blocked.incrementAndGet()
        return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
    }

    fun injectCosmetic(view: WebView, pageUrl: String?) {
        if (!enabled) return
        if (!core.shouldInjectCosmetic(pageUrl)) return
        view.evaluateJavascript(AdBlockerCore.COSMETIC_JS, null)
    }
}
