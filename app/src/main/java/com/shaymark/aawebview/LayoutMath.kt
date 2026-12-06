package com.shaymark.aawebview

/**
 * Where the WebView sits on the car surface (pure math so it can be unit-tested; rects are [left, top, right, bottom]).
 * Normal: the host's visible area (Coolwalk split view), else the stable area, else the whole surface.
 * Fullscreen (2.20, page asked via AACar.smFullscreen): always the whole surface, so nothing is reserved for the
 * action strips; the host draws them over the picture and fades them when idle.
 */
object LayoutMath {
    fun target(w: Int, h: Int, visible: IntArray?, stable: IntArray?, fullscreen: Boolean): IntArray {
        val full = intArrayOf(0, 0, w, h)
        if (fullscreen) return full
        val pick = listOf(visible, stable).firstOrNull { it != null && it[2] > it[0] && it[3] > it[1] } ?: return full
        val l = maxOf(0, pick[0]); val t = maxOf(0, pick[1]); val r = minOf(w, pick[2]); val b = minOf(h, pick[3])
        return if (r > l && b > t) intArrayOf(l, t, r, b) else full
    }

    /** Small changes (action strip fading in/out) are ignored so the page does not jump; [force] skips that check. */
    fun shouldRelayout(cur: IntArray, tgt: IntArray, w: Int, h: Int, force: Boolean, minFraction: Float): Boolean {
        if (cur.contentEquals(tgt)) return false
        if (force || w <= 0 || h <= 0) return true
        val dw = Math.abs((tgt[2] - tgt[0]) - (cur[2] - cur[0])) / w.toFloat()
        val dh = Math.abs((tgt[3] - tgt[1]) - (cur[3] - cur[1])) / h.toFloat()
        val dl = Math.abs(tgt[0] - cur[0]) / w.toFloat()
        val dt = Math.abs(tgt[1] - cur[1]) / h.toFloat()
        return maxOf(dw, dh, dl, dt) >= minFraction
    }
}
