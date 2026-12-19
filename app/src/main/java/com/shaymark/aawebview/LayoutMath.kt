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
     * 2.41: on a narrow surface (Coolwalk half-screen, e.g. 400..640 px wide) the host's action strip / floating buttons on a
     * side can take more than [CHROME_MAX_FRACTION] of the width (e.g. 88..160 px of 400..480 px = 18..33%), so the strip
     * on the right was mistaken for a split-view cut and fullscreen shrank the whole WebView on the right and shifted it.
     * A side inset that is strip-sized relative to the surface *height* (a strip is about as wide as the surface is tall
     * divided by ~3) and well under half the width is host chrome, not another app's half.
     */
    const val CHROME_SIDE_MAX_WIDTH_FRACTION = 0.36f
    const val CHROME_SIDE_MAX_HEIGHT_FRACTION = 0.40f
    fun chromeSide(inset: Int, w: Int, h: Int): Boolean =
        inset > 0 && w > 0 && h > 0 && inset <= w * CHROME_SIDE_MAX_WIDTH_FRACTION && inset <= h * CHROME_SIDE_MAX_HEIGHT_FRACTION

    /**
     * 2.44: on a small car screen (e.g. 800x480, 800x440, 720x400) Android Auto's top ActionStrip (containing the
     * fullscreen exit button) is ~72..140 px tall = 15..35% of the surface height, which exceeded CHROME_MAX_FRACTION (15%)
     * and caused fullscreen to start below the top button bar across all tiles. Any vertical edge inset up to 36% of
     * surface height is host chrome (top ActionStrip / bottom bar), not another split-screen app.
     */
    const val CHROME_VERT_MAX_HEIGHT_FRACTION = 0.36f
    fun chromeVert(inset: Int, h: Int): Boolean =
        inset > 0 && h > 0 && inset <= h * CHROME_VERT_MAX_HEIGHT_FRACTION

    private fun validRect(a: IntArray?, w: Int, h: Int): IntArray? {
        if (a == null || a.size < 4 || a[2] <= a[0] || a[3] <= a[1]) return null
        val l = maxOf(0, a[0]); val t = maxOf(0, a[1]); val r = minOf(w, a[2]); val b = minOf(h, a[3])
        return if (r > l && b > t) intArrayOf(l, t, r, b) else null
    }

    /**
     * 2.22 / 2.42 / 2.44: fullscreen fills the area Android Auto really gives the app. With another app in the other half
     * (Coolwalk split view) the host reports a visible/stable area that is only part of the surface, and the rest is
     * covered by that other app.
     *
     * 2.42: in Coolwalk split-screen, visibleArea covers the whole app card (when the strip is hidden/floating) while
     * stableArea also subtracts the ActionStrip inside our card (e.g. on the right edge of a left-half card). Intersecting
     * the two always picked stableArea's inner edge and left a black gap on the right in fullscreen (while non-fullscreen
     * used visibleArea alone and had no gap). When visible and stable differ by a strip-sized amount on an edge, pick the
     * OUTER edge so fullscreen covers the strip; when they differ by a large split-view cut, pick the INNER edge so we
     * never draw under the other app.
     */
    fun fullscreenTarget(w: Int, h: Int, visible: IntArray?, stable: IntArray?): IntArray {
        val v = validRect(visible, w, h)
        val s = validRect(stable, w, h)
        val limW = w * CHROME_MAX_FRACTION; val limH = h * CHROME_MAX_FRACTION
        fun sideStrip(d: Int) = d < limW || chromeSide(d, w, h)
        fun vertStrip(d: Int) = d < limH || chromeVert(d, h)
        var l: Int; var t: Int; var r: Int; var b: Int
        when {
            v != null && s != null -> {
                l = if (sideStrip(Math.abs(v[0] - s[0]))) minOf(v[0], s[0]) else maxOf(v[0], s[0])
                t = if (vertStrip(Math.abs(v[1] - s[1]))) minOf(v[1], s[1]) else maxOf(v[1], s[1])
                r = if (sideStrip(Math.abs(v[2] - s[2]))) maxOf(v[2], s[2]) else minOf(v[2], s[2])
                b = if (vertStrip(Math.abs(v[3] - s[3]))) maxOf(v[3], s[3]) else minOf(v[3], s[3])
            }
            v != null -> { l = v[0]; t = v[1]; r = v[2]; b = v[3] }
            s != null -> { l = s[0]; t = s[1]; r = s[2]; b = s[3] }
            else -> return intArrayOf(0, 0, w, h)
        }
        if (sideStrip(l)) l = 0
        if (vertStrip(t)) t = 0
        if (sideStrip(w - r)) r = w
        if (vertStrip(h - b)) b = h
        return if (r > l && b > t) intArrayOf(l, t, r, b) else intArrayOf(0, 0, w, h)
    }

    /** True when [tgt] strictly expands [cur] (e.g. a floating action strip faded out on a split-view edge). */
    fun expands(cur: IntArray, tgt: IntArray): Boolean =
        !cur.contentEquals(tgt) && tgt[0] <= cur[0] && tgt[1] <= cur[1] && tgt[2] >= cur[2] && tgt[3] >= cur[3]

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
