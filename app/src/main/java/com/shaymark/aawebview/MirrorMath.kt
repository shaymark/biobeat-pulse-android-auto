package com.shaymark.aawebview

/** Pure size math for screen mirroring (JVM unit-tested in MirrorMathTest). */
object MirrorMath {
    /** Capture size: phone/app content [srcW]x[srcH] scaled down so the long side is <= [maxLong] (never up), even numbers. */
    fun capture(srcW: Int, srcH: Int, maxLong: Int = 1280): IntArray {
        if (srcW <= 0 || srcH <= 0) return intArrayOf(0, 0)
        val long = maxOf(srcW, srcH)
        val s = if (long > maxLong) maxLong.toDouble() / long else 1.0
        var w = (srcW * s).toInt(); var h = (srcH * s).toInt()
        w = maxOf(2, w and 1.inv()); h = maxOf(2, h and 1.inv())
        return intArrayOf(w, h)
    }

    /** Largest [contentW]:[contentH] rectangle that fits inside [boxW]x[boxH] (letterbox / pillarbox). */
    fun fit(boxW: Int, boxH: Int, contentW: Int, contentH: Int): IntArray {
        if (boxW <= 0 || boxH <= 0 || contentW <= 0 || contentH <= 0) return intArrayOf(0, 0)
        val ar = contentW.toDouble() / contentH
        var w = boxW; var h = Math.round(boxW / ar).toInt()
        if (h > boxH) { h = boxH; w = Math.round(boxH * ar).toInt() }
        return intArrayOf(maxOf(1, w), maxOf(1, h))
    }

    /** Density for the capture display, scaled with the size so text keeps the phone's layout. */
    fun dpi(phoneDpi: Int, phoneLong: Int, capLong: Int): Int {
        if (phoneDpi <= 0 || phoneLong <= 0 || capLong <= 0) return 160
        return (phoneDpi.toLong() * capLong / phoneLong).toInt().coerceIn(80, 640)
    }

    /** Page heartbeat watchdog: stop when the tile has not asked for state for [limitMs]. */
    fun stale(nowMs: Long, lastPingMs: Long, limitMs: Long = 12_000): Boolean = lastPingMs > 0 && nowMs - lastPingMs > limitMs
}
