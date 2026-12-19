package com.shaymark.aawebview

/**
 * 2.43: automatic TTS engine fallback – pure helpers (JVM-tested).
 *
 * CarHub prefers Google's engine (best Hebrew). If that engine fails to start, does not support Hebrew, has no installed
 * Hebrew voice while another engine has one, or fails while speaking, the next candidate engine is tried
 * (phone default, Samsung com.samsung.SMT, then any other installed engine), each at most once per round.
 */
object TtsEnginePlan {
    const val GOOGLE_ENGINE = "com.google.android.tts"
    const val SAMSUNG_ENGINE = "com.samsung.SMT"

    /** Ordered, de-duplicated candidate engines: Google (if installed) -> phone default -> Samsung -> every other installed engine. */
    fun candidates(googleInstalled: Boolean, defaultEngine: String?, installed: Collection<String>): List<String> {
        val out = LinkedHashSet<String>()
        val inst = installed.filter { it.isNotBlank() }.toSet()
        if (googleInstalled || GOOGLE_ENGINE in inst) out.add(GOOGLE_ENGINE)
        if (!defaultEngine.isNullOrBlank()) out.add(defaultEngine)
        if (SAMSUNG_ENGINE in inst) out.add(SAMSUNG_ENGINE)
        inst.sorted().forEach { out.add(it) }
        return out.toList()
    }

    /** How good an engine is for Hebrew, as seen after it initialized. */
    enum class Grade {
        /** Initialized, Hebrew supported, at least one installed Hebrew voice. */
        HEBREW_VOICE,
        /** Initialized and Hebrew supported, but no installed Hebrew voice is listed. */
        HEBREW_NO_VOICE,
        /** Did not initialize, or Hebrew missing / not supported. */
        UNUSABLE,
    }

    fun grade(initOk: Boolean, hebrewSupported: Boolean, installedHebrewVoices: Int): Grade = when {
        !initOk || !hebrewSupported -> Grade.UNUSABLE
        installedHebrewVoices > 0 -> Grade.HEBREW_VOICE
        else -> Grade.HEBREW_NO_VOICE
    }

    /**
     * Result of probing engines one by one.
     * [tried] = engines already probed this round (engine -> grade).
     */
    data class Decision(val accept: String?, val next: String?, val exhausted: Boolean)

    /**
     * Decide after probing [engine] with [grade].
     * - HEBREW_VOICE: accept it.
     * - otherwise: try the next untried candidate; when none is left, accept the first engine that at least supports
     *   Hebrew (HEBREW_NO_VOICE) – better than staying silent – else nothing.
     */
    fun decide(candidates: List<String>, tried: Map<String, Grade>, engine: String, grade: Grade): Decision {
        if (grade == Grade.HEBREW_VOICE) return Decision(engine, null, false)
        val next = candidates.firstOrNull { it !in tried }
        if (next != null) return Decision(null, next, false)
        val weak = candidates.firstOrNull { tried[it] == Grade.HEBREW_NO_VOICE }
            ?: tried.entries.firstOrNull { it.value == Grade.HEBREW_NO_VOICE }?.key
        return Decision(weak, null, true)
    }

    /** Next engine to try at runtime after [failed] engines failed for this utterance (never retries a failed one). */
    fun nextAfterFailure(candidates: List<String>, failed: Set<String>): String? = candidates.firstOrNull { it !in failed }
}
