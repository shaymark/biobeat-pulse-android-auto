package com.shaymark.aawebview

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class XcodeRulesTest {
    @Test fun uhdLandscapeAndPortraitAreScaledDown() {
        assertTrue(XcodeRules.shouldDownscale(3840, 2160)); assertTrue(XcodeRules.shouldDownscale(2160, 3840))
        assertTrue(XcodeRules.shouldDownscale(7680, 4320)); assertTrue(XcodeRules.shouldDownscale(1920, 1080))
    }
    @Test fun smallOrUnknownIsLeftAlone() {
        assertFalse(XcodeRules.shouldDownscale(1280, 720)); assertFalse(XcodeRules.shouldDownscale(720, 1280))
        assertFalse(XcodeRules.shouldDownscale(640, 360)); assertFalse(XcodeRules.shouldDownscale(0, 0))
    }
    @Test fun targetSizeKeepsAspectAndIsEven() {
        org.junit.Assert.assertEquals(Pair(1280, 720), XcodeRules.targetSize(3840, 2160, 720))
        org.junit.Assert.assertEquals(Pair(720, 1280), XcodeRules.targetSize(2160, 3840))
        org.junit.Assert.assertEquals(Pair(1280, 720), XcodeRules.targetSize(7680, 4320))
        val (w, h) = XcodeRules.targetSize(1920, 1088); org.junit.Assert.assertTrue(w % 2 == 0 && h == 720)
    }
}
