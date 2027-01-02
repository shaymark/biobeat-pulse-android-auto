package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

class CarNavigationTest {
    private val self = "com.shaymark.aawebview"

    private data class FakeIntent(val action: String, val uri: String, var pkg: String? = null)

    private fun fake(spec: CarNavigation.Spec) =
        CarNavigation.build(spec, { a, u -> FakeIntent(a, u) }, { i, p -> i.pkg = p })

    @Test fun carWazeIntentTargetsWaze() {
        val i = fake(CarNavigation.carSpec(31.6688, 34.5743, NavTarget.WAZE, self))
        assertEquals("androidx.car.app.action.NAVIGATE", i.action)
        assertEquals("geo:0,0?q=31.6688,34.5743", i.uri)
        assertEquals("com.waze", i.pkg)
    }

    @Test fun carGoogleMapsIntentTargetsGoogleMaps() {
        val i = fake(CarNavigation.carSpec(32.0853, 34.7818, NavTarget.MAPS, self))
        assertEquals("androidx.car.app.action.NAVIGATE", i.action)
        assertEquals("geo:0,0?q=32.0853,34.7818", i.uri)
        assertEquals("com.google.android.apps.maps", i.pkg)
    }

    @Test fun phoneIntentsAreExplicitViewIntents() {
        val w = fake(CarNavigation.phoneSpec(31.6688, 34.5743, NavTarget.WAZE))
        assertEquals(FakeIntent("android.intent.action.VIEW", "https://waze.com/ul?ll=31.6688,34.5743&navigate=yes", "com.waze"), w)
        val g = fake(CarNavigation.phoneSpec(31.6688, 34.5743, NavTarget.MAPS))
        assertEquals(FakeIntent("android.intent.action.VIEW", "google.navigation:q=31.6688,34.5743&mode=d", "com.google.android.apps.maps"), g)
        for (p in listOf(NavTarget.WAZE, NavTarget.MAPS)) {
            for (u in NavTarget.urisFor(p, 31.6688, 34.5743, "מקלט")) assertFalse(u.startsWith("androidx"))
        }
    }

    @Test fun explicitSuccessDoesNotUseFallback() {
        val sent = mutableListOf<FakeIntent>()
        val r = CarNavigation.dispatch(CarNavigation.carAttempts(31.0, 34.0, NavTarget.MAPS, self), self,
            send = { sent += fake(it) })
        assertEquals(1, sent.size)
        assertEquals(NavTarget.MAPS, r?.pkg)
    }

    @Test fun rejectedExplicitIntentFallsBackToDefaultCarNavigation() {
        val tried = mutableListOf<FakeIntent>()
        val r = CarNavigation.dispatch(CarNavigation.carAttempts(31.0, 34.0, NavTarget.WAZE, self), self, send = {
            val i = fake(it)
            tried += i
            if (i.pkg != null) throw SecurityException("explicit target not allowed")
        })
        assertEquals(2, tried.size)
        assertEquals(FakeIntent("androidx.car.app.action.NAVIGATE", "geo:0,0?q=31.0,34.0", null), tried[1])
        assertNotNull(r)
        assertNull(r!!.pkg)
    }

    @Test fun allFailuresReturnNullForChooser() {
        var errors = 0
        val r = CarNavigation.dispatch(CarNavigation.carAttempts(31.0, 34.0, NavTarget.WAZE, self), self,
            send = { throw IllegalStateException("no app") }, onError = { _, _ -> errors++ })
        assertNull(r)
        assertEquals(2, errors)
    }

    @Test fun neverTargetsCarHubItself() {
        assertThrows(IllegalArgumentException::class.java) { CarNavigation.carSpec(31.0, 34.0, self, self) }
        val sent = mutableListOf<CarNavigation.Spec>()
        CarNavigation.dispatch(listOf(CarNavigation.Spec("androidx.car.app.action.NAVIGATE", "geo:0,0?q=31.0,34.0", self)), self,
            send = { sent += it })
        assertTrue(sent.isEmpty())
        assertEquals(listOf("com.waze", "com.google.android.apps.maps"),
            CarNavigation.choices(listOf(self, "com.waze", "com.google.android.apps.maps", "com.waze"), self))
    }

    @Test fun rejectsInvalidCoordinates() {
        for ((lat, lon) in listOf(91.0 to 34.0, 31.0 to 181.0, Double.NaN to 34.0, 31.0 to Double.POSITIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { CarNavigation.carSpec(lat, lon, NavTarget.WAZE, self) }
        }
    }

    @Test fun parsesReturnedNavigationAndRecognizesShelterPage() {
        val s = CarNavigation.carSpec(31.6688, 34.5743, NavTarget.WAZE, self)
        assertEquals(31.6688 to 34.5743, CarNavigation.parseDestination(s.action, s.uri))
        assertEquals(32.0 to 34.5, CarNavigation.parseDestination(s.action, "geo:32.0,34.5"))
        assertNull(CarNavigation.parseDestination("android.intent.action.MAIN", s.uri))
        assertNull(CarNavigation.parseDestination(s.action, "https://example.com"))
        assertTrue(CarNavigation.isShelterPage("https://car-hub-il.vercel.app/shelter/?alert=1"))
        assertTrue(CarNavigation.isShelterPage("https://car-hub-il.vercel.app/shelter/index.html"))
        assertFalse(CarNavigation.isShelterPage("https://car-hub-il.vercel.app/foodmap/"))
        assertFalse(CarNavigation.isShelterPage(null))
    }

    private fun src(rel: String) = listOf("src/main/$rel", "app/src/main/$rel").map(::File).first { it.exists() }

    @Test fun manifestDoesNotRegisterCarHubForNavigationOrGeo() {
        val f = DocumentBuilderFactory.newInstance()
        f.isNamespaceAware = true
        val doc = f.newDocumentBuilder().parse(src("AndroidManifest.xml"))
        val ns = "http://schemas.android.com/apk/res/android"
        val filters = doc.getElementsByTagName("intent-filter")
        assertTrue(filters.length > 0)
        for (i in 0 until filters.length) {
            val nodes = (filters.item(i) as org.w3c.dom.Element).childNodes
            for (j in 0 until nodes.length) {
                val e = nodes.item(j) as? org.w3c.dom.Element ?: continue
                val name = e.getAttributeNS(ns, "name")
                val scheme = e.getAttributeNS(ns, "scheme")
                assertNotEquals("androidx.car.app.action.NAVIGATE", name)
                assertNotEquals("android.intent.action.NAVIGATE", name)
                assertFalse("Car Hub must not handle $scheme:", scheme in listOf("geo", "geo.action", "google.navigation", "waze"))
            }
        }
    }

    @Test fun carPathUsesOnlyCarContextStartCarApp() {
        val s = src("java/com/shaymark/aawebview/CarNavigation.kt").readText()
        assertTrue(s.contains("car.startCarApp(intent(it))"))
        for (bad in listOf("startActivity(", "startActivities(", "startService(", "NavTarget.launch(", "NavTarget.startOnPhone(", "NavTarget.startOnCar(", "startGoogleMaps(", "loadUrl(")) {
            assertFalse("car navigation must not use $bad", s.contains(bad))
        }
    }
}
