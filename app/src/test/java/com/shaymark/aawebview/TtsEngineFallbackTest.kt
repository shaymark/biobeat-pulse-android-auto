package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 2.43: automatic TTS engine fallback – candidate order, init-time fallback, runtime fallback, bounded retries. */
class TtsEngineFallbackTest {
    private val G = TtsEnginePlan.GOOGLE_ENGINE
    private val S = TtsEnginePlan.SAMSUNG_ENGINE
    private val V = TtsEnginePlan.Grade.HEBREW_VOICE
    private val N = TtsEnginePlan.Grade.HEBREW_NO_VOICE
    private val U = TtsEnginePlan.Grade.UNUSABLE

    /** Simulates probing engines one by one with fixed grades; returns (accepted engine, engines probed). */
    private fun runScan(cands: List<String>, grades: Map<String, TtsEnginePlan.Grade>): Pair<String?, List<String>> {
        val tried = LinkedHashMap<String, TtsEnginePlan.Grade>()
        val probed = mutableListOf<String>()
        var cur: String? = cands.firstOrNull() ?: return null to probed
        while (cur != null) {
            probed.add(cur)
            val g = grades[cur] ?: U
            tried[cur] = g
            val d = TtsEnginePlan.decide(cands, tried, cur, g)
            if (d.accept != null || d.exhausted) return d.accept to probed
            cur = d.next
        }
        return null to probed
    }

    @Test fun candidates_orderAndDedup() {
        assertEquals(listOf(G, S, "org.other.tts"), TtsEnginePlan.candidates(true, S, listOf(S, G, "org.other.tts")))
        assertEquals(listOf(G, "com.default.tts", S), TtsEnginePlan.candidates(true, "com.default.tts", listOf(S, G)))
        // default is Google itself -> no duplicate
        assertEquals(listOf(G, S), TtsEnginePlan.candidates(true, G, listOf(G, S)))
    }

    @Test fun candidates_withoutGoogle() {
        assertEquals(listOf(S), TtsEnginePlan.candidates(false, S, listOf(S)))
        assertEquals(listOf("com.x.tts", S), TtsEnginePlan.candidates(false, "com.x.tts", listOf(S)))
        assertEquals(emptyList<String>(), TtsEnginePlan.candidates(false, null, emptyList()))
        assertEquals(listOf(G), TtsEnginePlan.candidates(false, null, listOf(G)))   // discovered via installed list
    }

    @Test fun grade_rules() {
        assertEquals(V, TtsEnginePlan.grade(true, true, 2))
        assertEquals(N, TtsEnginePlan.grade(true, true, 0))
        assertEquals(U, TtsEnginePlan.grade(true, false, 3))
        assertEquals(U, TtsEnginePlan.grade(false, true, 3))
    }

    @Test fun init_googleGood_staysOnGoogle() {
        val c = listOf(G, S)
        val (pick, probed) = runScan(c, mapOf(G to V, S to V))
        assertEquals(G, pick)
        assertEquals(listOf(G), probed)
    }

    @Test fun init_googleError_fallsToSamsung() {
        val (pick, probed) = runScan(listOf(G, S), mapOf(G to U, S to V))
        assertEquals(S, pick)
        assertEquals(listOf(G, S), probed)
    }

    @Test fun init_googleNoHebrew_fallsToSamsung() {
        val (pick, _) = runScan(listOf(G, S), mapOf(G to TtsEnginePlan.grade(true, false, 0), S to V))
        assertEquals(S, pick)
    }

    @Test fun init_googleZeroInstalledHebrewVoices_samsungHasVoices_picksSamsung() {
        val (pick, probed) = runScan(listOf(G, S), mapOf(G to N, S to V))
        assertEquals(S, pick)
        assertEquals(listOf(G, S), probed)
    }

    @Test fun init_noEngineHasInstalledVoice_fallsBackToEngineThatSupportsHebrew() {
        val (pick, probed) = runScan(listOf(G, S), mapOf(G to N, S to U))
        assertEquals(G, pick)   // not silent
        assertEquals(listOf(G, S), probed)
    }

    @Test fun init_samsungNoVoiceGoogleNoVoice_prefersFirstWeak() {
        val (pick, _) = runScan(listOf(G, S), mapOf(G to N, S to N))
        assertEquals(G, pick)
    }

    @Test fun init_allUnusable_reportsNothing_bounded() {
        val c = listOf(G, S, "org.other.tts")
        val (pick, probed) = runScan(c, mapOf(G to U, S to U))
        assertNull(pick)
        assertEquals(c, probed)
        assertEquals(probed.size, probed.toSet().size)   // each engine at most once
    }

    @Test fun runtime_failureMovesToNextEngine() {
        val c = listOf(G, S, "org.other.tts")
        val failed = linkedSetOf(G)
        assertEquals(S, TtsEnginePlan.nextAfterFailure(c, failed))
        failed.add(S)
        assertEquals("org.other.tts", TtsEnginePlan.nextAfterFailure(c, failed))
    }

    @Test fun runtime_exhaustedIsBounded() {
        val c = listOf(G, S)
        assertNull(TtsEnginePlan.nextAfterFailure(c, setOf(G, S)))
        // replay simulation: each engine fails -> stop after all tried
        val failed = linkedSetOf<String>()
        val attempts = mutableListOf<String>()
        var cur: String? = G
        while (cur != null) {
            attempts.add(cur)
            failed.add(cur)
            cur = TtsEnginePlan.nextAfterFailure(c, failed)
            assertTrue(attempts.size <= c.size)
        }
        assertEquals(listOf(G, S), attempts)
    }

    @Test fun runtime_currentSamsungFails_doesNotRetryItself() {
        val next = TtsEnginePlan.nextAfterFailure(listOf(G, S), setOf(S))
        assertEquals(G, next)
        assertFalse(next == S)
    }
}
