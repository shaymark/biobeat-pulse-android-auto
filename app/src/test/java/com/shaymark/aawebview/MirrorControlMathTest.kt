package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Car tap / drag on the mirror frame -> phone screen pixel (letterbox, rotation, edges). */
class MirrorControlMathTest {
    private val eps = 1e-6

    // Wide car frame 1920x720, S24 portrait capture 590x1280 -> picture 332x720 centered (pillarbox 794 px each side).
    @Test fun centerTapMapsToPhoneCenter() {
        val n = MirrorMath.boxToContent(1920, 720, 590, 1280, 0.5, 0.5)!!
        assertEquals(0.5, n[0], eps); assertEquals(0.5, n[1], eps)
        val p = MirrorMath.toScreen(n[0], n[1], 1080, 2340, 590, 1280)!!
        assertEquals(540f, p[0], 0.01f); assertEquals(1170f, p[1], 0.01f)
    }

    @Test fun tapOnBlackBarIsIgnored() {
        assertNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.1, 0.5))
        assertNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.9, 0.5))
    }

    @Test fun pillarboxEdges() {
        // left edge of the picture is at x = 794 px of 1920
        val l = MirrorMath.boxToContent(1920, 720, 590, 1280, 794.0 / 1920, 0.0)!!
        assertEquals(0.0, l[0], 1e-3); assertEquals(0.0, l[1], eps)
        val r = MirrorMath.boxToContent(1920, 720, 590, 1280, 1126.0 / 1920, 1.0)!!
        assertEquals(1.0, r[0], 1e-3); assertEquals(1.0, r[1], eps)
    }

    @Test fun letterboxTopBottom() {
        // Landscape phone 1280x590 in a 800x1000 frame -> picture 800x369, bars of 315.5 px above and below.
        assertNull(MirrorMath.boxToContent(800, 1000, 1280, 590, 0.5, 0.1))
        val n = MirrorMath.boxToContent(800, 1000, 1280, 590, 0.25, 0.5)!!
        assertEquals(0.25, n[0], eps); assertEquals(0.5, n[1], 1e-3)
    }

    @Test fun quarterPointPortrait() {
        // picture x range 794..1126 (332 px); a tap at 794+83 = quarter width
        val n = MirrorMath.boxToContent(1920, 720, 590, 1280, 877.0 / 1920, 0.25)!!
        assertEquals(0.25, n[0], 1e-3); assertEquals(0.25, n[1], eps)
        val p = MirrorMath.toScreen(n[0], n[1], 1080, 2340, 590, 1280)!!
        assertEquals(270f, p[0], 1f); assertEquals(585f, p[1], 1f)
    }

    @Test fun landscapeRotationMapsToRotatedScreen() {
        val n = MirrorMath.boxToContent(1920, 720, 1280, 590, 0.5, 0.5)!!
        val p = MirrorMath.toScreen(n[0], n[1], 2340, 1080, 1280, 590)!!
        assertEquals(1170f, p[0], 1f); assertEquals(540f, p[1], 1f)
    }

    @Test fun orientationMismatchDuringRotationIsDropped() {
        assertNull(MirrorMath.toScreen(0.5, 0.5, 2340, 1080, 590, 1280))
        assertNull(MirrorMath.toScreen(0.5, 0.5, 1080, 2340, 1280, 590))
    }

    @Test fun screenEdgesClampInside() {
        val p = MirrorMath.toScreen(1.0, 1.0, 1080, 2340, 590, 1280)!!
        assertEquals(1079f, p[0], 0.01f); assertEquals(2339f, p[1], 0.01f)
    }

    @Test fun invalidInputs() {
        assertNull(MirrorMath.boxToContent(0, 720, 590, 1280, 0.5, 0.5))
        assertNull(MirrorMath.boxToContent(1920, 720, 0, 0, 0.5, 0.5))
        assertNull(MirrorMath.boxToContent(1920, 720, 590, 1280, Double.NaN, 0.5))
        assertNull(MirrorMath.toScreen(0.5, 0.5, 0, 0, 590, 1280))
    }

    @Test fun dragScalesByPictureNotFrame() {
        // 10% of a 1920 frame = 192 px = 192/332 of the pillarboxed picture width
        val d = MirrorMath.deltaToContent(1920, 720, 590, 1280, 0.1, -0.5)!!
        assertEquals(192.0 / 332, d[0], 1e-3); assertEquals(-0.5, d[1], eps)
        assertNotNull(d)
    }

    @Test fun swipeEndClamped() {
        val e = MirrorMath.swipeEnd(0.5, 0.5, 0.9, -0.9)
        assertEquals(1.0, e[0], eps); assertEquals(0.0, e[1], eps)
    }

    @Test fun swipeDurationBounds() {
        assertEquals(150L, MirrorMath.swipeMs(0.0))
        assertEquals(600L, MirrorMath.swipeMs(10_000.0))
        assertEquals(370L, MirrorMath.swipeMs(1000.0))
    }

    // ---------- 2.23 fill (center-crop) mapping ----------
    // Landscape 1280x590 in 1920x720 -> picture 1920x885, overflow 82.5 px above and below.
    @Test fun fillCenterTapStillPhoneCenter() {
        val n = MirrorMath.boxToContent(1920, 720, 1280, 590, 0.5, 0.5, true)!!
        assertEquals(0.5, n[0], eps); assertEquals(0.5, n[1], eps)
        val p = MirrorMath.toScreen(n[0], n[1], 2340, 1080, 1280, 590)!!
        assertEquals(1170f, p[0], 1f); assertEquals(540f, p[1], 1f)
    }

    @Test fun fillHasNoBlackBars() {
        // The same taps that miss the letterboxed landscape picture now hit the cropped edges.
        assertNotNull(MirrorMath.boxToContent(800, 1000, 1280, 590, 0.5, 0.1, true))
        assertNotNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.1, 0.5, true))
        assertNotNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.9, 0.5, true))
    }

    @Test fun fillTopEdgeMapsIntoCroppedBand() {
        val n = MirrorMath.boxToContent(1920, 720, 1280, 590, 0.5, 0.0, true)!!
        assertEquals(0.5, n[0], eps)
        // offY = (720-885)/2 = -82.5; ny = 82.5/885
        assertEquals(82.5 / 885, n[1], 1e-4)
        val b = MirrorMath.boxToContent(1920, 720, 1280, 590, 0.0, 1.0, true)!!
        assertEquals(0.0, b[0], eps)
        assertEquals((720 + 82.5) / 885, b[1], 1e-4)
    }

    @Test fun fillPortraitCenterAndTop() {
        val c = MirrorMath.boxToContent(1920, 720, 590, 1280, 0.5, 0.5, true)!!
        assertEquals(0.5, c[0], eps); assertEquals(0.5, c[1], 1e-3)
        val t = MirrorMath.boxToContent(1920, 720, 590, 1280, 0.0, 0.0, true)!!
        assertEquals(0.0, t[0], eps)
        // picture 1920x4165, offY = (720-4165)/2 = -1722.5
        assertEquals(1722.5 / 4165, t[1], 1e-3)
    }

    @Test fun fillDragScalesByLargerPicture() {
        // Vertical drag is a smaller picture fraction because the picture is taller than the frame (885 vs 720).
        val d = MirrorMath.deltaToContent(1920, 720, 1280, 590, 0.1, -0.5, true)!!
        assertEquals(0.1, d[0], eps)
        assertEquals(-0.5 * 720 / 885, d[1], 1e-4)
    }

    @Test fun fillDefaultStaysLetterbox() {
        // Existing 3-arg / default call must keep ignoring black-bar taps.
        assertNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.1, 0.5))
        assertNull(MirrorMath.boxToContent(1920, 720, 590, 1280, 0.1, 0.5, false))
    }

    @Test fun fillInSplitSizedBoxMaps() {
        // 800x480 split area, landscape 1280x590 -> fill 800x369, crop 55.5 px top/bottom? 800/ar=368.75≈369, 369<480 so actually scale to height: h=480, w=round(480*1280/590)=1041
        val f = MirrorMath.fill(800, 480, 1280, 590)
        assertEquals(1041, f[0]); assertEquals(480, f[1])
        val n = MirrorMath.boxToContent(800, 480, 1280, 590, 0.0, 0.5, true)!!
        // offX = (800-1041)/2 = -120.5; nx = 120.5/1041
        assertEquals(120.5 / 1041, n[0], 1e-3)
        assertEquals(0.5, n[1], 1e-3)
    }
}
