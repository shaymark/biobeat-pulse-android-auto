package com.shaymark.aawebview

/** 2.27: «🔊 קול הקראה» – pure helpers (JVM-tested) for the Hebrew voice picker and speed. */
object TtsVoicePlan {
    const val MIN_RATE = 0.7f
    const val MAX_RATE = 1.5f

    fun isHebrew(lang: String?): Boolean {
        val l = (lang ?: "").lowercase()
        return l == "he" || l == "iw" || l.startsWith("he-") || l.startsWith("iw-") || l.startsWith("he_") || l.startsWith("iw_")
    }

    fun clampRate(r: Float): Float {
        if (!r.isFinite()) return 1f
        return (Math.round(r.coerceIn(MIN_RATE, MAX_RATE) * 10f) / 10f)
    }

    data class V(val name: String, val lang: String, val quality: Int, val network: Boolean, val installed: Boolean)

    /** Hebrew voices only: installed first, then offline, then higher quality, then name. */
    fun hebrew(all: List<V>): List<V> = all.filter { isHebrew(it.lang) }
        .sortedWith(compareByDescending<V> { it.installed }.thenBy { it.network }.thenByDescending { it.quality }.thenBy { it.name })

    /** The saved voice if it still exists and is installed; otherwise null = phone default. */
    fun resolve(saved: String?, available: List<V>): String? {
        if (saved.isNullOrEmpty()) return null
        return available.firstOrNull { it.name == saved && it.installed }?.name
    }
}
