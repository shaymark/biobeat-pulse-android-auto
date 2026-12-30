package com.shaymark.aawebview

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

/**
 * Anonymous usage analytics (Mixpanel). Off until the user agrees (first-run notice / settings) AND the hub has
 * a configured project token (built-in AnalyticsCore.DEFAULT_TOKEN; hub /common/analytics.js → AACar.anConfig). No token → nothing is queued or sent.
 *
 * Native events: session_start / session_end {surface: car|phone, duration_s} (+ a heartbeat in prefs so a session
 * cut by a killed process is closed on the next start). Page events (page_view, tile_click, button_click) arrive via
 * AACar.anTrack and share this queue, so they survive offline periods (queue in SharedPreferences, ≤ 500 events,
 * flushed in batches of 50 on a background thread; failures never reach the UI).
 * Mixpanel only (Shay, 8 Dec 2026): no Google Analytics / Firebase.
 */
object Analytics {
    private const val P = "analytics"
    private const val MP_EU = AnalyticsCore.DEFAULT_HOST
    private val MP_HOSTS = setOf(MP_EU)   // EU-residency project: never send to the US host
    private val thread by lazy { HandlerThread("analytics").apply { start() } }
    private val bg by lazy { Handler(thread.looper) }
    private lateinit var app: Context
    private val open = HashMap<String, Long>()   // surface -> start (wall ms)
    private var flushing = false

    private fun prefs() = app.getSharedPreferences(P, Context.MODE_PRIVATE)

    fun init(c: Context) {
        if (::app.isInitialized) return
        app = c.applicationContext
        bg.post { recoverDangling() }
    }

    fun installId(c: Context): String {
        init(c)
        val p = prefs()
        p.getString("id", null)?.let { return it }
        val id = UUID.randomUUID().toString()
        p.edit().putString("id", id).apply()
        return id
    }

    /** "1" agreed, "0" declined, "" not asked yet. */
    fun consent(c: Context): String { init(c); return prefs().getString("consent", "") ?: "" }

    fun setConsent(c: Context, on: Boolean) {
        init(c)
        val p = prefs()
        p.edit().putString("consent", if (on) "1" else "0").apply()
        if (!on) bg.post { p.edit().remove("queue").remove("open").apply(); synchronized(open) { open.clear() } }
    }

    /** Project token from the hub config ("" = analytics off). Public client-side identifier. */
    fun setToken(c: Context, token: String) {
        init(c)
        val t = if (AnalyticsCore.safeToken(token)) token else ""
        if (t != prefs().getString("token", "")) prefs().edit().putString("token", t).apply()
    }

    /** Ingestion host from the hub config (EU-residency project by default); only known Mixpanel hosts are accepted. */
    fun setHost(c: Context, host: String) {
        init(c)
        val h = host.trim().trimEnd('/')
        if (h in MP_HOSTS && h != prefs().getString("host", "")) prefs().edit().putString("host", h).apply()
    }
    private fun mpHost(): String = prefs().getString("host", MP_EU)?.takeIf { it in MP_HOSTS } ?: MP_EU
    private fun mpToken(): String = AnalyticsCore.effectiveToken(prefs().getString("token", null))

    private fun active(): Boolean = ::app.isInitialized && prefs().getString("consent", "") == "1" && mpToken().isNotEmpty()

    fun track(c: Context, event: String, props: Map<String, Any?>) {
        init(c)
        if (!AnalyticsCore.eventOk(event)) return
        val clean = AnalyticsCore.sanitize(props + mapOf("app_version" to BuildConfig.VERSION_NAME, "sdk" to android.os.Build.VERSION.SDK_INT))
        if (!AnalyticsCore.complete(event, clean)) return
        val now = System.currentTimeMillis()
        bg.post { runCatching { enqueue(event, clean, now) } }
    }

    /** From the page: props as a JSON object string. */
    fun trackJson(c: Context, event: String, json: String) {
        val m = HashMap<String, Any?>()
        runCatching { val o = JSONObject(json.take(2000)); o.keys().forEach { k -> m[k] = o.opt(k) } }
        track(c, event, m)
    }

    // ---------------- sessions ----------------

    fun sessionStart(c: Context, surface: String) {
        init(c)
        val now = System.currentTimeMillis()
        synchronized(open) { if (open.containsKey(surface)) return; open[surface] = now }
        saveOpen()
        track(c, "session_start", mapOf("surface" to surface))
        scheduleBeat()
    }

    fun sessionEnd(c: Context, surface: String) {
        init(c)
        val start = synchronized(open) { open.remove(surface) } ?: return
        saveOpen()
        track(c, "session_end", mapOf("surface" to surface, "duration_s" to AnalyticsCore.duration(start, System.currentTimeMillis())))
    }

    private val beat = object : Runnable {
        override fun run() {
            if (!::app.isInitialized) return
            val any = synchronized(open) { open.isNotEmpty() }
            if (!any) return
            prefs().edit().putLong("beat", System.currentTimeMillis()).apply()
            bg.postDelayed(this, AnalyticsCore.BEAT_MS)
        }
    }
    private fun scheduleBeat() { bg.removeCallbacks(beat); bg.post(beat) }

    private fun saveOpen() {
        val s = synchronized(open) { open.entries.joinToString(";") { "${it.key}=${it.value}" } }
        prefs().edit().putString("open", s).putLong("beat", System.currentTimeMillis()).apply()
    }

    /** A previous process died with sessions open: close them at the last heartbeat. */
    private fun recoverDangling() {
        val p = prefs()
        val s = p.getString("open", "") ?: ""
        if (s.isEmpty()) return
        val beatAt = p.getLong("beat", 0)
        p.edit().remove("open").apply()
        s.split(';').forEach { kv ->
            val parts = kv.split('='); if (parts.size != 2) return@forEach
            val start = parts[1].toLongOrNull() ?: return@forEach
            track(app, "session_end", mapOf("surface" to parts[0], "duration_s" to AnalyticsCore.duration(start, beatAt), "recovered" to true))
        }
    }

    // ---------------- queue + upload ----------------

    private fun enqueue(event: String, props: Map<String, Any>, timeMs: Long) {
        if (!active()) return
        val p = prefs()
        val token = AnalyticsCore.effectiveToken(p.getString("token", null))
        val line = AnalyticsCore.mixpanelEvent(token, installId(app), event, props, timeMs, UUID.randomUUID().toString().replace("-", "").take(16))
        val q = loadQueue() + line
        storeQueue(AnalyticsCore.trim(q))
        bg.removeCallbacks(flushTask); bg.postDelayed(flushTask, 5_000)
    }

    private fun loadQueue(): List<String> = runCatching {
        val a = JSONArray(prefs().getString("queue", "[]")); (0 until a.length()).map { a.getString(it) }
    }.getOrDefault(emptyList())

    private fun storeQueue(q: List<String>) { prefs().edit().putString("queue", JSONArray(q).toString()).apply() }

    private val flushTask = Runnable { flush() }

    private fun flush() {
        if (flushing || !active()) return
        val q = loadQueue(); if (q.isEmpty()) return
        val batch = q.take(AnalyticsCore.BATCH)
        flushing = true
        val ok = runCatching {
            val body = "data=" + URLEncoder.encode(batch.joinToString(",", "[", "]"), "UTF-8")
            val c = (URL(mpHost() + "/track?ip=0").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"; doOutput = true; connectTimeout = 8000; readTimeout = 8000
                setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                setRequestProperty("Accept", "text/plain")
            }
            c.outputStream.use { it.write(body.toByteArray()) }
            val code = c.responseCode
            val txt = runCatching { c.inputStream.bufferedReader().readText().trim() }.getOrDefault("")
            c.disconnect()
            code in 200..299 && txt != "0"
        }.getOrDefault(false)
        flushing = false
        if (ok) {
            storeQueue(loadQueue().drop(batch.size))
            if (loadQueue().isNotEmpty()) bg.post(flushTask)
        } else bg.postDelayed(flushTask, 120_000)   // offline: try again later
    }

    /** Elapsed-time helper for the page (session clock in the WebView). */
    fun uptime(): Long = SystemClock.elapsedRealtime()
}
