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

    /**
     * 2.41: capture size for the current phone orientation, computed statelessly.
     *
     * Whole-screen capture ([contentW]/[contentH] = 0, or content with the phone screen's own aspect ratio): the size comes
     * only from the phone's real display size [phoneW]x[phoneH] (rotation-aware), never from the previous capture or from
     * what the MediaProjection callback reports. Android 14+ calls onCapturedContentResize right after capture starts and on
     * every size change; once that set contentW the old code sized the VirtualDisplay from the callback and ignored the
     * phone display listener. If a device reports the content as it is fitted into the *current* VirtualDisplay (the
     * letterboxed sub-rectangle after a rotation), every rotation resized the capture to that smaller box and the picture
     * shrank again and again. Such a report keeps the content's aspect ratio, so only the aspect is used here and the
     * size is always rebuilt from the fixed phone screen budget (long side <= [maxLong]).
     *
     * Single-app capture with a different aspect ratio: the callback's aspect ratio is kept (the app window shape), scaled
     * to the same fixed long side, so its absolute size can never accumulate either.
     */
    fun captureFor(phoneW: Int, phoneH: Int, contentW: Int = 0, contentH: Int = 0, maxLong: Int = 1280): IntArray {
        if (phoneW <= 0 || phoneH <= 0) return capture(contentW, contentH, maxLong)
        val screen = capture(phoneW, phoneH, maxLong)
        if (contentW <= 0 || contentH <= 0) return screen
        // Compare the shape (short side / long side), independent of orientation: a stale callback that still reports the
        // previous orientation must not keep the capture in the old orientation – the phone display decides the orientation.
        val cShape = minOf(contentW, contentH).toDouble() / maxOf(contentW, contentH)
        val sShape = minOf(phoneW, phoneH).toDouble() / maxOf(phoneW, phoneH)
        if (Math.abs(cShape - sShape) <= 0.03 * sShape) return screen  // whole screen (any absolute size) -> phone size
        val car = contentW.toDouble() / contentH
        val longBudget = maxOf(screen[0], screen[1])
        return if (contentW >= contentH) capture(longBudget, Math.round(longBudget / car).toInt().coerceAtLeast(1), maxLong)
               else capture(Math.round(longBudget * car).toInt().coerceAtLeast(1), longBudget, maxLong)
    }

    /** Largest [contentW]:[contentH] rectangle that fits inside [boxW]x[boxH] (letterbox / pillarbox). */
    fun fit(boxW: Int, boxH: Int, contentW: Int, contentH: Int): IntArray {
        if (boxW <= 0 || boxH <= 0 || contentW <= 0 || contentH <= 0) return intArrayOf(0, 0)
        val ar = contentW.toDouble() / contentH
        var w = boxW; var h = Math.round(boxW / ar).toInt()
        if (h > boxH) { h = boxH; w = Math.round(boxH * ar).toInt() }
        return intArrayOf(maxOf(1, w), maxOf(1, h))
    }

    /** Smallest [contentW]:[contentH] rectangle that covers [boxW]x[boxH] (may overflow; center-crop). */
    fun fill(boxW: Int, boxH: Int, contentW: Int, contentH: Int): IntArray {
        if (boxW <= 0 || boxH <= 0 || contentW <= 0 || contentH <= 0) return intArrayOf(0, 0)
        val ar = contentW.toDouble() / contentH
        var w = boxW; var h = Math.round(boxW / ar).toInt()
        if (h < boxH) { h = boxH; w = Math.round(boxH * ar).toInt() }
        return intArrayOf(maxOf(1, w), maxOf(1, h))
    }

    /** [fit] or [fill] according to [fillMode]. */
    fun picture(boxW: Int, boxH: Int, contentW: Int, contentH: Int, fillMode: Boolean): IntArray =
        if (fillMode) fill(boxW, boxH, contentW, contentH) else fit(boxW, boxH, contentW, contentH)

    /** Density for the capture display, scaled with the size so text keeps the phone's layout. */
    fun dpi(phoneDpi: Int, phoneLong: Int, capLong: Int): Int {
        if (phoneDpi <= 0 || phoneLong <= 0 || capLong <= 0) return 160
        return (phoneDpi.toLong() * capLong / phoneLong).toInt().coerceIn(80, 640)
    }

    /** Page heartbeat watchdog: stop when the tile has not asked for state for [limitMs]. */
    fun stale(nowMs: Long, lastPingMs: Long, limitMs: Long = 12_000): Boolean = lastPingMs > 0 && nowMs - lastPingMs > limitMs

    // ---------------- remote control (car tap -> phone gesture) ----------------

    /**
     * A tap at fraction [fx],[fy] (0..1) of the mirror frame [boxW]x[boxH] -> fraction of the captured picture
     * [capW]x[capH], which is letterboxed (centered, aspect kept) inside the frame, or center-cropped when [fillMode]
     * is true. Null when the tap hit a black bar (fit only). In fill mode every tap inside the frame hits the picture.
     */
    fun boxToContent(boxW: Int, boxH: Int, capW: Int, capH: Int, fx: Double, fy: Double, fillMode: Boolean = false): DoubleArray? {
        if (!fx.isFinite() || !fy.isFinite()) return null
        val f = picture(boxW, boxH, capW, capH, fillMode)
        if (boxW <= 0 || boxH <= 0 || f[0] <= 1 || f[1] <= 1) return null
        val offX = (boxW - f[0]) / 2.0; val offY = (boxH - f[1]) / 2.0
        val nx = (fx * boxW - offX) / f[0]; val ny = (fy * boxH - offY) / f[1]
        val eps = 1e-9
        if (!fillMode && (nx < -eps || ny < -eps || nx > 1 + eps || ny > 1 + eps)) return null
        return doubleArrayOf(nx.coerceIn(0.0, 1.0), ny.coerceIn(0.0, 1.0))
    }

    /** A drag of [dfx],[dfy] (fractions of the frame) -> the same drag as fractions of the (fit or filled) picture. */
    fun deltaToContent(boxW: Int, boxH: Int, capW: Int, capH: Int, dfx: Double, dfy: Double, fillMode: Boolean = false): DoubleArray? {
        if (!dfx.isFinite() || !dfy.isFinite()) return null
        val f = picture(boxW, boxH, capW, capH, fillMode)
        if (boxW <= 0 || boxH <= 0 || f[0] <= 1 || f[1] <= 1) return null
        return doubleArrayOf(dfx * boxW / f[0], dfy * boxH / f[1])
    }

    /**
     * Picture fraction -> phone screen pixel. [screenW]x[screenH] are the *current* real display metrics (they swap on
     * rotation). Null while the capture and the screen disagree on orientation (rotation in progress, the capture is
     * resized a moment later) so a tap never lands on the wrong spot.
     */
    fun toScreen(nx: Double, ny: Double, screenW: Int, screenH: Int, capW: Int, capH: Int): FloatArray? {
        if (screenW <= 0 || screenH <= 0 || capW <= 0 || capH <= 0) return null
        if (!nx.isFinite() || !ny.isFinite()) return null
        if (capW != capH && screenW != screenH && (capW > capH) != (screenW > screenH)) return null
        val x = (nx.coerceIn(0.0, 1.0) * screenW).coerceIn(0.0, screenW - 1.0)
        val y = (ny.coerceIn(0.0, 1.0) * screenH).coerceIn(0.0, screenH - 1.0)
        return floatArrayOf(x.toFloat(), y.toFloat())
    }

    /** Swipe: start at picture point [sx],[sy], move by [dx],[dy] (picture fractions), end clamped inside the picture. */
    fun swipeEnd(sx: Double, sy: Double, dx: Double, dy: Double): DoubleArray =
        doubleArrayOf((sx + dx).coerceIn(0.0, 1.0), (sy + dy).coerceIn(0.0, 1.0))

    /** Swipe duration from its length in screen px: short flick-like for small moves, slower for long drags. */
    fun swipeMs(lenPx: Double): Long = (120 + lenPx * 0.25).toLong().coerceIn(150, 600)
}
