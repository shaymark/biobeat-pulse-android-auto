package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Verifies Android TV system screensaver (DreamService) integration:
 * - AndroidManifest declares CarHubDreamService with BIND_DREAM_SERVICE, DreamService intent filter, and meta-data
 * - AndroidManifest declares DreamSettingsActivity
 * - res/xml/carhub_dream.xml exists and references DreamSettingsActivity
 * - DreamPrefs sanitizes scenes, serializes JSON, and builds /virtual-window/?dream=1 URLs
 */
class DreamServiceTest {

    private fun appDir(): File {
        val cwd = File(System.getProperty("user.dir") ?: ".")
        return if (File(cwd, "src/main/AndroidManifest.xml").exists()) cwd
        else File(cwd, "app")
    }

    @Test
    fun manifest_registersCarHubDreamServiceAndSettingsActivity() {
        val xml = File(appDir(), "src/main/AndroidManifest.xml").readText()
        assertTrue("Manifest must declare .CarHubDreamService", xml.contains("android:name=\".CarHubDreamService\""))
        assertTrue("DreamService must require BIND_DREAM_SERVICE permission", xml.contains("android.permission.BIND_DREAM_SERVICE"))
        assertTrue("DreamService must declare DreamService intent action", xml.contains("android.service.dreams.DreamService"))
        assertTrue("DreamService must declare android.service.dream meta-data", xml.contains("android:name=\"android.service.dream\""))
        assertTrue("DreamService meta-data must reference @xml/carhub_dream", xml.contains("android:resource=\"@xml/carhub_dream\""))
        assertTrue("Manifest must declare .DreamSettingsActivity", xml.contains("android:name=\".DreamSettingsActivity\""))
    }

    @Test
    fun dreamXml_existsAndPointsToDreamSettingsActivity() {
        val f = File(appDir(), "src/main/res/xml/carhub_dream.xml")
        assertTrue("res/xml/carhub_dream.xml must exist", f.exists())
        val xml = f.readText()
        assertTrue("carhub_dream.xml must have <dream root", xml.contains("<dream"))
        assertTrue("carhub_dream.xml must point to DreamSettingsActivity", xml.contains("com.shaymark.aawebview/.DreamSettingsActivity"))
    }

    @Test
    fun dreamPrefs_sanitizesSceneAndBuildsUrl() {
        assertEquals("aquarium", DreamPrefs.sanitizeScene(null))
        assertEquals("aquarium", DreamPrefs.sanitizeScene(""))
        assertEquals("aquarium", DreamPrefs.sanitizeScene("unknown_scene"))
        assertEquals("stars", DreamPrefs.sanitizeScene("  STARS  "))
        assertEquals("fireplace", DreamPrefs.sanitizeScene("fireplace"))

        val url1 = DreamPrefs.buildDreamUrl(
            "https://car-hub-il.vercel.app/",
            DreamPrefs.Config(scene = "lake", showClock = true, autoCycle = false),
        )
        assertEquals("https://car-hub-il.vercel.app/virtual-window/?dream=1&scene=lake&clock=1&cycle=0", url1)

        val url2 = DreamPrefs.buildDreamUrl(
            "https://car-hub-il.vercel.app",
            DreamPrefs.Config(scene = "bad", showClock = false, autoCycle = true),
        )
        assertEquals("https://car-hub-il.vercel.app/virtual-window/?dream=1&scene=aquarium&clock=0&cycle=1", url2)

        assertEquals(
            "{\"scene\":\"rain\",\"showClock\":false,\"autoCycle\":true}",
            DreamPrefs.toJson(DreamPrefs.Config(scene = "rain", showClock = false, autoCycle = true)),
        )
    }
}
