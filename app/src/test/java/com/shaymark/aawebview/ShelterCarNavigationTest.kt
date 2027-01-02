package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** 2.53: shelter navigation in Android Auto uses the food-tile path (NavTarget.startOnCar), with no chooser. */
class ShelterCarNavigationTest {
    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel").map(::File).first { it.exists() }.readText()

    private fun method(source: String, signature: String): String {
        val start = source.indexOf(signature)
        assertTrue("missing $signature", start >= 0)
        val next = source.indexOf("@JavascriptInterface", start + signature.length)
        return source.substring(start, if (next < 0) source.length else next)
    }

    @Test fun shelterWazeButtonUsesTheSameCarPathAsTheFoodTile() {
        val nav = method(src("java/com/shaymark/aawebview/CarServices.kt"), "fun navigate(")
        assertTrue(nav.contains("if (car != null && !PhoneActivity.visible) NavTarget.startOnCar(car, lat, lon, name.take(80))"))
        assertTrue(nav.contains("else NavTarget.startOnPhone(webView.context, lat, lon, name.take(80))"))
        assertFalse(nav.contains("CarNavigation"))
        assertFalse(nav.contains("startCarApp"))
        assertFalse(nav.contains("isShelterPage"))
    }

    @Test fun shelterGoogleMapsButtonUsesFoodTilePathOnlyInTheCar() {
        val g = method(src("java/com/shaymark/aawebview/CarServices.kt"), "fun navigateGoogleMaps(")
        assertTrue(g.contains("if (callerIsCar() && car != null)"))
        assertTrue(g.contains("NavTarget.startOnCar(car, lat, lon,"))
        assertTrue("phone keeps the explicit Google Maps launch", g.contains("NavTarget.startGoogleMaps(webView.context, lat, lon)"))
        assertFalse(g.contains("startCarApp"))
        assertFalse(g.contains("CarNavigation"))
        val carBranch = g.substring(g.indexOf("if (callerIsCar() && car != null)"), g.indexOf("} else {"))
        assertFalse(carBranch.contains("startGoogleMaps"))
    }

    @Test fun chooserAndIncomingNavigationHandlerAreGone() {
        val main = listOf("src/main/java/com/shaymark/aawebview", "app/src/main/java/com/shaymark/aawebview").map(::File).first { it.isDirectory }
        val hits = main.walkTopDown().filter { it.extension == "kt" }.filter {
            val t = it.readText()
            t.contains("CarNavigation") || t.contains("ChooserScreen") || t.contains("startCarApp(")
        }.map { it.name }.toList()
        assertEquals(emptyList<String>(), hits)
        val session = src("java/com/shaymark/aawebview/WebCarAppService.kt")
        assertFalse(session.contains("onNewIntent"))
        assertFalse(session.contains("onIncoming"))
    }

    @Test fun carLaunchStillGoesToThePhoneDisplayWithExplicitPackages() {
        val s = src("java/com/shaymark/aawebview/NavTarget.kt")
        assertTrue(s.contains("setLaunchDisplayId(Display.DEFAULT_DISPLAY)"))
        assertTrue(s.contains("Intent(Intent.ACTION_VIEW, Uri.parse(u)).setPackage(pkg)"))
        assertEquals(listOf("com.waze", "com.google.android.apps.maps"),
            NavTarget.order(listOf("com.google.android.apps.maps", "com.shaymark.aawebview", "com.waze"), "com.shaymark.aawebview"))
    }

    @Test fun phoneGoogleMapsStaysExplicit() {
        assertEquals("google.navigation:q=31.6688,34.5743&mode=d", NavTarget.googleMapsUris(31.6688, 34.5743)[0])
        val js = src("assets/hub/shelter/shelter.js")
        assertTrue(js.contains("a.navigateGoogleMaps(sel.lat, sel.lon)"))
        assertTrue(js.contains("navInApp(sel)"))
    }
}
