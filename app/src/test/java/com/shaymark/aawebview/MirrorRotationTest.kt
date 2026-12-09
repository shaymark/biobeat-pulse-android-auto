package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Test

class MirrorRotationTest {
    @Test fun decideApplyAndRestore() {
        assertEquals(MirrorRotation.Op.APPLY, MirrorRotation.decide(want = true, permitted = true, saved = false))
        assertEquals(MirrorRotation.Op.NONE, MirrorRotation.decide(want = true, permitted = true, saved = true))      // already landscape
        assertEquals(MirrorRotation.Op.RESTORE, MirrorRotation.decide(want = false, permitted = true, saved = true))   // stop / toggle off / disconnect
        assertEquals(MirrorRotation.Op.NONE, MirrorRotation.decide(want = false, permitted = true, saved = false))
        assertEquals(MirrorRotation.Op.NONE, MirrorRotation.decide(want = true, permitted = false, saved = false))     // no permission: don't touch
        assertEquals(MirrorRotation.Op.RESTORE, MirrorRotation.decide(want = true, permitted = false, saved = true))
    }

    @Test fun landscapeTouchMappingUsesCurrentOrientation() {
        // phone rotated to landscape: screen 2340x1080, capture keeps aspect (1280x590)
        val cap = MirrorMath.capture(2340, 1080)
        val n = MirrorMath.boxToContent(1280, 720, cap[0], cap[1], 0.5, 0.5, false)!!
        val p = MirrorMath.toScreen(n[0], n[1], 2340, 1080, cap[0], cap[1])!!
        assertEquals(1170f, p[0], 2f); assertEquals(540f, p[1], 2f)
        // during the rotation, capture still portrait while screen is landscape -> no tap (never lands wrong)
        val capP = MirrorMath.capture(1080, 2340)
        assertEquals(null, MirrorMath.toScreen(0.5, 0.5, 2340, 1080, capP[0], capP[1]))
    }

    @Test fun landscapeFillPictureCoversFrame() {
        val cap = MirrorMath.capture(2340, 1080)
        val fit = MirrorMath.picture(640, 720, cap[0], cap[1], false)
        val fill = MirrorMath.picture(640, 720, cap[0], cap[1], true)
        assertTrue(fill[0] >= fit[0] && fill[1] >= fit[1])
    }

    private fun assertTrue(b: Boolean) = org.junit.Assert.assertTrue(b)

    @Test fun viewRotateOnlyWhenWantedAndCapturePortrait() {
        assertTrue(MirrorRotation.viewRotate(true, 590, 1280))     // toggle on, phone still portrait -> car rotates the picture
        assertTrue(!MirrorRotation.viewRotate(true, 1280, 590))    // phone itself went landscape -> no extra rotation
        assertTrue(!MirrorRotation.viewRotate(false, 590, 1280))   // toggle off
        assertTrue(!MirrorRotation.viewRotate(true, 0, 0))         // no capture yet
        assertTrue(!MirrorRotation.viewRotate(true, 800, 800))     // square
    }

    @Test fun rotatedPictureTouchMappingClockwise() {
        // displayed (rotated) top-right = capture top-left; displayed top-left = capture bottom-left
        var c = MirrorMath.unrotateCw(1.0, 0.0); assertEquals(0.0, c[0], 1e-9); assertEquals(0.0, c[1], 1e-9)
        c = MirrorMath.unrotateCw(0.0, 0.0); assertEquals(0.0, c[0], 1e-9); assertEquals(1.0, c[1], 1e-9)
        c = MirrorMath.unrotateCw(0.5, 0.5); assertEquals(0.5, c[0], 1e-9); assertEquals(0.5, c[1], 1e-9)
        // drag to the displayed right -> drag up on the phone; displayed down -> phone right
        val d = MirrorMath.unrotateCwDelta(0.2, 0.0); assertEquals(0.0, d[0], 1e-9); assertEquals(-0.2, d[1], 1e-9)
        val e = MirrorMath.unrotateCwDelta(0.0, 0.3); assertEquals(0.3, e[0], 1e-9); assertEquals(0.0, e[1], 1e-9)
    }

    @Test fun rotatedPortraitPictureFitsLandscapeFrame() {
        // car frame 1280x600, portrait capture 590x1280: rotated -> visual 1280x590, fills the width
        val f = MirrorMath.picture(1280, 600, 1280, 590, false)
        assertTrue(f[0] > f[1])
        val plain = MirrorMath.picture(1280, 600, 590, 1280, false)
        assertTrue(f[0] > plain[0])
    }
}
