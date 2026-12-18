package com.shaymark.aawebview

import android.webkit.WebView
import java.net.URI

/**
 * 2.37: «חזרה» (Back) for the car's map action strip and the phone's system Back.
 * Pure decision logic (JVM unit-tested in BackNavTest) + a small WebView helper.
 */
object BackNav {
    enum class Step {
        /** WebView history back one entry. */
        HISTORY_BACK,
        /** Load the hub's «🌐 דפדפן» page. */
        OPEN_BROWSER,
        /** Load the hub home. */
        OPEN_HOME,
        /** Nothing to go back to (phone: let the system handle Back). */
        NONE,
    }

    const val BROWSER_PATH = "/browser/"

    fun hostOf(url: String?): String? = url?.let { runCatching { URI(it.trim()).host?.lowercase() }.getOrNull() }
    fun pathOf(url: String?): String = url?.let { runCatching { URI(it.trim()).path ?: "" }.getOrNull() } ?: ""

    /** A Car Hub page (hub hosts, or the bundled/offline copy served from the same hosts). */
    fun isHub(url: String?): Boolean = HubRules.isHubHost(hostOf(url))

    fun isBrowser(url: String?): Boolean = isHub(url) && pathOf(url).let { it == "/browser" || it.startsWith(BROWSER_PATH) }

    fun isHome(url: String?): Boolean = isHub(url) && pathOf(url).let { it.isEmpty() || it == "/" || it == "/index.html" }

    /** Blank / error pages that must never be a Back target. */
    fun isBlank(url: String?): Boolean = url.isNullOrBlank() || url == "about:blank" || url.startsWith("data:")

    /**
     * @param current   URL showing now
     * @param history   URLs of the WebView back-forward list, oldest first
     * @param index     current index in [history]
     * @param carScreen true on the Android Auto screen (Back never exits the app), false on the phone
     */
    fun decide(current: String?, history: List<String?>, index: Int, carScreen: Boolean): Step {
        val prev = if (index > 0 && index <= history.size) history[index - 1] else null
        val hasPrev = index > 0 && !isBlank(prev)
        val external = !isHub(current) && !isBlank(current)
        if (external) {
            // Inside an external site: normal browser back (article -> site home -> /browser/).
            if (hasPrev) return Step.HISTORY_BACK
            return Step.OPEN_BROWSER
        }
        if (isBlank(current)) {
            if (hasPrev) return Step.HISTORY_BACK
            return if (carScreen) Step.OPEN_HOME else Step.NONE
        }
        // Car Hub page.
        if (isHome(current)) {
            // Never step back from home into an external site; phone Back at home leaves the app as before.
            return if (carScreen) Step.NONE else Step.NONE
        }
        if (hasPrev && isHub(prev)) return Step.HISTORY_BACK
        // Previous entry is an external site (we came back from it) or there is none: go to the hub home.
        return Step.OPEN_HOME
    }

    /** Runs [decide] on a live WebView (must be called on the UI thread). Returns the chosen step. */
    fun apply(webView: WebView, startUrl: String, carScreen: Boolean): Step {
        val list = webView.copyBackForwardList()
        val history = (0 until list.size).map { list.getItemAtIndex(it)?.url }
        val step = decide(webView.url, history, list.currentIndex, carScreen)
        val base = startUrl.trimEnd('/')
        when (step) {
            Step.HISTORY_BACK -> {
                // Skip blank entries directly behind us.
                var target = -1
                for (i in list.currentIndex - 1 downTo 0) {
                    if (!isBlank(history[i])) { target = i; break }
                }
                if (target >= 0) webView.goBackOrForward(target - list.currentIndex)
                else webView.loadUrl(if (isHub(webView.url)) base + "/" else base + BROWSER_PATH)
            }
            Step.OPEN_BROWSER -> webView.loadUrl(base + BROWSER_PATH)
            Step.OPEN_HOME -> webView.loadUrl(base + "/")
            Step.NONE -> {}
        }
        return step
    }
}
