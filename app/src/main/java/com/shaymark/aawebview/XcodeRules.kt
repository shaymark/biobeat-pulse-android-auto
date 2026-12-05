package com.shaymark.aawebview

/** Pure rules for the camera-video fallback (JVM-unit-testable). */
object XcodeRules {
    /** Only scale down (short side above [max]); never up-scale small clips. */
    fun shouldDownscale(w: Int, h: Int, max: Int = 720): Boolean = w > 0 && h > 0 && minOf(w, h) > max

    /** Upright (rotation applied) target size with the short side = [max], aspect kept, both sides even (encoder friendly). */
    fun targetSize(upW: Int, upH: Int, max: Int = 720): Pair<Int, Int> {
        fun even(v: Double) = ((Math.round(v).toInt() + 1) / 2 * 2).coerceAtLeast(2)
        return if (upW >= upH) Pair(even(max.toDouble() * upW / upH), max) else Pair(max, even(max.toDouble() * upH / upW))
    }
}
