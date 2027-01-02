package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** 2.54: every navigation screen uses one shared launcher, with explicit packages and no chooser. */
class ShelterCarNavigationTest {
    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel").map(::File).first { it.exists() }.readText()

    private fun method(source: String, signature: String): String {
        val start = source.indexOf(signature)
        assertTrue("missing $signature", start >= 0)
        val next = source.indexOf("@JavascriptInterface", start + signature.length)
        return source.substring(start, if (next < 0) source.length else next)
    }

    @Test fun shelterWazeButtonUsesTheSameCarPathAsTheFoodTile() {
        val bridge = src("java/com/shaymark/aawebview/CarServices.kt")
        val nav = method(bridge, "fun navigate(")
        assertTrue(nav.contains("sharedNavigation(\"waze\", lat, lon, name)"))
        val shared = bridge.substring(bridge.indexOf("private fun sharedNavigation("), bridge.indexOf("fun navigateWith("))
        assertTrue(shared.contains("NavTarget.startSelected("))
        assertTrue(shared.contains("r.owns(webView)"))
        assertFalse(shared.contains("startCarApp"))
        assertEquals(NavTarget.Route.CAR_WAZE, NavTarget.route("waze", true))
        assertEquals(NavTarget.Route.PHONE_WAZE, NavTarget.route("waze", false))
    }

    @Test fun shelterGoogleMapsButtonUsesExplicitCarRouteAndKeepsPhoneRoute() {
        val g = method(src("java/com/shaymark/aawebview/CarServices.kt"), "fun navigateGoogleMaps(")
        assertTrue(g.contains("sharedNavigation(\"google\", lat, lon,"))
        assertEquals(NavTarget.Route.CAR_GOOGLE, NavTarget.route("google", true))
        assertEquals(NavTarget.Route.PHONE_GOOGLE, NavTarget.route("google", false))

        val n = src("java/com/shaymark/aawebview/NavTarget.kt")
        val f = n.substring(n.indexOf("fun startGoogleMapsOnCar("), n.indexOf("fun startOnCar("))
        assertTrue(f.contains("Intent(Intent.ACTION_VIEW, Uri.parse(spec.uri)).setPackage(spec.pkg)"))
        assertTrue(f.contains("startOnPhoneDisplay(car, i)"))
        assertTrue(f.contains("launch(car, lat, lon, label, allowChooser = false)"))
        assertFalse(f.contains("startCarApp"))
        assertFalse(f.contains("createChooser"))

        val shared = n.substring(n.indexOf("fun startSelected("))
        for (call in listOf("Route.CAR_WAZE -> startOnCar(", "Route.PHONE_WAZE -> startOnPhone(",
            "Route.CAR_GOOGLE -> startGoogleMapsOnCar(", "Route.PHONE_GOOGLE ->")) {
            assertTrue(call, shared.contains(call))
        }
        assertTrue(shared.contains("startGoogleMaps(ctx, lat, lon, loadInWebView)"))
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
        val js = src("assets/hub/common/navchoice.js")
        assertTrue(js.contains("a.navigateWith(app, c.lat, c.lon, name)"))
        assertTrue(js.contains("a.navigateGoogleMaps(c.lat, c.lon)"))
    }

    @Test fun everyNavigationScreenOffersOneButtonAndSharedPicker() {
        val screens = listOf(
            Triple("shelter/index.html", "shelter/shelter.js", "cNav"),
            Triple("foodmap/index.html", "foodmap/food.js", "cNav"),
            Triple("parking/index.html", "parking/pk.js", "navBtn"),
            Triple("poi/all.html", "poi/all.js", "dNav"),
        )
        for ((htmlPath, jsPath, id) in screens) {
            val html = src("assets/hub/$htmlPath")
            val js = src("assets/hub/$jsPath")
            val buttons = Regex("""<button[^>]*class="btn ch-navbtn"[^>]*>🧭 נווט</button>""").findAll(html).toList()
            assertEquals(htmlPath, 1, buttons.size)
            assertTrue(htmlPath, buttons.single().value.contains("id=\"$id\""))
            assertTrue(htmlPath, buttons.single().value.contains("aria-haspopup=\"dialog\""))
            val helper = html.indexOf("/common/navchoice.js")
            assertTrue(htmlPath, helper >= 0 && helper < html.indexOf("/$jsPath"))
            if (jsPath.startsWith("parking/")) {
                assertTrue(js.contains("window.CarNav.choose("))
                assertTrue(js.contains("'הרכב שלי', parkNav"))
                assertTrue(js.contains("B.pkNavigate(app)"))
            } else if (jsPath.startsWith("shelter/")) {
                assertTrue(js.contains("window.CarNav.bind($('cNav')"))
            } else {
                assertTrue(jsPath, js.contains("window.CarNav.bind($('$id')"))
            }
            assertFalse(jsPath, js.contains("'geo:'"))
        }
        val shelter = src("assets/hub/shelter/shelter.js")
        assertEquals(1, Regex("""data-nav=""").findAll(shelter).count())
        assertTrue(shelter.contains("🧭 נווט</button>"))
        assertTrue(shelter.contains("window.CarNav.ask("))

        val hub = listOf("src/main/assets/hub", "app/src/main/assets/hub").map(::File).first { it.isDirectory }
        val old = hub.walkTopDown().filter { it.isFile && it.extension in listOf("html", "js") }.filter {
            val t = it.readText()
            t.contains("נווט עם Waze") || t.contains("נווט עם Google Maps")
        }.map { it.relativeTo(hub).path }.toList()
        assertEquals(emptyList<String>(), old)
    }

    @Test fun pickerAsksEveryTimeAndUsesExistingLauncher() {
        val js = src("assets/hub/common/navchoice.js")
        assertTrue(js.contains("min-height:max(64px,10vh)"))
        assertTrue(js.contains("'Waze', function () { choose('waze'); }"))
        assertTrue(js.contains("'Google Maps', function () { choose('google'); }"))
        assertTrue(js.contains("'ביטול', null"))
        val picker = js.substring(js.indexOf("function openPicker("), js.indexOf("document.addEventListener('keydown'"))
        assertTrue(picker.indexOf("closePicker();", picker.indexOf("button(cls")) < picker.indexOf("if (action) action();"))
        assertTrue(js.contains("function (app) { if (!go(app, snapshot)) unavailable(); }"))
        assertTrue(js.contains("ask(getDest(), el)"))
        assertFalse(js.contains("localStorage"))
        assertFalse(js.contains("startCarApp"))
        assertFalse(js.contains("createChooser"))
        // The chosen app still reaches the native launcher, which handles a locked phone.
        val native = src("java/com/shaymark/aawebview/NavTarget.kt")
        assertTrue(native.contains("if (isPhoneLocked(car)) return notifyLockedNav(car, true, lat, lon, label)"))
        assertTrue(native.contains("if (isPhoneLocked(car)) return notifyLockedNav(car, false, lat, lon, label)"))
    }

    @Test fun sharedLauncherNeverUsesChooserOrUnknownApp() {
        for (car in listOf(false, true)) {
            assertEquals(NavTarget.Route.INVALID, NavTarget.route("", car))
            assertEquals(NavTarget.Route.INVALID, NavTarget.route("com.shaymark.aawebview", car))
        }
        assertFalse(NavTarget.validDestination(Double.NaN, 34.0))
        assertFalse(NavTarget.validDestination(91.0, 34.0))
        assertTrue(NavTarget.validDestination(31.6, 34.5))
        assertFalse(src("java/com/shaymark/aawebview/NavTarget.kt").contains("Intent.createChooser"))
        val bridge = src("java/com/shaymark/aawebview/CarServices.kt")
        val parking = method(bridge, "fun pkNavigate(")
        assertTrue(parking.contains("Parking.navigationDestination()"))
        assertTrue(parking.contains("NavTarget.startSelected("))
    }
}
