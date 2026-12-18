package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VisibleAreaInsetsTest {
    private val full = intArrayOf(0, 0, 800, 480)
    private fun c(v: IntArray?, content: IntArray? = full, d: Float = 1f, fs: Boolean = true, w: Int = 800, h: Int = 480) =
        VisibleAreaInsets.compute(w, h, v, content, d, fs)

    @Test fun fullscreenTopLeftButton() {
        val i = c(intArrayOf(88, 72, 800, 480))
        assertEquals(72f, i.top); assertEquals(88f, i.left); assertEquals(0f, i.right); assertEquals(0f, i.bottom)
    }

    @Test fun rtlLtrPhysicalEdges() {
        val r = c(intArrayOf(0, 0, 720, 480))
        assertEquals(80f, r.right); assertEquals(0f, r.left)
        val l = c(intArrayOf(60, 0, 800, 450))
        assertEquals(60f, l.left); assertEquals(0f, l.right); assertEquals(30f, l.bottom)
    }

    @Test fun emptyOrNullFallsBackToZero() {
        assertTrue(c(null).isZero)
        assertTrue(c(intArrayOf(0, 0, 0, 0)).isZero)
        assertTrue(c(intArrayOf(100, 50, 100, 200)).isZero)
        assertTrue(c(intArrayOf(300, 0, 200, 480)).isZero)
        assertTrue(c(intArrayOf(1, 2)).isZero)
        assertTrue(c(intArrayOf(88, 72, 800, 480), w = 0, h = 0).isZero)
    }

    @Test fun notFullscreenIsZero() {
        assertTrue(c(intArrayOf(88, 72, 800, 480), fs = false).isZero)
    }

    @Test fun densityConversion() {
        val i = c(intArrayOf(176, 144, 800, 480), d = 2f)
        assertEquals(72f, i.top); assertEquals(88f, i.left)
        val j = c(intArrayOf(0, 100, 800, 480), d = 1.5f)
        assertEquals(66.7f, j.top)
        val k = c(intArrayOf(88, 72, 800, 480), d = 0f)
        assertEquals(72f, k.top)
    }

    @Test fun clamping() {
        val i = c(intArrayOf(0, 400, 800, 480))
        assertEquals(168f, i.top)
        val j = c(intArrayOf(700, 0, 800, 480))
        assertEquals(280f, j.left)
        val k = c(intArrayOf(-50, -20, 5000, 5000))
        assertTrue(k.isZero)
    }

    @Test fun contentOffsetAndSurfaceResize() {
        val i = c(intArrayOf(40, 30, 400, 480), content = intArrayOf(0, 0, 400, 480))
        assertEquals(40f, i.left); assertEquals(30f, i.top); assertEquals(0f, i.right)
        val j = c(intArrayOf(400, 0, 800, 480), content = intArrayOf(400, 0, 800, 480))
        assertTrue(j.isZero)
        val k = c(intArrayOf(0, 96, 480, 800), content = intArrayOf(0, 0, 480, 800), w = 480, h = 800)
        assertEquals(96f, k.top)
        val m = c(intArrayOf(88, 72, 800, 480), content = null)
        assertEquals(88f, m.left)
    }

    @Test fun jsAndJson() {
        val i = c(intArrayOf(88, 72, 800, 480))
        val js = i.js()
        assertTrue(js.contains("'--aa-top','72px'")); assertTrue(js.contains("'--aa-left','88px'"))
        assertTrue(js.contains("'--aa-right','0px'")); assertTrue(js.contains("'--aa-bottom','0px'"))
        assertEquals("{\"top\":72,\"left\":88,\"right\":0,\"bottom\":0,\"fs\":true}", i.json(true))
    }
}
