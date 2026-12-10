package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 2.29: the app no longer rotates the phone (no «אופקי» button). When the user turns the phone by hand the mirror must
 * still follow: the capture (VirtualDisplay) is re-sized to the new screen and touches keep landing on the right spot.
 */
class MirrorHandRotationTest {
    @Test fun captureFollowsHandRotation() {
        val p = MirrorMath.capture(1080, 2340)
        val l = MirrorMath.capture(2340, 1080)
        assertTrue(p[1] > p[0])                                   // portrait phone -> portrait capture
        assertTrue(l[0] > l[1])                                   // turned by hand -> landscape capture (resize() sees a new size)
        assertEquals(p[0], l[1]); assertEquals(p[1], l[0])        // same pixel budget, just turned
    }

    @Test fun touchMappingUsesCurrentOrientation() {
        // phone turned to landscape: screen 2340x1080, capture keeps the aspect
        val cap = MirrorMath.capture(2340, 1080)
        val n = MirrorMath.boxToContent(1280, 720, cap[0], cap[1], 0.5, 0.5, false)!!
        val p = MirrorMath.toScreen(n[0], n[1], 2340, 1080, cap[0], cap[1])!!
        assertEquals(1170f, p[0], 2f); assertEquals(540f, p[1], 2f)
        // and back to portrait
        val capP = MirrorMath.capture(1080, 2340)
        val n2 = MirrorMath.boxToContent(1280, 720, capP[0], capP[1], 0.5, 0.25, false)!!
        val q = MirrorMath.toScreen(n2[0], n2[1], 1080, 2340, capP[0], capP[1])!!
        assertEquals(540f, q[0], 2f); assertEquals(585f, q[1], 4f)
    }

    @Test fun noTapWhileCaptureAndScreenDisagree() {
        // mid-rotation: the capture is still portrait while the screen is already landscape (and vice versa) -> never a wrong tap
        val capP = MirrorMath.capture(1080, 2340)
        assertNull(MirrorMath.toScreen(0.5, 0.5, 2340, 1080, capP[0], capP[1]))
        val capL = MirrorMath.capture(2340, 1080)
        assertNull(MirrorMath.toScreen(0.5, 0.5, 1080, 2340, capL[0], capL[1]))
        // once resized, the same point maps again
        assertNotNull(MirrorMath.toScreen(0.5, 0.5, 2340, 1080, capL[0], capL[1]))
    }

    @Test fun landscapeFillPictureCoversFrame() {
        val cap = MirrorMath.capture(2340, 1080)
        val fit = MirrorMath.picture(640, 720, cap[0], cap[1], false)
        val fill = MirrorMath.picture(640, 720, cap[0], cap[1], true)
        assertTrue(fill[0] >= fit[0] && fill[1] >= fit[1])
    }
}
