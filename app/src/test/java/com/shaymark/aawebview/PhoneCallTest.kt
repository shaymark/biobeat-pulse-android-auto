package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 2.49: «טלפון» number sanitizing, call-vs-dial decision, and the manifest/bridge wiring. */
class PhoneCallTest {
    @Test fun stripsSpacesDashesAndParentheses() {
        assertEquals("0501234567", PhoneCall.sanitize("050-123-4567"))
        assertEquals("0501234567", PhoneCall.sanitize("(050) 123-4567"))
        assertEquals("0501234567", PhoneCall.sanitize("050 123 4567"))
        assertEquals("+972501234567", PhoneCall.sanitize("+972 50-123-4567"))
        assertEquals("+972501234567", PhoneCall.sanitize("  +972 (50) 123-4567  "))
    }

    @Test fun keepsStarAndHash() {
        assertEquals("*123#", PhoneCall.sanitize("*123#"))
        assertEquals("*123#", PhoneCall.sanitize("* 123 #"))
        assertEquals("#123#", PhoneCall.sanitize("#123#"))
        assertEquals("*123#456", PhoneCall.sanitize("*123#456"))
    }

    @Test fun acceptsTelPrefixAndPercentEncoding() {
        assertEquals("+972501234567", PhoneCall.sanitize("tel:+972-50-123-4567"))
        assertEquals("+972501234567", PhoneCall.sanitize("TEL:+972501234567"))
        assertEquals("*123#", PhoneCall.sanitize("tel:*123%23"))
        assertEquals("+972501234567", PhoneCall.sanitize("%2B972501234567"))
    }

    @Test fun putsHashFragmentBack() {
        assertEquals("*123", PhoneCall.sanitize(PhoneCall.rawFromTelParts("*123", "")))
        assertEquals("*123", PhoneCall.sanitize(PhoneCall.rawFromTelParts("*123", null)))
        assertEquals("*123#456", PhoneCall.sanitize(PhoneCall.rawFromTelParts("*123", "456")))
        assertEquals("+1555", PhoneCall.sanitize(PhoneCall.rawFromTelParts("+1-555;phone-context=example.com", null)))
    }

    @Test fun rejectsEmptyAndInvalid() {
        assertNull(PhoneCall.sanitize(null))
        assertNull(PhoneCall.sanitize(""))
        assertNull(PhoneCall.sanitize("   "))
        assertNull(PhoneCall.sanitize("---"))
        assertNull(PhoneCall.sanitize("()"))
        assertNull(PhoneCall.sanitize("+"))
        assertNull(PhoneCall.sanitize("*"))
        assertNull(PhoneCall.sanitize("#"))
        assertNull(PhoneCall.sanitize("*#"))
        assertNull(PhoneCall.sanitize("tel:"))
        assertNull(PhoneCall.sanitize("abc"))
        assertNull(PhoneCall.sanitize("123abc"))
        assertNull(PhoneCall.sanitize("++972"))
        assertNull(PhoneCall.sanitize("123+456"))
        assertNull(PhoneCall.sanitize("050-123-4567ext"))
        assertNull(PhoneCall.sanitize("1".repeat(41)))
    }

    @Test fun unicodeDashesAndBidiMarksAreSeparators() {
        assertEquals("0501234567", PhoneCall.sanitize("050\u2013123\u20144567"))
        assertEquals("+972501234567", PhoneCall.sanitize("\u200E+972\u200F 50 123 4567"))
    }

    @Test fun grantedPlansDirectCall() {
        val p = PhoneCall.plan("+972-50-123-4567", granted = true)
        assertTrue(p.ok)
        assertEquals("call", p.how)
        assertEquals("granted", p.perm)
        assertEquals("+972501234567", p.number)
        assertEquals("""{"ok":true,"how":"call","perm":"granted"}""", p.json())
    }

    @Test fun deniedPlansDialer() {
        val p = PhoneCall.plan("050 123 4567", granted = false)
        assertTrue(p.ok)
        assertEquals("dial", p.how)
        assertEquals("denied", p.perm)
        assertEquals("0501234567", p.number)
        assertEquals("""{"ok":true,"how":"dial","perm":"denied"}""", p.json())
    }

    @Test fun badNumberJson() {
        val p = PhoneCall.plan("hello", granted = true)
        assertFalse(p.ok)
        assertNull(p.number)
        assertEquals("""{"ok":false,"error":"bad-number"}""", p.json())
    }

    @Test fun telUriKeepsPlusAndEncodesHash() {
        assertEquals("tel:+972501234567", PhoneCall.telUriString("+972501234567"))
        assertEquals("tel:*123%23456", PhoneCall.telUriString("*123#456"))
        assertEquals("tel:0501234567", PhoneCall.telUriString("0501234567"))
    }

    @Test fun launchFailureJsonKeepsThePath() {
        assertEquals(
            """{"ok":false,"how":"call","perm":"granted","error":"launch"}""",
            PhoneCall.outcomeJson(false, "call", "granted", "launch"),
        )
    }

    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel").map(::File).first { it.exists() }.readText()

    @Test fun manifestDeclaresCallPermissionAndTelQueries() {
        val xml = src("AndroidManifest.xml")
        assertTrue(xml.contains("""<uses-permission android:name="android.permission.CALL_PHONE" />"""))
        assertTrue(xml.contains("""<action android:name="android.intent.action.CALL" />"""))
        assertTrue(xml.contains("""<action android:name="android.intent.action.DIAL" />"""))
        val call = xml.substringAfter("android.intent.action.CALL").substringBefore("</intent>")
        val dial = xml.substringAfter("android.intent.action.DIAL").substringBefore("</intent>")
        assertTrue(call.contains("""android:scheme="tel""""))
        assertTrue(dial.contains("""android:scheme="tel""""))
        assertTrue("telephony must stay optional so TV installs are not blocked",
            xml.contains("""<uses-feature android:name="android.hardware.telephony" android:required="false" />"""))
    }

    @Test fun callPhoneIsNotAStartupPermission() {
        val fn = src("java/com/shaymark/aawebview/MediaSupport.kt")
            .substringAfter("fun runtimePermissions()")
            .substringBefore("fun has(")
        assertFalse(fn.contains("CALL_PHONE"))
    }

    @Test fun bridgeAndTelLinksUsePhoneCall() {
        val bridge = src("java/com/shaymark/aawebview/CarServices.kt")
        assertTrue(bridge.contains("fun callNumber(phone: String?)"))
        assertTrue(bridge.contains("fun callAccess()"))
        assertTrue(bridge.contains("fun requestCallAccess()"))
        assertTrue(bridge.contains("PhoneCall.place"))
        assertTrue(bridge.contains("PhoneCall.requestAccess"))
        val web = src("java/com/shaymark/aawebview/WebSetup.kt")
        assertTrue(web.contains("scheme == \"tel\""))
        assertTrue(web.contains("PhoneCall.place"))
        val phone = src("java/com/shaymark/aawebview/PhoneActivity.kt")
        assertTrue(phone.contains("PhoneCall.EXTRA_ASK"))
        assertTrue(phone.contains("PhoneCall.ask"))
        assertTrue(phone.contains("PhoneCall.onResult"))
    }

    @Test fun launchUsesPhoneDisplayNotCarContext() {
        val src = src("java/com/shaymark/aawebview/PhoneCall.kt")
        assertTrue(src.contains("Display.DEFAULT_DISPLAY"))
        assertTrue(src.contains("FLAG_ACTIVITY_NEW_TASK"))
        assertTrue(src.contains("setLaunchDisplayId"))
        assertTrue(src.contains("Intent.ACTION_CALL"))
        assertTrue(src.contains("Intent.ACTION_DIAL"))
        assertTrue(src.contains("Uri.parse"))
        assertFalse("must not start the call from a CarContext", src.contains("car.startActivity"))
    }
}
