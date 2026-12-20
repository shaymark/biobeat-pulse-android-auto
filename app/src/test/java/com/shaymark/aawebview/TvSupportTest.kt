package com.shaymark.aawebview

import android.view.KeyEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer

/**
 * Verifies Android TV / Google TV compatibility:
 * - Manifest Leanback launcher, banner, and optional hardware features
 * - 320x180 xhdpi TV banner PNG asset
 * - D-pad / TV remote key mapping, JS dispatch snippets, and double-Back exit guard
 */
class TvSupportTest {

    private fun appDir(): File {
        val cwd = File(System.getProperty("user.dir") ?: ".")
        return if (File(cwd, "src/main/AndroidManifest.xml").exists()) cwd
        else File(cwd, "app")
    }

    @Test
    fun manifest_hasLeanbackAndOptionalHardwareFeatures() {
        val xml = File(appDir(), "src/main/AndroidManifest.xml").readText()
        val requiredOptionalFeatures = listOf(
            "android.software.leanback",
            "android.hardware.touchscreen",
            "android.hardware.faketouch",
            "android.hardware.location",
            "android.hardware.location.gps",
            "android.hardware.location.network",
            "android.hardware.microphone",
            "android.hardware.bluetooth",
            "android.hardware.screen.landscape",
        )
        for (feature in requiredOptionalFeatures) {
            assertTrue(
                "Manifest must declare $feature with android:required=\"false\"",
                xml.contains("android:name=\"$feature\" android:required=\"false\""),
            )
        }
    }

    @Test
    fun manifest_hasTvBannerAndLeanbackLauncherActivity() {
        val xml = File(appDir(), "src/main/AndroidManifest.xml").readText()
        assertTrue("Manifest must declare android:banner=\"@drawable/tv_banner\"", xml.contains("android:banner=\"@drawable/tv_banner\""))
        assertTrue("Manifest must declare .TvActivity", xml.contains("android:name=\".TvActivity\""))
        assertTrue("Manifest must declare LEANBACK_LAUNCHER category", xml.contains("android.intent.category.LEANBACK_LAUNCHER"))
        assertTrue("TvActivity must request landscape orientation", xml.contains("android:screenOrientation=\"landscape\""))
        // Existing phone + Android Auto entry points stay intact
        assertTrue("PhoneActivity must remain in manifest", xml.contains("android:name=\".PhoneActivity\""))
        assertTrue("WebCarAppService must remain in manifest", xml.contains("android:name=\".WebCarAppService\""))
    }

    @Test
    fun tvBannerPng_existsAndIs320x180() {
        val banner = File(appDir(), "src/main/res/drawable-xhdpi/tv_banner.png")
        assertTrue("tv_banner.png must exist in drawable-xhdpi", banner.exists())
        val bytes = banner.readBytes()
        assertTrue("tv_banner.png must be a valid PNG (>= 24 bytes)", bytes.size >= 24)
        // PNG signature: 89 50 4E 47 0D 0A 1A 0A
        assertEquals(0x89.toByte(), bytes[0])
        assertEquals(0x50.toByte(), bytes[1])
        assertEquals(0x4E.toByte(), bytes[2])
        assertEquals(0x47.toByte(), bytes[3])
        // IHDR width & height at bytes 16..23 (big-endian)
        val width = ByteBuffer.wrap(bytes, 16, 4).int
        val height = ByteBuffer.wrap(bytes, 20, 4).int
        assertEquals("TV banner width must be 320px", 320, width)
        assertEquals("TV banner height must be 180px", 180, height)
    }

    @Test
    fun dpadKeyMapping_coversDirectionsSelectBackAndMedia() {
        assertEquals(TvDpadHelper.KeyAction.NAVIGATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_DPAD_UP))
        assertEquals(TvDpadHelper.KeyAction.NAVIGATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_DPAD_DOWN))
        assertEquals(TvDpadHelper.KeyAction.NAVIGATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_DPAD_LEFT))
        assertEquals(TvDpadHelper.KeyAction.NAVIGATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_DPAD_RIGHT))

        assertEquals(TvDpadHelper.Direction.UP, TvDpadHelper.directionOf(KeyEvent.KEYCODE_DPAD_UP))
        assertEquals(TvDpadHelper.Direction.DOWN, TvDpadHelper.directionOf(KeyEvent.KEYCODE_DPAD_DOWN))
        assertEquals(TvDpadHelper.Direction.LEFT, TvDpadHelper.directionOf(KeyEvent.KEYCODE_DPAD_LEFT))
        assertEquals(TvDpadHelper.Direction.RIGHT, TvDpadHelper.directionOf(KeyEvent.KEYCODE_DPAD_RIGHT))
        assertNull(TvDpadHelper.directionOf(KeyEvent.KEYCODE_DPAD_CENTER))

        assertEquals(TvDpadHelper.KeyAction.ACTIVATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_DPAD_CENTER))
        assertEquals(TvDpadHelper.KeyAction.ACTIVATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_ENTER))
        assertEquals(TvDpadHelper.KeyAction.ACTIVATE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_NUMPAD_ENTER))

        assertEquals(TvDpadHelper.KeyAction.BACK, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_BACK))
        assertEquals(TvDpadHelper.KeyAction.BACK, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_ESCAPE))

        assertEquals(TvDpadHelper.KeyAction.MEDIA_PLAY_PAUSE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        assertEquals(TvDpadHelper.KeyAction.MEDIA_PLAY_PAUSE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_MEDIA_PLAY))
        assertEquals(TvDpadHelper.KeyAction.MEDIA_PLAY_PAUSE, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_MEDIA_PAUSE))
        assertEquals(TvDpadHelper.KeyAction.MEDIA_NEXT, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_MEDIA_NEXT))
        assertEquals(TvDpadHelper.KeyAction.MEDIA_PREV, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_MEDIA_PREVIOUS))

        assertEquals(TvDpadHelper.KeyAction.PASS_THROUGH, TvDpadHelper.mapKeyCode(KeyEvent.KEYCODE_VOLUME_UP))
    }

    @Test
    fun exitGuard_requiresDoubleBackWithinWindow() {
        val guard = TvDpadHelper.ExitGuard(windowMs = 2000L)
        assertEquals(TvDpadHelper.ExitDecision.PROMPT, guard.onHomeBack(1000L))
        assertEquals(TvDpadHelper.ExitDecision.EXIT, guard.onHomeBack(2500L))
        // After exit, next press prompts again
        assertEquals(TvDpadHelper.ExitDecision.PROMPT, guard.onHomeBack(3000L))
        // Outside window (> 2000ms) prompts again
        assertEquals(TvDpadHelper.ExitDecision.PROMPT, guard.onHomeBack(5500L))
        // Reset clears pending press
        guard.reset()
        assertEquals(TvDpadHelper.ExitDecision.PROMPT, guard.onHomeBack(6000L))
    }

    @Test
    fun injectScriptAndDispatchSnippets_areWellFormed() {
        assertNotNull(TvDpadHelper.INJECT_JS)
        assertTrue(TvDpadHelper.INJECT_JS.contains("window.__aaTv = true"))
        assertTrue(TvDpadHelper.INJECT_JS.contains("window.__aaTvMove"))
        assertTrue(TvDpadHelper.INJECT_JS.contains("window.__aaTvActivate"))
        assertTrue(TvDpadHelper.INJECT_JS.contains("window.__aaTvMedia"))
        assertTrue(TvDpadHelper.moveJs(TvDpadHelper.Direction.RIGHT).contains("'right'"))
        assertTrue(TvDpadHelper.activateJs().contains("__aaTvActivate"))
        assertTrue(TvDpadHelper.mediaJs("play_pause").contains("'play_pause'"))
    }
}
