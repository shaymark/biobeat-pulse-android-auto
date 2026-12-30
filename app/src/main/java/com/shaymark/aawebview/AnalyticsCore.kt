package com.shaymark.aawebview

/**
 * Anonymous usage analytics – pure logic (JVM-tested), no Android types.
 *
 * Privacy rules enforced here (the page module applies the same rules first):
 *  - only allow-listed event names and property keys; values are short tokens (ids, paths, numbers, booleans);
 *  - anything that looks like an email, a phone number, a coordinate or free text is dropped;
 *  - one random install UUID is the only identifier; Mixpanel is called with ip=0 (no IP geolocation).
 */
object AnalyticsCore {
    /** Public client-side token of the Mixpanel project "Car Hub" (4095878), EU residency. Used only after consent. */
    const val DEFAULT_TOKEN = "8970bec1dbb12c5985080cc664ebc0a4"
    const val DEFAULT_HOST = "https://api-eu.mixpanel.com"

    val EVENTS = setOf("session_start", "session_end", "page_view", "page_time", "tile_click", "button_click", "consent_on", "app_update")
    val KEYS = setOf("page", "tile", "button", "surface", "duration_s", "app_version", "web_version", "sdk", "recovered", "from")
    const val MAX_QUEUE = 500
    const val BATCH = 50
    /** Heartbeat interval while a session is open; a session left open by a killed process ends at the last beat. */
    const val BEAT_MS = 60_000L
    /** Sessions longer than this are capped (e.g. phone left on the dock). */
    const val MAX_SESSION_S = 12 * 3600L

    private val TOKEN = Regex("^[A-Za-z0-9_\\-./:]{1,64}$")
    private val EMAIL = Regex("@")
    private val DIGITS7 = Regex("\\d{7,}")
    private val COORD = Regex("-?\\d{1,3}\\.\\d{4,}")

    fun eventOk(name: String?): Boolean = name != null && name in EVENTS

    /** Property an event is meaningless without (dropped e.g. when a click's name failed sanitizing). */
    val REQUIRED = mapOf("tile_click" to "tile", "button_click" to "button", "page_time" to "duration_s", "session_end" to "duration_s")
    fun complete(event: String, props: Map<String, Any>): Boolean = REQUIRED[event]?.let { it in props } ?: true

    /** Keep only allow-listed keys with safe values. Numbers / booleans pass; strings must be short tokens. */
    fun sanitize(props: Map<String, Any?>): Map<String, Any> {
        val out = LinkedHashMap<String, Any>()
        for ((k, v) in props) {
            if (k !in KEYS || v == null) continue
            when (v) {
                is Boolean -> out[k] = v
                is Number -> { val d = v.toDouble(); if (d.isFinite() && d >= 0 && d < 1e9) out[k] = if (d == Math.floor(d)) d.toLong() else d }
                is String -> if (safeString(v)) out[k] = v
            }
        }
        return out
    }

    fun safeString(s: String): Boolean =
        TOKEN.matches(s) && !EMAIL.containsMatchIn(s) && !DIGITS7.containsMatchIn(s) && !COORD.containsMatchIn(s)

    /** Project tokens are 32-char hex ids and may contain long digit runs; they are not user data. */
    private val HEX_TOKEN = Regex("^[0-9a-fA-F]{32}$")
    fun safeToken(s: String): Boolean = HEX_TOKEN.matches(s) || safeString(s)

    /** No stored value → built-in default (consent still required). An explicitly stored empty token keeps analytics off. */
    fun effectiveToken(stored: String?): String = when {
        stored == null -> DEFAULT_TOKEN
        safeToken(stored) -> stored
        else -> ""
    }

    /** Session length in whole seconds, never negative, capped. */
    fun duration(startMs: Long, endMs: Long): Long {
        if (startMs <= 0 || endMs <= startMs) return 0
        return ((endMs - startMs) / 1000).coerceAtMost(MAX_SESSION_S)
    }

    /** Queue bound: keep the newest [max] events. */
    fun <T> trim(q: List<T>, max: Int = MAX_QUEUE): List<T> = if (q.size <= max) q else q.subList(q.size - max, q.size)

    /** Mixpanel /track event JSON (one object). [timeMs] in ms; [insertId] dedupes retries. */
    fun mixpanelEvent(token: String, distinctId: String, event: String, props: Map<String, Any>, timeMs: Long, insertId: String): String {
        val p = LinkedHashMap<String, Any>()
        p["token"] = token
        p["distinct_id"] = distinctId
        p["\$device_id"] = distinctId
        p["time"] = timeMs
        p["\$insert_id"] = insertId
        p["mp_lib"] = "carhub-android"
        p.putAll(props)
        return "{\"event\":${q(event)},\"properties\":${obj(p)}}"
    }

    fun obj(m: Map<String, Any>): String = m.entries.joinToString(",", "{", "}") { "${q(it.key)}:${v(it.value)}" }
    private fun v(x: Any): String = when (x) { is Boolean, is Long, is Int -> x.toString(); is Number -> x.toDouble().toString(); else -> q(x.toString()) }
    fun q(s: String): String {
        val b = StringBuilder("\"")
        for (c in s) when {
            c == '"' -> b.append("\\\""); c == '\\' -> b.append("\\\\")
            c < ' ' -> b.append(String.format("\\u%04x", c.code))
            else -> b.append(c)
        }
        return b.append('"').toString()
    }
}
