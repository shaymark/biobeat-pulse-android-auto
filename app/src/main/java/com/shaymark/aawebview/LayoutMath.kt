package com.shaymark.aawebview

/**
 * Where the WebView sits on the car surface (pure math so it can be unit-tested; rects are [left, top, right, bottom]).
 * Normal: the host's visible area (Coolwalk split view), else the stable area, else the whole surface.
 * Fullscreen (2.20, page asked via AACar.smFullscreen): the whole area the host gives us, so nothing is reserved for the
 * action strips (the host draws them over the picture and fades them when idle); since 2.22 a split-view cut is respected.
 */
object LayoutMath {
    /** Fullscreen: an edge inset smaller than this share of the surface is host chrome (action strip) and is covered; bigger = split view. */
    const val CHROME_MAX_FRACTION = 0.15f

    fun target(w: Int, h: Int, visible: IntArray?, stable: IntArray?, fullscreen: Boolean): IntArray {
        val full = intArrayOf(0, 0, w, h)
        if (fullscreen) return fullscreenTarget(w, h, visible, stable)
        val pick = listOf(visible, stable).firstOrNull { it != null && it[2] > it[0] && it[3] > it[1] } ?: return full
        val l = maxOf(0, pick[0]); val t = maxOf(0, pick[1]); val r = minOf(w, pick[2]); val b = minOf(h, pick[3])
        return if (r > l && b > t) intArrayOf(l, t, r, b) else full
    }

    /**
     * 2.22: fullscreen fills the area Android Auto really gives the app. With another app in the other half (Coolwalk split
     * view) the host reports a visible/stable area that is only part of the surface, and the rest is covered by that other
     * app, so a picture laid over the whole surface loses elements. Per edge, take the larger inset of the two reported
     * areas; thin insets (action strip, fading in and out) are ignored so the strip floats over the picture as before.
     */
    fun fullscreenTarget(w: Int, h: Int, visible: IntArray?, stable: IntArray?): IntArray {
        var l = 0; var t = 0; var r = w; var b = h
        for (a in listOf(visible, stable)) {
            if (a == null || a[2] <= a[0] || a[3] <= a[1]) continue
            l = maxOf(l, a[0]); t = maxOf(t, a[1]); r = minOf(r, a[2]); b = minOf(b, a[3])
        }
        val limW = w * CHROME_MAX_FRACTION; val limH = h * CHROME_MAX_FRACTION
        if (l < limW) l = 0
        if (t < limH) t = 0
        if (w - r < limW) r = w
        if (h - b < limH) b = h
        return if (r > l && b > t) intArrayOf(l, t, r, b) else intArrayOf(0, 0, w, h)
    }

    /** True when the reported areas leave a real part of the surface to another app (split view). */
    fun isSplit(w: Int, h: Int, visible: IntArray?, stable: IntArray?): Boolean =
        !fullscreenTarget(w, h, visible, stable).contentEquals(intArrayOf(0, 0, w, h))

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
