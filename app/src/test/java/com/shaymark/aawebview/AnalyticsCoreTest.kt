package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test

class AnalyticsCoreTest {
    @Test fun onlyAllowListedEvents() {
        assertTrue(AnalyticsCore.eventOk("tile_click"))
        assertTrue(AnalyticsCore.eventOk("session_end"))
        assertFalse(AnalyticsCore.eventOk("search"))
        assertFalse(AnalyticsCore.eventOk(null))
    }

    @Test fun dropsUnknownKeysAndPii() {
        val out = AnalyticsCore.sanitize(mapOf(
            "tile" to "food", "page" to "/mirror/", "duration_s" to 42, "surface" to "car",
            "email" to "a@b.com", "button" to "shay@gmail.com", "lat" to 31.66, "from" to "31.668912,34.574",
            "destination" to "Tel Aviv", "phone" to "0521234567", "sdk" to 35))
        assertEquals(mapOf("tile" to "food", "page" to "/mirror/", "duration_s" to 42L, "surface" to "car", "sdk" to 35L), out)
    }

    @Test fun rejectsFreeTextPhonesAndCoordinates() {
        assertFalse(AnalyticsCore.safeString("רחוב הרצל 5"))
        assertFalse(AnalyticsCore.safeString("hello world"))
        assertFalse(AnalyticsCore.safeString("0521234567"))
        assertFalse(AnalyticsCore.safeString("31.668912"))
        assertFalse(AnalyticsCore.safeString("x@y"))
        assertFalse(AnalyticsCore.safeString("a".repeat(65)))
        assertTrue(AnalyticsCore.safeString("ccBtn"))
        assertTrue(AnalyticsCore.safeString("/yahadut/zmanim/"))
        assertTrue(AnalyticsCore.safeString("2.28"))
    }

    @Test fun numbersMustBeSane() {
        val out = AnalyticsCore.sanitize(mapOf("duration_s" to -5, "sdk" to Double.NaN, "page" to 3.5))
        assertEquals(mapOf("page" to 3.5), out)
    }

    @Test fun requiredProps() {
        assertFalse(AnalyticsCore.complete("button_click", AnalyticsCore.sanitize(mapOf("button" to "a@b.com"))))
        assertTrue(AnalyticsCore.complete("button_click", mapOf("button" to "ccBtn")))
        assertFalse(AnalyticsCore.complete("tile_click", emptyMap()))
        assertTrue(AnalyticsCore.complete("session_start", mapOf("surface" to "car")))
        assertTrue(AnalyticsCore.complete("session_end", mapOf("duration_s" to 0L)))
    }

    @Test fun sessionDuration() {
        assertEquals(90L, AnalyticsCore.duration(1_000_000, 1_090_500))
        assertEquals(0L, AnalyticsCore.duration(2_000, 1_000))
        assertEquals(0L, AnalyticsCore.duration(0, 1_000))
        assertEquals(AnalyticsCore.MAX_SESSION_S, AnalyticsCore.duration(1, 1 + 100L * 3600 * 1000))
    }

    @Test fun queueKeepsNewest() {
        val q = (1..600).toList()
        val t = AnalyticsCore.trim(q)
        assertEquals(500, t.size); assertEquals(101, t.first()); assertEquals(600, t.last())
        assertEquals(listOf(1, 2), AnalyticsCore.trim(listOf(1, 2)))
    }

    @Test fun mixpanelPayload() {
        val j = AnalyticsCore.mixpanelEvent("tok", "uuid-1", "tile_click", mapOf("tile" to "poi", "recovered" to true), 1700000000000, "abc")
        assertEquals("{\"event\":\"tile_click\",\"properties\":{\"token\":\"tok\",\"distinct_id\":\"uuid-1\",\"\$device_id\":\"uuid-1\"," +
            "\"time\":1700000000000,\"\$insert_id\":\"abc\",\"mp_lib\":\"carhub-android\",\"tile\":\"poi\",\"recovered\":true}}", j)
        assertFalse(j.contains("ip\""))
    }

    @Test fun jsonEscaping() {
        assertEquals("\"a\\\"b\\\\c\\u000a\"", AnalyticsCore.q("a\"b\\c\n"))
    }
    @Test fun configuredProjectUsesEuAndAcceptsRealToken() {
        val token = "8970bec1dbb12c5985080cc664ebc0a4"
        assertEquals(token, AnalyticsCore.DEFAULT_TOKEN)
        assertEquals("https://api-eu.mixpanel.com", AnalyticsCore.DEFAULT_HOST)
        assertTrue(AnalyticsCore.safeToken(token))
        assertEquals(token, AnalyticsCore.effectiveToken(null))
        assertEquals(token, AnalyticsCore.effectiveToken(token))
        assertEquals("", AnalyticsCore.effectiveToken(""))
        assertEquals("", AnalyticsCore.effectiveToken("not a token"))
        // User data is still filtered.
        assertFalse(AnalyticsCore.safeString("0521234567"))
        val cfg = listOf(java.io.File("src/main/assets/hub/common/analytics-config.js"), java.io.File("app/src/main/assets/hub/common/analytics-config.js")).first { it.exists() }.readText()
        assertTrue(cfg.contains("MP_TOKEN: \"$token\""))
        assertTrue(cfg.contains("MP_HOST: \"${AnalyticsCore.DEFAULT_HOST}\""))
    }
}
