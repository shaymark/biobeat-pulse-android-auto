package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * 2.21 guard: the car action-strip icons must be sent as bitmaps. The Android Auto host caches resource icons by id
 * across updates, so in 2.20 (one drawable added → ids shifted) Home showed a stale square.
 */
class StripIconRulesTest {
    private val src: String by lazy {
        listOf("src/main/java/com/shaymark/aawebview/WebScreen.kt", "app/src/main/java/com/shaymark/aawebview/WebScreen.kt")
            .map(::File).first { it.exists() }.readText()
    }

    @Test fun stripIconsGoThroughBitmapHelper() {
        assertEquals("createWithResource only as the icon() fallback", 1, Regex("createWithResource").findAll(src).count())
        assertTrue(src.contains("IconCompat.createWithBitmap"))
        for (d in listOf("ic_home", "ic_refresh", "ic_look", "ic_walk", "ic_fullscreen", "ic_fullscreen_exit"))
            assertTrue("$d via icon()", src.contains("icon(R.drawable.$d)") || src.contains("R.drawable.$d else") || src.contains("else R.drawable.$d"))
    }

    @Test fun mainStripHasAtMostFourActions() {   // NavigationTemplate action strip limit
        val line = src.lines().first { it.contains(".setActionStrip(ActionStrip.Builder().addAction(home)") }
        val n = Regex("addAction\\(").findAll(line).count()
        assertTrue("4 max, got $n", n in 1..4)
        assertTrue(line.contains("addAction(full)"))
    }

    @Test fun fullscreenExitIsIconOnly() {   // 2.26: no «יציאה» title on the fullscreen exit action
        val block = src.substring(src.indexOf("if (renderer.isFullscreen())"), src.indexOf("val reload"))
        assertTrue("exit icon kept", block.contains("icon(R.drawable.ic_fullscreen_exit)"))
        assertTrue("no title on the exit action", !block.contains("setTitle"))
        assertTrue("exit still exits", block.contains("renderer.exitFullscreen()"))
    }
}
