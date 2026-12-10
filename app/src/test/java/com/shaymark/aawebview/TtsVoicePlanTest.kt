package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TtsVoicePlanTest {
    private val v = listOf(
        TtsVoicePlan.V("en-us-x", "en", 400, false, true),
        TtsVoicePlan.V("he-il-net", "he", 400, true, true),
        TtsVoicePlan.V("iw-il-local", "iw", 300, false, true),
        TtsVoicePlan.V("he-il-missing", "he-IL", 500, false, false),
    )

    @Test fun hebrewOnlySortedOfflineFirst() {
        assertEquals(listOf("iw-il-local", "he-il-net", "he-il-missing"), TtsVoicePlan.hebrew(v).map { it.name })
    }

    @Test fun savedVoiceFallsBackWhenGone() {
        val he = TtsVoicePlan.hebrew(v)
        assertEquals("iw-il-local", TtsVoicePlan.resolve("iw-il-local", he))
        assertNull(TtsVoicePlan.resolve("he-il-missing", he))   // not installed
        assertNull(TtsVoicePlan.resolve("removed", he))
        assertNull(TtsVoicePlan.resolve("", he))
    }

    @Test fun rateClamped() {
        assertEquals(1f, TtsVoicePlan.clampRate(Float.NaN))
        assertEquals(0.7f, TtsVoicePlan.clampRate(0.2f))
        assertEquals(1.5f, TtsVoicePlan.clampRate(3f))
        assertEquals(1.2f, TtsVoicePlan.clampRate(1.16f))
    }

    // ---- 2.29: auto-pick ----
    private fun vv(n: String, q: Int, net: Boolean = false, inst: Boolean = true, lang: String = "he") = TtsVoicePlan.V(n, lang, q, net, inst)

    @Test fun best_prefersHighestQualityLocal() {
        val all = listOf(vv("a", 300), vv("b", 500, net = true), vv("c", 400), vv("en", 500, lang = "en"))
        assertEquals("c", TtsVoicePlan.best(all)?.name)
    }
    @Test fun best_networkOnlyWhenNoLocal() {
        assertEquals("n2", TtsVoicePlan.best(listOf(vv("n1", 300, net = true), vv("n2", 400, net = true)))?.name)
    }
    @Test fun best_skipsNotInstalled() {
        assertEquals("b", TtsVoicePlan.best(listOf(vv("a", 500, inst = false), vv("b", 200)))?.name)
        assertNull(TtsVoicePlan.best(listOf(vv("a", 500, inst = false))))
        assertNull(TtsVoicePlan.best(emptyList()))
    }
    @Test fun best_tieBreakByName() {
        assertEquals("a", TtsVoicePlan.best(listOf(vv("b", 400), vv("a", 400)))?.name)
    }
    @Test fun choose_savedOverridesAuto() {
        val all = listOf(vv("a", 300), vv("c", 400))
        assertEquals("a", TtsVoicePlan.choose("a", all))
        assertEquals("c", TtsVoicePlan.choose("", all))
        assertEquals("c", TtsVoicePlan.choose("gone", all))
        assertNull(TtsVoicePlan.choose(null, emptyList()))
    }
    @Test fun goodLocal() {
        assertEquals(true, TtsVoicePlan.hasGoodLocal(listOf(vv("a", 400))))
        assertEquals(false, TtsVoicePlan.hasGoodLocal(listOf(vv("a", 300), vv("b", 500, net = true), vv("c", 500, inst = false))))
        assertEquals(true, TtsVoicePlan.isGoogle("com.google.android.tts"))
        assertEquals(false, TtsVoicePlan.isGoogle("com.samsung.SMT"))
    }
}
