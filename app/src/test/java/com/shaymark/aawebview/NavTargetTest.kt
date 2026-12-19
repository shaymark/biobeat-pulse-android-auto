package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** 2.43: «נווט» target order – Waze first, then Google Maps, then others; never CarHub itself. */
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
}
