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
}
