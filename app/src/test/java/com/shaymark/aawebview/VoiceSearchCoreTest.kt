package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceSearchCoreTest {
    @Test fun hebrewFirstThenEnglish() {
        assertEquals(listOf("he-IL", "en-US"), VoiceSearchCore.languages())
        assertTrue(VoiceSearchCore.tryNextLanguage("he-IL", VoiceSearchCore.ERROR_NO_MATCH))
        assertTrue(VoiceSearchCore.tryNextLanguage("he-IL", VoiceSearchCore.ERROR_LANGUAGE_NOT_SUPPORTED))
        assertFalse(VoiceSearchCore.tryNextLanguage("en-US", VoiceSearchCore.ERROR_NO_MATCH))
        assertFalse(VoiceSearchCore.tryNextLanguage("he-IL", VoiceSearchCore.ERROR_INSUFFICIENT_PERMISSIONS))
        assertFalse(VoiceSearchCore.tryNextLanguage("he-IL", VoiceSearchCore.ERROR_NETWORK))
    }

    @Test fun errorCodes() {
        assertEquals("nomatch", VoiceSearchCore.errorCode(7))
        assertEquals("nomatch", VoiceSearchCore.errorCode(6))
        assertEquals("network", VoiceSearchCore.errorCode(2))
        assertEquals("permission", VoiceSearchCore.errorCode(9))
        assertEquals("busy", VoiceSearchCore.errorCode(8))
        assertEquals("failed", VoiceSearchCore.errorCode(5))
    }

    @Test fun cleanAndJson() {
        assertEquals("שיר של עומר אדם", VoiceSearchCore.clean("  שיר של\nעומר   אדם "))
        assertEquals("", VoiceSearchCore.clean(null))
        assertEquals(80, VoiceSearchCore.clean("a".repeat(120)).length)
        val j = VoiceSearchCore.event("result", mapOf("text" to "a\"b\\c", "code" to 3))
        assertEquals("{\"state\":\"result\",\"text\":\"a\\\"b\\\\c\",\"code\":3}", j)
        assertTrue(VoiceSearchCore.js(j).contains("window.__aaVoice"))
    }

    @Test fun manifestDeclaresRecognitionServiceQuery() {
        val m = java.io.File("src/main/AndroidManifest.xml").takeIf { it.exists() } ?: java.io.File("app/src/main/AndroidManifest.xml")
        assertTrue(m.readText().contains("android.speech.RecognitionService"))
    }
}
