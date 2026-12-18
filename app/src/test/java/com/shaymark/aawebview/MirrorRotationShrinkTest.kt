package com.shaymark.aawebview

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 2.41: rotating the phone landscape <-> portrait many times while mirroring must never shrink the picture.
 * Simulates the Android 14+ callback flow: onCapturedContentResize reports the captured content as it is fitted into the
 * *current* VirtualDisplay (letterboxed sub-rectangle when the orientation changed), and the display listener fires too.
 */
class MirrorRotationShrinkTest {
    private val PW = 1080; private val PH = 2340          // S24 portrait

    /** Old (2.14..2.40) rule: once the callback set contentW, the capture was sized from the callback's absolute size. */
    private fun oldRule(contentW: Int, contentH: Int, phoneW: Int, phoneH: Int) =
        if (contentW > 0) MirrorMath.capture(contentW, contentH) else MirrorMath.capture(phoneW, phoneH)

    /** Content fitted (aspect kept, centred) into a virtual display vdW x vdH. */
    private fun fitted(srcW: Int, srcH: Int, vdW: Int, vdH: Int): IntArray {
        val s = minOf(vdW.toDouble() / srcW, vdH.toDouble() / srcH)
        return intArrayOf(Math.round(srcW * s).toInt(), Math.round(srcH * s).toInt())
    }

    private class Run(val caps: MutableList<IntArray> = mutableListOf(), val pics: MutableList<IntArray> = mutableListOf())

    /** [n] rotations, starting from portrait; rotation k is landscape when k is odd. */
    private fun simulate(n: Int, newRule: Boolean, letterboxReports: Boolean, fill: Boolean, reportRealBounds: Boolean = false): Run {
        val run = Run()
        var phoneW = PW; var phoneH = PH
        var content = intArrayOf(0, 0)
        var cap = MirrorMath.captureFor(phoneW, phoneH)
        for (k in 1..n) {
            val land = k % 2 == 1
            phoneW = if (land) PH else PW; phoneH = if (land) PW else PH
            // callback: content of the new orientation, fitted into the VD that still has the old size
            content = if (!letterboxReports) intArrayOf(phoneW, phoneH) else fitted(phoneW, phoneH, cap[0], cap[1])
            cap = if (newRule) MirrorMath.captureFor(phoneW, phoneH, content[0], content[1]) else oldRule(content[0], content[1], phoneW, phoneH)
            // display listener afterwards
            if (newRule) cap = MirrorMath.captureFor(phoneW, phoneH, content[0], content[1])
            run.caps.add(cap)
            // picture on the car: the content fitted into the VD, and that VD shown (fit/fill) in an 800x400 frame
            val inner = fitted(phoneW, phoneH, cap[0], cap[1])
            val shown = MirrorMath.picture(800, 400, cap[0], cap[1], fill)
            run.pics.add(intArrayOf(Math.round(shown[0] * inner[0].toDouble() / cap[0]).toInt(), Math.round(shown[1] * inner[1].toDouble() / cap[1]).toInt()))
        }
        return run
    }

    @Test fun oldRuleShrinksWhenCallbackReportsLetterboxedContent() {
        val r = simulate(10, newRule = false, letterboxReports = true, fill = false)
        // documents the bug: landscape after rotation 1 vs 3 vs 5, and portrait after 2 vs 4 vs 6, get smaller
        assertTrue(r.caps[2][0] < r.caps[0][0]); assertTrue(r.caps[4][0] < r.caps[2][0])
        assertTrue(r.caps[3][1] < r.caps[1][1]); assertTrue(r.caps[5][1] < r.caps[3][1])
        assertTrue(r.caps[9][1] < r.caps[1][1])   // portrait after rotation 10 vs rotation 2
    }

    @Test fun twelveRotationsLetterboxedReportsNeverShrink() {
        for (fill in listOf(false, true)) {
            val r = simulate(12, newRule = true, letterboxReports = true, fill = fill)
            val land0 = r.caps[0]; val port0 = r.caps[1]
            assertArrayEquals(intArrayOf(1280, 590), land0); assertArrayEquals(intArrayOf(590, 1280), port0)
            for (k in 1..12) {
                val want = if (k % 2 == 1) land0 else port0
                assertArrayEquals("rotation $k capture", want, r.caps[k - 1])
                assertArrayEquals("rotation $k picture", r.pics[if (k % 2 == 1) 0 else 1], r.pics[k - 1])
            }
        }
    }

    @Test fun twelveRotationsRealBoundsReportsNeverShrink() {
        val r = simulate(12, newRule = true, letterboxReports = false, fill = false)
        for (k in 1..12) assertArrayEquals(if (k % 2 == 1) intArrayOf(1280, 590) else intArrayOf(590, 1280), r.caps[k - 1])
    }

    @Test fun staleCallbackOfPreviousOrientationFollowsPhone() {
        // callback still reports the portrait size while the phone is already landscape -> landscape capture
        assertArrayEquals(intArrayOf(1280, 590), MirrorMath.captureFor(2340, 1080, 1080, 2340))
        assertArrayEquals(intArrayOf(590, 1280), MirrorMath.captureFor(1080, 2340, 1280, 590))
    }

    @Test fun shrunkenReportsKeepFullSize() {
        assertArrayEquals(intArrayOf(1280, 590), MirrorMath.captureFor(2340, 1080, 590, 272))
        assertArrayEquals(intArrayOf(590, 1280), MirrorMath.captureFor(1080, 2340, 125, 272))
        assertArrayEquals(intArrayOf(590, 1280), MirrorMath.captureFor(1080, 2340, 1080, 2340))
    }

    @Test fun singleAppDifferentAspectKeepsAspectAtFixedBudget() {
        val a = MirrorMath.captureFor(1080, 2340, 1000, 1500)
        val b = MirrorMath.captureFor(1080, 2340, 500, 750)          // same window, half reported size
        assertArrayEquals(a, b)
        assertEquals(1280, a[1])
        assertEquals(1000.0 / 1500.0, a[0].toDouble() / a[1], 0.01)
    }

    @Test fun unknownPhoneMetricsFallsBackToContent() {
        assertArrayEquals(intArrayOf(590, 1280), MirrorMath.captureFor(0, 0, 1080, 2340))
    }
}
