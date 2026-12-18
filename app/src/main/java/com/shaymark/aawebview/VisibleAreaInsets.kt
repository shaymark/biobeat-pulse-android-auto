package com.shaymark.aawebview

/**
 * 2.40: Android Auto visibleArea -> CSS safe-area insets (--aa-top / --aa-left / --aa-right / --aa-bottom) for the
 * hub's floating fullscreen HUD buttons, so they move clear of Android Auto's floating native buttons (e.g. the
 * top-left exit-fullscreen button). The WebView itself is never moved or resized by this.
 *
 * Only in true fullscreen: outside fullscreen the WebView is already laid out inside the visible area (relayout),
 * so the page is not covered there and the insets are 0.
 *
 * All rects are surface px as [left, top, right, bottom]; the WebView occupies [content] on the surface.
 * Surface px -> CSS px: divide by the surface density (dpi / 160), the same factor the touch bridge uses.
 */
object VisibleAreaInsets {
    /** An inset larger than this share of the WebView is treated as bogus and capped. */
    const val MAX_FRACTION = 0.35f

    data class Insets(val top: Float, val left: Float, val right: Float, val bottom: Float) {
        val isZero get() = top == 0f && left == 0f && right == 0f && bottom == 0f
        private fun f(v: Float): String =
            if (v == v.toInt().toFloat()) v.toInt().toString() else String.format(java.util.Locale.US, "%.1f", v)
        /** {"top":..,"left":..,"right":..,"bottom":..,"fs":..} in CSS px. */
        fun json(fullscreen: Boolean): String =
            "{\"top\":${f(top)},\"left\":${f(left)},\"right\":${f(right)},\"bottom\":${f(bottom)},\"fs\":$fullscreen}"
        /** JS that sets the four CSS custom properties on <html>. */
        fun js(): String =
            "(function(s){if(!s)return;s.setProperty('--aa-top','${f(top)}px');s.setProperty('--aa-left','${f(left)}px');" +
                "s.setProperty('--aa-right','${f(right)}px');s.setProperty('--aa-bottom','${f(bottom)}px');})(document.documentElement&&document.documentElement.style)"
    }

    val ZERO = Insets(0f, 0f, 0f, 0f)

    fun compute(
        surfaceW: Int, surfaceH: Int,
        visible: IntArray?, content: IntArray?,
        density: Float, fullscreen: Boolean,
    ): Insets {
        if (!fullscreen || surfaceW <= 0 || surfaceH <= 0) return ZERO
        if (visible == null || visible.size < 4) return ZERO
        val vl = maxOf(0, visible[0]); val vt = maxOf(0, visible[1])
        val vr = minOf(surfaceW, visible[2]); val vb = minOf(surfaceH, visible[3])
        if (vr <= vl || vb <= vt) return ZERO   // empty / bogus rect
        val c = if (content != null && content.size >= 4 && content[2] > content[0] && content[3] > content[1]) content
                else intArrayOf(0, 0, surfaceW, surfaceH)
        val cw = c[2] - c[0]; val ch = c[3] - c[1]
        val d = if (density > 0f && density.isFinite()) density else 1f
        fun edge(px: Int, size: Int): Float {
            if (px <= 0) return 0f
            val capped = minOf(px.toFloat(), size * MAX_FRACTION)
            return Math.round(capped / d * 10f) / 10f
        }
        return Insets(
            top = edge(vt - c[1], ch),
            left = edge(vl - c[0], cw),
            right = edge(c[2] - vr, cw),
            bottom = edge(c[3] - vb, ch),
        )
    }
}
