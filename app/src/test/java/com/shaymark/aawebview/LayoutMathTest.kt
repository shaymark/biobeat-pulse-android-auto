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

    // ---- 2.42: Coolwalk split-screen where visibleArea covers our card and stableArea also excludes the right ActionStrip ----
    @Test fun fullscreenCoolwalkLeftHalfRightStripHasNoRightGap() {
        // Full-screen surface 1920x720, our app in left half 0..960, other app in right half 960..1920.
        // ActionStrip (120px) sits on the right edge of our card (840..960).
        val visCard = intArrayOf(0, 0, 960, 720)
        val stableCard = intArrayOf(0, 0, 840, 720)
        // Non-fullscreen has no right gap:
        assertArrayEquals(visCard, LayoutMath.target(1920, 720, visCard, stableCard, false))
        // Fullscreen must ALSO fill 0..960 with zero right gap (never intersect down to 840):
        assertArrayEquals(visCard, LayoutMath.target(1920, 720, visCard, stableCard, true))
        // Same on a 1280x720 surface with our card at 0..760 and a 110px right strip (stable 0..650):
        assertArrayEquals(intArrayOf(0, 0, 760, 720),
            LayoutMath.target(1280, 720, intArrayOf(0, 0, 760, 720), intArrayOf(0, 0, 650, 720), true))
        // Symmetric: our app in the right half 520..1280, left strip 110px (stable 630..1280):
        assertArrayEquals(intArrayOf(520, 0, 1280, 720),
            LayoutMath.target(1280, 720, intArrayOf(520, 0, 1280, 720), intArrayOf(630, 0, 1280, 720), true))
        // HUD safe insets still report the 120px right strip relative to content 0..960:
        val merged = intArrayOf(0, 0, 840, 720)
        val ins = VisibleAreaInsets.compute(1920, 720, merged, visCard, 1f, true)
        assertEquals(120f, ins.right); assertEquals(0f, ins.left)
    }

    @Test fun fullscreenNeverSmallerThanNonFullscreenOnStripDiff() {
        val cases = listOf(
            Triple(1920 to 720, intArrayOf(0, 0, 960, 720), intArrayOf(0, 0, 840, 720)),
            Triple(1600 to 900, intArrayOf(0, 0, 880, 900), intArrayOf(0, 0, 760, 900)),
            Triple(800 to 480, intArrayOf(0, 0, 800, 480), intArrayOf(0, 0, 700, 480)),
            Triple(480 to 480, intArrayOf(0, 0, 480, 480), intArrayOf(0, 0, 360, 480)),
        )
        for ((sz, v, st) in cases) {
            val norm = LayoutMath.target(sz.first, sz.second, v, st, false)
            val fs = LayoutMath.target(sz.first, sz.second, v, st, true)
            assertTrue("left", fs[0] <= norm[0]); assertTrue("top", fs[1] <= norm[1])
            assertTrue("right", fs[2] >= norm[2]); assertTrue("bottom", fs[3] >= norm[3])
        }
    }

    @Test fun expandsDetectsStripFadeOut() {
        assertTrue(LayoutMath.expands(intArrayOf(0, 0, 840, 720), intArrayOf(0, 0, 960, 720)))
        assertFalse(LayoutMath.expands(intArrayOf(0, 0, 960, 720), intArrayOf(0, 0, 840, 720)))
        assertFalse(LayoutMath.expands(intArrayOf(0, 0, 960, 720), intArrayOf(0, 0, 960, 720)))
    }

    // ---- 2.44: small car screen (800x480, 800x440, 720x400) top ActionStrip (72..140px = 15..35% of h) ----
    @Test fun fullscreenSmallScreenTopActionStripSnapsToZero() {
        for ((sw, sh) in listOf(800 to 480, 800 to 440, 720 to 400)) {
            for (topBar in listOf(72, 96, 120, 140)) {
                assertArrayEquals("$sw x $sh topBar $topBar (visible)", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(0, topBar, sw, sh), null, true))
                assertArrayEquals("$sw x $sh topBar $topBar (stable)", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(0, 0, sw, sh), intArrayOf(0, topBar, sw, sh), true))
                assertArrayEquals("$sw x $sh topBar $topBar (both)", intArrayOf(0, 0, sw, sh),
                    LayoutMath.target(sw, sh, intArrayOf(0, topBar, sw, sh), intArrayOf(0, topBar, sw, sh), true))
            }
        }
        // 480x480 half-screen with 72px top strip and 88px right strip fills full 480x480
        assertArrayEquals(intArrayOf(0, 0, 480, 480),
            LayoutMath.target(480, 480, intArrayOf(0, 72, 392, 480), null, true))
        // HUD safe insets still report the top strip so floating buttons stay clear of the exit button
        val ins = VisibleAreaInsets.compute(800, 480, intArrayOf(0, 110, 800, 480), intArrayOf(0, 0, 800, 480), 1f, true)
        assertEquals(110f, ins.top); assertEquals(0f, ins.bottom)
        // Genuine vertical 50% split on a tall portrait screen is still respected (> 36% of height)
        assertArrayEquals(intArrayOf(0, 512, 768, 1024),
            LayoutMath.target(768, 1024, intArrayOf(0, 512, 768, 1024), null, true))
    }
}
