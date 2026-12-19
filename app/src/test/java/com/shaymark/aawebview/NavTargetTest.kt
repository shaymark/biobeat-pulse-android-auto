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
        assertEquals("waze://?ll=32.0853,34.7818&navigate=yes", uris[0])
        assertEquals("https://waze.com/ul?ll=32.0853,34.7818&navigate=yes", uris[1])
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
        assertEquals(listOf(custom), NavTarget.urisFor(NavTarget.MAPS, 32.0, 34.7, "Car", custom))
    }

    @Test fun doesNotCallStartCarAppWhichThrowsSecurityExceptionOrLoopsToSelf() {
        val src = listOf("src/main/java/com/shaymark/aawebview/NavTarget.kt", "app/src/main/java/com/shaymark/aawebview/NavTarget.kt")
            .map(::File).first { it.exists() }.readText()
        assertFalse("must not call car.startCarApp", src.contains("car.startCarApp("))
    }
}
