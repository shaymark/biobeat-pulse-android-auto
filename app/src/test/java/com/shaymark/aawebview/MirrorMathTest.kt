package com.shaymark.aawebview

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MirrorMathTest {
    @Test fun captureScalesS24PortraitTo1280() = assertArrayEquals(intArrayOf(590, 1280), MirrorMath.capture(1080, 2340))
    @Test fun captureScalesLandscape() = assertArrayEquals(intArrayOf(1280, 590), MirrorMath.capture(2340, 1080))
    @Test fun captureNeverUpscales() = assertArrayEquals(intArrayOf(720, 1280), MirrorMath.capture(720, 1280))
    @Test fun captureEvenNumbers() { val c = MirrorMath.capture(1081, 2341); assertEquals(0, c[0] % 2); assertEquals(0, c[1] % 2) }
    @Test fun captureZero() = assertArrayEquals(intArrayOf(0, 0), MirrorMath.capture(0, 100))
    @Test fun captureSingleAppOddSize() { val c = MirrorMath.capture(1000, 3000); assertEquals(1280, c[1]); assertEquals(426, c[0]) }

    @Test fun fitPortraitPhoneInWideCarIsPillarboxed() = assertArrayEquals(intArrayOf(332, 720), MirrorMath.fit(1920, 720, 590, 1280))
    @Test fun fitLandscapePhoneInWideCarFillsHeightOrWidth() { val f = MirrorMath.fit(1920, 720, 1280, 590); assertEquals(720, f[1]); assertTrue(f[0] <= 1920) }
    @Test fun fitWideContentInTallBoxIsLetterboxed() = assertArrayEquals(intArrayOf(800, 369), MirrorMath.fit(800, 1000, 1280, 590))
    @Test fun fitExact() = assertArrayEquals(intArrayOf(1280, 720), MirrorMath.fit(1280, 720, 1920, 1080))
    @Test fun fitInvalid() = assertArrayEquals(intArrayOf(0, 0), MirrorMath.fit(0, 720, 1, 1))

    // S24 landscape 1280x590 in a 1920x720 car (car is wider): fill covers the width and crops top/bottom (885 tall).
    @Test fun fillLandscapePhoneInWideCarCropsTopBottom() = assertArrayEquals(intArrayOf(1920, 885), MirrorMath.fill(1920, 720, 1280, 590))
    // S24 portrait 590x1280 in a wide car: fill covers the width and crops a large top/bottom band of the tall phone.
    @Test fun fillPortraitPhoneInWideCarCropsTopBottom() = assertArrayEquals(intArrayOf(1920, 4165), MirrorMath.fill(1920, 720, 590, 1280))
    // Box taller than a wide picture: fill covers the height and crops the sides.
    @Test fun fillWideContentInTallBoxCropsSides() = assertArrayEquals(intArrayOf(2169, 1000), MirrorMath.fill(800, 1000, 1280, 590))
    @Test fun fillMatchesFitWhenAspectsMatch() = assertArrayEquals(MirrorMath.fit(1280, 720, 1920, 1080), MirrorMath.fill(1280, 720, 1920, 1080))
    @Test fun fillInvalid() = assertArrayEquals(intArrayOf(0, 0), MirrorMath.fill(0, 720, 1, 1))
    @Test fun picturePicksFitOrFill() {
        assertArrayEquals(MirrorMath.fit(1920, 720, 1280, 590), MirrorMath.picture(1920, 720, 1280, 590, false))
        assertArrayEquals(MirrorMath.fill(1920, 720, 1280, 590), MirrorMath.picture(1920, 720, 1280, 590, true))
    }
    // Split-size frame (v2.22): fill is relative to the box the app was given, not the full car display.
    @Test fun fillInSplitSizedBox() = assertArrayEquals(intArrayOf(1041, 480), MirrorMath.fill(800, 480, 1280, 590))

    @Test fun dpiScalesWithSize() = assertEquals(246, MirrorMath.dpi(450, 2340, 1280))
    @Test fun dpiClamped() { assertEquals(80, MirrorMath.dpi(100, 4000, 100)); assertEquals(160, MirrorMath.dpi(0, 1, 1)) }

    @Test fun staleAfterLimit() { assertTrue(MirrorMath.stale(20_000, 5_000)); assertFalse(MirrorMath.stale(10_000, 5_000)); assertFalse(MirrorMath.stale(99_999, 0)) }
}
