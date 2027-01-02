package com.shaymark.aawebview

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * 2.52: optional Home Front Command alert check for the «המקלט הקרוב» screen.
 * - Opt-in (off by default), stored in SharedPreferences.
 * - Polls oref.org.il directly from the phone (native HTTP, so no CORS; the endpoint is meant for Israeli clients).
 * - Runs only while Car Hub is in the foreground (phone screen visible, or Android Auto connected): no background service,
 *   so no extra battery use when the app is closed. Interval 10 s.
 * - When an active alert names the user's locality, the open hub page is sent to /shelter/?alert=1 once per alert id.
 * Not a replacement for official alerts or the Home Front Command app.
 */
object OrefAlerts {
    private const val TAG = "oref"
    private const val PREF = "oref"
    private const val KEY_ON = "enabled"
    const val INTERVAL_MS = 10_000L
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private lateinit var app: Context
    private var inited = false
    private val views = LinkedHashMap<WebView, String>()
    @Volatile var lastAlert: OrefCore.Alert? = null; private set
    @Volatile var lastOk: Boolean? = null; private set
    @Volatile var checkedAt = 0L; private set
    @Volatile var lastError = ""; private set
    private var openedFor = ""
    private var scheduled = false

    @Synchronized fun init(ctx: Context) {
        if (inited) return
        app = ctx.applicationContext; inited = true
    }
    fun enabled(): Boolean = inited && app.getSharedPreferences(PREF, Context.MODE_PRIVATE).getBoolean(KEY_ON, false)
    fun setEnabled(on: Boolean) {
        if (!inited) return
        app.getSharedPreferences(PREF, Context.MODE_PRIVATE).edit().putBoolean(KEY_ON, on).apply()
        if (on) kick() else { lastAlert = null; notifyPages() }
    }

    fun attach(webView: WebView) {
        init(webView.context)
        views[webView] = ""
        kick()
    }
    fun detach(webView: WebView) { views.remove(webView) }

    private fun foreground(): Boolean = PhoneActivity.visible || MediaSupport.carActive

    private val tick = object : Runnable {
        override fun run() {
            scheduled = false
            if (!enabled() || !foreground() || views.isEmpty()) return
            io.execute { poll() }
            schedule()
        }
    }
    private fun schedule() { if (!scheduled) { scheduled = true; main.postDelayed(tick, INTERVAL_MS) } }
    fun kick() { main.post { if (enabled() && foreground()) { main.removeCallbacks(tick); scheduled = false; tick.run() } } }

    private fun poll() {
        var alert: OrefCore.Alert? = null
        var ok = false
        try {
            val c = URL(OrefCore.ALERTS_URL).openConnection() as HttpURLConnection
            c.connectTimeout = 8000; c.readTimeout = 8000
            c.setRequestProperty("Referer", "https://www.oref.org.il/")
            c.setRequestProperty("X-Requested-With", "XMLHttpRequest")
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) CarHub")
            c.instanceFollowRedirects = true
            val code = c.responseCode
            if (code == 200) {
                val bytes = c.inputStream.use { it.readBytes() }
                val text = OrefCore.decode(bytes)
                alert = OrefCore.parse(text)
                ok = text.isBlank() || alert != null || text.trim().startsWith("{")
                if (!ok) lastError = "unexpected response"
            } else { lastError = "HTTP $code" }
            c.disconnect()
        } catch (e: Exception) { lastError = e.javaClass.simpleName }
        lastOk = ok
        checkedAt = System.currentTimeMillis()
        if (ok) lastAlert = alert
        refreshLocality()
        main.post { afterPoll() }
    }

    @Volatile private var cachedLocality: String? = null
    @Volatile private var cachedAt: Pair<Double, Double>? = null
    /** Called on the IO thread after each poll. */
    private fun refreshLocality() {
        val l = Geo.last ?: return
        val prev = cachedAt
        if (prev != null && cachedLocality != null && Math.abs(prev.first - l.latitude) < 0.01 && Math.abs(prev.second - l.longitude) < 0.01) return
        val n = NearestCity.name(app, l.latitude, l.longitude)
        if (n != null) { cachedLocality = n; cachedAt = l.latitude to l.longitude }
    }
    private fun locality(): String? = cachedLocality

    private fun relevant(): Boolean {
        val a = lastAlert ?: return false
        return OrefCore.isThreat(a) && OrefCore.matches(a, locality())
    }

    private fun afterPoll() {
        notifyPages()
        val a = lastAlert ?: return
        if (!enabled() || !relevant() || a.id == openedFor) return
        val target = views.keys.firstOrNull { MediaSupport.isTrusted(it.url) } ?: return
        openedFor = a.id
        if (target.url?.contains("/shelter/") != true) target.loadUrl("https://car-hub-il.vercel.app/shelter/?alert=1")
    }

    private fun notifyPages() {
        val js = "window.__aaOref&&window.__aaOref()"
        views.keys.forEach { v -> if (MediaSupport.isTrusted(v.url)) runCatching { v.evaluateJavascript(js, null) } }
    }

    fun stateJson(): String {
        val rel = relevant()
        return JSONObject()
            .put("enabled", enabled())
            .put("ok", lastOk ?: JSONObject.NULL)
            .put("checkedAt", checkedAt)
            .put("error", lastError)
            .put("locality", locality() ?: "")
            .put("alert", OrefCore.toJson(lastAlert, rel))
            .put("anyAlert", lastAlert != null)
            .toString()
    }
}

/** Coarse locality lookup: nearest shelter-independent list of localities is not bundled; use reverse geocoder when available. */
object NearestCity {
    fun name(ctx: Context, lat: Double, lon: Double): String? {
        return try {
            if (!android.location.Geocoder.isPresent()) return null
            val g = android.location.Geocoder(ctx, java.util.Locale("he"))
            @Suppress("DEPRECATION")
            val list = g.getFromLocation(lat, lon, 1)
            val a = list?.firstOrNull() ?: return null
            a.locality ?: a.subAdminArea ?: a.adminArea
        } catch (e: Exception) { Log.w("oref", "geocoder failed", e); null }
    }
}
