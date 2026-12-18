package com.shaymark.aawebview

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LayoutMathTest {
    private val w = 1920; private val h = 720
    private val vis = intArrayOf(0, 0, 1700, 720)      // action strip area excluded on the right
    private val split = intArrayOf(600, 0, 1920, 720)  // Coolwalk split view

    @Test fun normalUsesVisibleArea() = assertArrayEquals(vis, LayoutMath.target(w, h, vis, null, false))
    @Test fun normalFallsBackToStable() = assertArrayEquals(split, LayoutMath.target(w, h, null, split, false))
    @Test fun normalNoAreasIsFull() = assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, null, null, false))
    @Test fun emptyVisibleIgnored() = assertArrayEquals(split, LayoutMath.target(w, h, intArrayOf(0, 0, 0, 0), split, false))
    @Test fun clampedToSurface() = assertArrayEquals(intArrayOf(0, 0, w, 700), LayoutMath.target(w, h, intArrayOf(-10, -5, 4000, 700), null, false))
    @Test fun fullscreenWithoutAreasIsWholeSurface() = assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, null, null, true))
    @Test fun fullscreenCoversThinActionStrip() = assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, vis, null, true))
    @Test fun fullscreenCoversThinStripOnAnySide() {
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, intArrayOf(150, 0, w, h), null, true))
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, intArrayOf(0, 60, w, h), null, true))
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, intArrayOf(0, 0, w, h - 90), null, true))
    }
    @Test fun fullscreenRespectsSplitView() {   // the other half belongs to another app: do not draw under it
        assertArrayEquals(split, LayoutMath.target(w, h, split, null, true))
        assertArrayEquals(split, LayoutMath.target(w, h, null, split, true))
        assertArrayEquals(intArrayOf(0, 0, 960, h), LayoutMath.target(w, h, intArrayOf(0, 0, 960, h), null, true))
    }
    @Test fun fullscreenSplitPlusStripKeepsSplitCutOnly() {
        // split cut on the left (600px) plus the strip at the right edge (220px = 11%): cover the strip, honour the cut
        assertArrayEquals(intArrayOf(600, 0, w, h), LayoutMath.target(w, h, intArrayOf(600, 0, 1700, h), null, true))
    }
    @Test fun fullscreenTakesLargerInsetOfBothAreas() {
        assertArrayEquals(split, LayoutMath.target(w, h, intArrayOf(0, 0, w, h), split, true))
        assertArrayEquals(split, LayoutMath.target(w, h, split, intArrayOf(0, 0, w, h), true))
    }
    @Test fun fullscreenHalfScreenSizedSurfaces() {   // the host may also hand us a smaller surface outright
        for ((sw, sh) in listOf(800 to 480, 640 to 720, 960 to 540)) {
            assertArrayEquals(intArrayOf(0, 0, sw, sh), LayoutMath.target(sw, sh, null, null, true))
            assertArrayEquals(intArrayOf(0, 0, sw, sh), LayoutMath.target(sw, sh, intArrayOf(0, 0, sw, sh), intArrayOf(0, 0, sw, sh), true))
        }
    }
    @Test fun fullscreenBogusAreasFallBackToWhole() {
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, intArrayOf(0, 0, 0, 0), intArrayOf(500, 0, 400, h), true))
    }
    @Test fun fullscreenAreaOutsideSurfaceIsClamped() = assertArrayEquals(split, LayoutMath.target(w, h, intArrayOf(600, -5, 4000, 900), null, true))
    @Test fun isSplitDetection() {
        assertFalse(LayoutMath.isSplit(w, h, vis, null))
        assertTrue(LayoutMath.isSplit(w, h, split, null))
    }
    @Test fun splitToFullAndBackRelayouts() {
        val full = intArrayOf(0, 0, w, h)
        assertTrue(LayoutMath.shouldRelayout(full, split, w, h, false, 0.10f))
        assertTrue(LayoutMath.shouldRelayout(split, full, w, h, false, 0.10f))
    }
    @Test fun smallStripChangeIgnoredUnlessForced() {
        val full = intArrayOf(0, 0, w, h)
        assertFalse(LayoutMath.shouldRelayout(full, vis, w, h, false, 0.2f))
        assertTrue(LayoutMath.shouldRelayout(full, vis, w, h, true, 0.2f))
    }
    @Test fun splitViewChangeApplies() = assertTrue(LayoutMath.shouldRelayout(intArrayOf(0, 0, w, h), split, w, h, false, 0.2f))
    @Test fun sameRectNeverRelayouts() = assertFalse(LayoutMath.shouldRelayout(vis.clone(), vis, w, h, true, 0.2f))

    // ---- 2.41: half-screen (narrow) surface, action strip / fullscreen button on the right ----
    @Test fun fullscreenHalfScreenRightStripIsChromeNotSplit() {
        for ((sw, sh) in listOf(400 to 480, 480 to 480, 534 to 480, 640 to 480)) {
            for (strip in listOf(72, 88, 120, 150)) {
                if (strip > sw * 0.36f || strip > sh * 0.40f) continue
                assertArrayEquals("$sw x $sh right strip $strip", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(0, 0, sw - strip, sh), null, true))
                assertArrayEquals("$sw x $sh right strip $strip (stable)", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(0, 0, sw, sh), intArrayOf(0, 0, sw - strip, sh), true))
                assertArrayEquals("$sw x $sh left strip $strip", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(strip, 0, sw, sh), null, true))
            }
        }
    }

    @Test fun fullscreenRealSplitStillRespectedAfter241() {
        // full-surface Coolwalk split: the other app takes ~1/3 or 1/2
        assertArrayEquals(intArrayOf(600, 0, 1920, 720), LayoutMath.target(1920, 720, intArrayOf(600, 0, 1920, 720), null, true))
        assertArrayEquals(intArrayOf(0, 0, 1280, 720), LayoutMath.target(1920, 720, intArrayOf(0, 0, 1280, 720), null, true))
        assertArrayEquals(intArrayOf(0, 0, 960, 720), LayoutMath.target(1920, 720, intArrayOf(0, 0, 960, 720), null, true))
        assertArrayEquals(intArrayOf(420, 0, 1280, 720), LayoutMath.target(1280, 720, intArrayOf(420, 0, 1280, 720), null, true))
        // split cut on the left + right strip on a wide surface: keep the split cut, cover the strip
        assertArrayEquals(intArrayOf(600, 0, 1920, 720), LayoutMath.target(1920, 720, intArrayOf(600, 0, 1700, 720), null, true))
    }

    @Test fun halfScreenRightStripInsetsForHud() {
        // the HUD vars still report the right strip so floating buttons move clear of it; the WebView stays full
        val i = VisibleAreaInsets.compute(480, 480, intArrayOf(0, 72, 392, 480), intArrayOf(0, 0, 480, 480), 1f, true)
        assertEquals(88f, i.right); assertEquals(72f, i.top); assertEquals(0f, i.left)
        val t = LayoutMath.target(480, 480, intArrayOf(0, 72, 392, 480), null, true)
        assertEquals(0, t[0]); assertEquals(480, t[2]); assertEquals(480, t[3])
    }
}
