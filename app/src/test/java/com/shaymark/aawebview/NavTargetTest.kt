package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 2.43 / 2.44: «נווט» target order & deep links – Waze first, then Google Maps, then others; never CarHub itself. */
class NavTargetTest {
    private val SELF = "com.shaymark.aawebview"

    @Test fun prefersWazeWhenInstalled() {
        assertEquals(listOf("com.waze", "com.google.android.apps.maps"),
            NavTarget.order(listOf("com.google.android.apps.maps", SELF, "com.waze"), SELF))
    }

    @Test fun neverResolvesToOwnPackage() {
        val r = NavTarget.order(listOf(SELF, SELF), SELF)
        assertEquals(emptyList<String>(), r)
        val r2 = NavTarget.order(listOf(SELF, "com.other.nav"), SELF)
        assertFalse(SELF in r2)
        assertEquals(listOf("com.other.nav"), r2)
    }

    @Test fun otherNavigationAppsUsedWhenNoWazeOrMaps() {
        assertEquals(listOf("com.aaa.nav", "com.zzz.nav"), NavTarget.order(listOf("com.zzz.nav", SELF, "com.aaa.nav"), SELF))
    }

    @Test fun mapsWhenNoWaze() {
        assertEquals(listOf("com.google.android.apps.maps", "com.other.nav"),
            NavTarget.order(listOf("com.other.nav", "com.google.android.apps.maps"), SELF))
    }

    @Test fun duplicatesRemovedAndBlanksIgnored() {
        assertEquals(listOf("com.waze"), NavTarget.order(listOf("com.waze", "com.waze", "", " "), SELF))
    }

    @Test fun wazeUsesDirectNavigateDeepLink() {
        val uris = NavTarget.urisFor(NavTarget.WAZE, 32.0853, 34.7818, "קפה")
        assertEquals("https://waze.com/ul?ll=32.0853,34.7818&navigate=yes", uris[0])
        assertEquals("waze://?ll=32.0853,34.7818&navigate=yes", uris[1])
        assertTrue(uris[2].startsWith("geo:32.0853,34.7818?q="))
    }

    @Test fun mapsUsesGoogleNavigationUri() {
        val uris = NavTarget.urisFor(NavTarget.MAPS, 32.0853, 34.7818, "קפה")
        assertEquals("google.navigation:q=32.0853,34.7818", uris[0])
        assertTrue(uris[1].startsWith("geo:32.0853,34.7818?q="))
    }

    @Test fun otherNavAppUsesGeoUri() {
        val uris = NavTarget.urisFor("com.other.nav", 32.0853, 34.7818, "Cafe")
        assertEquals(1, uris.size)
        assertTrue(uris[0].startsWith("geo:32.0853,34.7818?q="))
    }

    @Test fun customViewUriOverridesDefault() {
        val custom = "https://www.google.com/maps/dir/?api=1&destination=32.0,34.7&travelmode=walking"
        assertEquals(custom, NavTarget.urisFor(NavTarget.MAPS, 32.0, 34.7, "Car", custom)[0])
    }

    @Test fun doesNotCallStartCarAppWhichThrowsSecurityExceptionOrLoopsToSelf() {
        val src = listOf("src/main/java/com/shaymark/aawebview/NavTarget.kt", "app/src/main/java/com/shaymark/aawebview/NavTarget.kt")
            .map(::File).first { it.exists() }.readText()
        assertFalse("must not call car.startCarApp", src.contains("car.startCarApp("))
    }

    // ---- 2.45 ----
    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel").map(::File).first { it.exists() }.readText()

    @Test fun wazeTriesOfficialUniversalLinkSchemeAndGeo() {
        val uris = NavTarget.urisFor(NavTarget.WAZE, 32.0853, 34.7818, "קפה")
        assertEquals(3, uris.size)
        assertTrue(uris.contains("https://waze.com/ul?ll=32.0853,34.7818&navigate=yes"))
        assertTrue(uris.contains("waze://?ll=32.0853,34.7818&navigate=yes"))
        assertTrue(uris.any { it.startsWith("geo:32.0853,34.7818?q=") })
    }

    @Test fun customViewUriFallsBackToGeo() {
        val custom = "https://www.google.com/maps/dir/?api=1&destination=32.0,34.7&travelmode=walking"
        val uris = NavTarget.urisFor(NavTarget.MAPS, 32.0, 34.7, "Car", custom)
        assertEquals(custom, uris[0]); assertTrue(uris[1].startsWith("geo:32.0,34.7?q="))
    }

    @Test fun discoveryUsesActionViewNotCarActionNavigate() {
        val s = src("java/com/shaymark/aawebview/NavTarget.kt")
        assertTrue(s.contains("Intent(Intent.ACTION_VIEW, uri)"))
        assertFalse(s.contains("CarContext.ACTION_NAVIGATE, uri"))
        assertFalse(s.contains("startCarApp("))
    }

    @Test fun installedPreferredUsedWhenQueriesReturnNothing() {
        // queryIntentActivities empty, no car services, but getPackageInfo sees Waze + Maps
        assertEquals(listOf("com.waze", "com.google.android.apps.maps"),
            NavTarget.mergeTargets(emptyList(), emptyList(), listOf("com.waze", "com.google.android.apps.maps"), SELF))
        assertEquals(listOf("com.google.android.apps.maps"),
            NavTarget.mergeTargets(emptyList(), emptyList(), listOf("com.google.android.apps.maps"), SELF))
    }

    @Test fun mergeNeverTargetsSelf() {
        assertEquals(emptyList<String>(), NavTarget.mergeTargets(listOf(SELF), listOf(SELF), listOf(SELF), SELF))
        assertFalse(SELF in NavTarget.mergeTargets(listOf(SELF, "com.waze"), listOf(SELF), emptyList(), SELF))
    }

    @Test fun launchesOnPhoneDefaultDisplayNotCarDisplay() {
        val s = src("java/com/shaymark/aawebview/NavTarget.kt")
        assertTrue("must set launch display to the phone display", s.contains("setLaunchDisplayId(Display.DEFAULT_DISPLAY)"))
        assertTrue("must launch from the Application context, not the car display context", s.contains("ctx.applicationContext ?: ctx"))
        assertFalse("must not call startActivity directly on the passed (car) context", s.contains("ctx.startActivity("))
    }

    @Test fun installedButFailedIsNotReportedAsNotFound() {
        val failed = NavTarget.toastFor(NavTarget.Result(NavTarget.Status.LAUNCH_FAILED, "com.waze", "SecurityException")) { it }
        assertFalse(failed.contains("לא נמצאה"))
        assertTrue(failed.contains("מותקנת"))
        val none = NavTarget.toastFor(NavTarget.Result(NavTarget.Status.NONE_INSTALLED)) { it }
        assertTrue(none.contains("לא נמצאה"))
        assertEquals("מפעיל ניווט ב־Waze", NavTarget.toastFor(NavTarget.Result(NavTarget.Status.STARTED, "com.waze")) { "Waze" })
    }

    @Test fun manifestDeclaresNavDeepLinkQueries() {
        val m = src("AndroidManifest.xml")
        for (p in listOf("com.waze", "com.google.android.apps.maps")) assertTrue(p, m.contains("<package android:name=\"$p\" />"))
        for (s in listOf("geo", "waze", "google.navigation", "https")) assertTrue(s, m.contains("android:scheme=\"$s\""))
    }
    @Test fun explicitGoogleMapsUsesDrivingDirections() {
        assertEquals("https://www.google.com/maps/dir/?api=1&destination=31.6688,34.5743&travelmode=driving",
            NavTarget.googleMapsWebUri(31.6688, 34.5743))
        val uris = NavTarget.googleMapsUris(31.6688, 34.5743)
        assertEquals("google.navigation:q=31.6688,34.5743&mode=d", uris[0])
        assertEquals(NavTarget.googleMapsWebUri(31.6688, 34.5743), uris[1])
        for (u in uris) {
            assertFalse(u, u.contains("waze") || u.startsWith("geo:"))
        }
    }
}
