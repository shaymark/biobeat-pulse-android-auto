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

    /** Voice.QUALITY_HIGH – "good" Hebrew voice threshold. */
    const val Q_HIGH = 400
    const val GOOGLE_ENGINE = "com.google.android.tts"

    /**
     * 2.29: the best Hebrew voice when the user has no saved choice: installed only, highest quality;
     * offline (local) voices win over network-only ones unless there is no local voice at all.
     */
    fun best(all: List<V>): V? {
        val he = all.filter { isHebrew(it.lang) && it.installed }
        if (he.isEmpty()) return null
        val pool = he.filter { !it.network }.ifEmpty { he }
        return pool.sortedWith(compareByDescending<V> { it.quality }.thenBy { it.name }).first()
    }

    /** The voice to use: the saved one if still installed, else [best]; null = engine default. */
    fun choose(saved: String?, all: List<V>): String? = resolve(saved, hebrew(all)) ?: best(all)?.name

    /** Is there an installed offline Hebrew voice of high quality? (decides if the install hint is shown) */
    fun hasGoodLocal(all: List<V>): Boolean = all.any { isHebrew(it.lang) && it.installed && !it.network && it.quality >= Q_HIGH }

    fun isGoogle(engine: String?): Boolean = engine == GOOGLE_ENGINE
}
