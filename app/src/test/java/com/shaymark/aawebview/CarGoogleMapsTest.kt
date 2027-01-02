package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test

class CarGoogleMapsTest {
    private val self = "com.shaymark.aawebview"

    @Test fun carGoogleMapsStartsExplicitGoogleNavigation() {
        val started = mutableListOf<NavTarget.CarMapsIntent>()
        var fallbacks = 0
        val r = NavTarget.resolveCarGoogleMaps(31.6688, 34.5743, self, true,
            start = { started += it }, fallback = { fallbacks++; NavTarget.WAZE })
        assertEquals(listOf(NavTarget.CarMapsIntent("google.navigation:q=31.6688,34.5743", "com.google.android.apps.maps")), started)
        assertEquals(0, fallbacks)
        assertEquals(NavTarget.Status.STARTED, r.status)
        assertEquals(NavTarget.MAPS, r.pkg)
    }

    @Test fun missingGoogleMapsFallsBackToFoodTilePath() {
        var starts = 0
        var fallbacks = 0
        val r = NavTarget.resolveCarGoogleMaps(32.0853, 34.7818, self, false,
            start = { starts++ }, fallback = { fallbacks++; NavTarget.WAZE })
        assertEquals(0, starts)
        assertEquals(1, fallbacks)
        assertEquals(NavTarget.WAZE, r.pkg)
        assertEquals(NavTarget.Status.STARTED, r.status)
    }

    @Test fun installedGoogleMapsRetriesOnlyGoogleMaps() {
        val tried = mutableListOf<NavTarget.CarMapsIntent>()
        val r = NavTarget.resolveCarGoogleMaps(32.0853, 34.7818, self, true,
            start = {
                tried += it
                if (tried.size == 1) throw IllegalStateException("failed")
            },
            fallback = { fail("must not fall back when Google Maps is installed"); null })
        assertEquals(2, tried.size)
        assertTrue(tried.all { it.pkg == NavTarget.MAPS && it.pkg != self })
        assertEquals(NavTarget.MAPS, r.pkg)
    }

    @Test fun installedGoogleMapsThatFailsDoesNotOpenWaze() {
        val r = NavTarget.resolveCarGoogleMaps(31.0, 34.0, self, true,
            start = { throw SecurityException("denied") },
            fallback = { fail("must not fall back when Google Maps is installed"); null })
        assertEquals(NavTarget.Status.LAUNCH_FAILED, r.status)
        assertEquals(NavTarget.MAPS, r.pkg)
        assertTrue(r.error.orEmpty().contains("SecurityException"))
    }

    @Test fun noNavigationAppReportsNoneInstalled() {
        val r = NavTarget.resolveCarGoogleMaps(31.0, 34.0, self, false,
            start = { fail("unexpected start") }, fallback = { null })
        assertEquals(NavTarget.Status.NONE_INSTALLED, r.status)
        assertNull(r.pkg)
    }

    @Test fun neverProducesCarHubOrGenericGeoTarget() {
        for (i in NavTarget.carGoogleMapsIntents(31.6688, 34.5743)) {
            assertEquals(NavTarget.MAPS, i.pkg)
            assertNotEquals(self, i.pkg)
            assertNotEquals(NavTarget.WAZE, i.pkg)
            assertFalse(i.uri.startsWith("geo:"))
            assertFalse(i.uri.contains("waze"))
        }
        val started = mutableListOf<NavTarget.CarMapsIntent>()
        NavTarget.resolveCarGoogleMaps(31.0, 34.0, NavTarget.MAPS, true,
            start = { started += it }, fallback = { null })
        assertTrue("self package must never be launched", started.isEmpty())
    }

    @Test fun rejectsInvalidCoordinates() {
        assertThrows(IllegalArgumentException::class.java) { NavTarget.carGoogleMapsIntents(Double.NaN, 34.0) }
        assertThrows(IllegalArgumentException::class.java) { NavTarget.carGoogleMapsIntents(31.0, 181.0) }
    }

    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel")
        .map { java.io.File(it) }.first { it.exists() }.readText()

    @Test fun lockedPhoneShowsUnlockMessageWithoutAskingToChangeSettings() {
        val expected = "כדי שהניווט ייפתח, הטלפון צריך להיות פתוח (לא נעול)"
        for (pkg in listOf(NavTarget.WAZE, NavTarget.MAPS)) {
            val started = NavTarget.Result(NavTarget.Status.STARTED, pkg)
            assertEquals(expected, NavTarget.carToastFor(started, phoneLocked = true) { "Waze" })
        }
        val missing = NavTarget.Result(NavTarget.Status.NONE_INSTALLED)
        assertTrue(NavTarget.carToastFor(missing, phoneLocked = true) { it }.contains("לא נמצאה"))
    }

    @Test fun unlockedCarKeepsExistingToasts() {
        assertEquals("מפעיל ניווט ב־Waze",
            NavTarget.carToastFor(NavTarget.Result(NavTarget.Status.STARTED, NavTarget.WAZE), false) { "Waze" })
        assertEquals("מפעיל ניווט ב־Google Maps",
            NavTarget.carToastFor(NavTarget.Result(NavTarget.Status.STARTED, NavTarget.MAPS), false) { "Google Maps" })
    }

    @Test fun lockedNotificationTargetsChosenAppAndDestination() {
        val available = listOf(self, NavTarget.WAZE, NavTarget.MAPS)
        val waze = NavTarget.lockedNavTarget(false, 31.6688, 34.5743, "מקלט", self, true, available)!!
        assertEquals(NavTarget.WAZE, waze.pkg)
        assertEquals("https://waze.com/ul?ll=31.6688,34.5743&navigate=yes", waze.uri)
        val maps = NavTarget.lockedNavTarget(true, 31.6688, 34.5743, "מקלט", self, true, available)!!
        assertEquals(NavTarget.CarMapsIntent("google.navigation:q=31.6688,34.5743", NavTarget.MAPS), maps)
        val fallback = NavTarget.lockedNavTarget(true, 31.6688, 34.5743, "מקלט", self, false, listOf(NavTarget.WAZE))
        assertEquals(waze, fallback)
        assertNull(NavTarget.lockedNavTarget(false, 31.0, 34.0, "", self, false, listOf(self)))
    }

    @Test fun bothCarButtonsNotifyWhenLockedAndLaunchWhenUnlocked() {
        val n = src("java/com/shaymark/aawebview/NavTarget.kt")
        val g = n.substring(n.indexOf("fun startGoogleMapsOnCar("), n.indexOf("fun startOnCar("))
        val w = n.substring(n.indexOf("fun startOnCar("), n.indexOf("enum class Route"))
        assertTrue(g.indexOf("if (isPhoneLocked(car)) return notifyLockedNav(car, true, lat, lon, label)") in 0 until g.indexOf("resolveCarGoogleMaps("))
        assertTrue(w.indexOf("if (isPhoneLocked(car)) return notifyLockedNav(car, false, lat, lon, label)") in 0 until w.indexOf("launch(car, lat, lon, label)"))
        val post = n.substring(n.indexOf("private fun postLockedNavNotification("), n.indexOf("private fun notifyLockedNav("))
        assertEquals(2, Regex(Regex.escape("AppStrings.LOCKED_NAV_HE")).findAll(post).count())
        assertTrue(post.contains(".setContentIntent(navPi)"))
        assertTrue(post.contains(".addAction(0, \"נווט עם \" + appLabel(app, target.pkg), navPi)"))
        val locked = n.substring(n.indexOf("private fun notifyLockedNav("), n.indexOf("fun startGoogleMapsOnCar("))
        assertTrue(locked.contains("AppStrings.LOCKED_NAV_HE"))
        assertFalse(locked.contains("startOnPhoneDisplay"))
        val phone = n.substring(n.indexOf("fun startOnPhone("), n.length)
        assertFalse(phone.contains("isPhoneLocked"))
    }

    @Test fun overlayPermissionAndSettingsActionsAreRemoved() {
        assertFalse(src("AndroidManifest.xml").contains("android.permission.SYSTEM_ALERT_WINDOW"))
        val n = src("java/com/shaymark/aawebview/NavTarget.kt")
        for (removed in listOf("canDrawOverlays", "ACTION_MANAGE_OVERLAY_PERMISSION", "אפשר כשהטלפון נעול", "הצגה מעל אפליקציות")) {
            assertFalse(removed, n.contains(removed))
        }
    }
}
