package com.shaymark.aawebview

import org.junit.Assert.assertArrayEquals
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
    @Test fun fullscreenAlwaysWholeSurface() {
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, vis, split, true))
        assertArrayEquals(intArrayOf(0, 0, w, h), LayoutMath.target(w, h, null, null, true))
    }
    @Test fun smallStripChangeIgnoredUnlessForced() {
        val full = intArrayOf(0, 0, w, h)
        assertFalse(LayoutMath.shouldRelayout(full, vis, w, h, false, 0.2f))
        assertTrue(LayoutMath.shouldRelayout(full, vis, w, h, true, 0.2f))
    }
    @Test fun splitViewChangeApplies() = assertTrue(LayoutMath.shouldRelayout(intArrayOf(0, 0, w, h), split, w, h, false, 0.2f))
    @Test fun sameRectNeverRelayouts() = assertFalse(LayoutMath.shouldRelayout(vis.clone(), vis, w, h, true, 0.2f))
}
