package com.shaymark.aawebview

import org.json.JSONObject

/** 2.52: pure parsing/matching for Home Front Command (Pikud HaOref) alerts. */
object OrefCore {
    const val ALERTS_URL = "https://www.oref.org.il/warningMessages/alert/Alerts.json"
    data class Alert(val id: String, val cat: String, val title: String, val areas: List<String>, val desc: String)

    /** Decode UTF-8 (with or without BOM) or UTF-16 payloads. Empty body = no active alert. */
    fun decode(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        if (bytes.size >= 2 && ((bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) || (bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte())))
            return String(bytes, Charsets.UTF_16)
        // UTF-16 without BOM: lots of zero bytes
        if (bytes.size >= 4 && bytes.count { it == 0.toByte() } > bytes.size / 3) return String(bytes, Charsets.UTF_16LE)
        return String(bytes, Charsets.UTF_8).removePrefix("\uFEFF")
    }

    /** Null when there is no active alert or the body is not an alert. */
    fun parse(text: String): Alert? {
        val t = text.trim().removePrefix("\uFEFF").trim()
        if (t.isEmpty() || !t.startsWith("{")) return null
        return try {
            val o = JSONObject(t)
            val arr = o.optJSONArray("data") ?: return null
            val areas = (0 until arr.length()).map { arr.optString(it).trim() }.filter { it.isNotEmpty() }
            if (areas.isEmpty()) return null
            Alert(o.optString("id"), o.optString("cat"), o.optString("title"), areas, o.optString("desc"))
        } catch (e: Exception) { null }
    }

    fun norm(s: String): String = s.replace("״", "\"").replace("׳", "'").replace("–", "-").replace("־", "-")
        .replace(Regex("\\s+"), " ").trim()

    /** Categories that are not a threat requiring shelter (e.g. 13 = event ended). */
    fun isThreat(a: Alert): Boolean = a.cat != "13" && !a.title.contains("האירוע הסתיים")

    /**
     * True when one of the alert areas is the user's locality (or a zone of it, e.g. "תל אביב - מרכז העיר").
     * [locality] is the city/town name of the user's position.
     */
    fun matches(a: Alert, locality: String?): Boolean {
        if (locality.isNullOrBlank()) return false
        val me = norm(locality).replace("-", " ").replace(Regex("\\s+"), " ")
        val variants = setOf(me, me.replace("יפו", "").trim(), me.substringBefore(" ").trim()).filter { it.length >= 2 }
        return a.areas.any { raw ->
            val z = norm(raw).replace("-", " ").replace(Regex("\\s+"), " ")
            variants.any { v -> z == v || z.startsWith("$v ") || z.startsWith("$v(") }
        }
    }

    fun toJson(a: Alert?, active: Boolean): JSONObject = JSONObject().apply {
        put("active", active && a != null)
        if (a != null) {
            put("id", a.id); put("cat", a.cat); put("title", a.title); put("desc", a.desc)
            put("areas", org.json.JSONArray(a.areas))
        }
    }
}
