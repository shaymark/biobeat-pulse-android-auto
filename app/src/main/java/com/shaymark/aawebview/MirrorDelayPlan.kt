package com.shaymark.aawebview

/**
 * 2.27: «סנכרון קול» for the phone→car mirror. Pure logic (JVM-tested) for the GL ring that shows each captured
 * frame [delayMs] later, so the picture lines up with the audio that arrives late through Android Auto / Bluetooth.
 *
 *  - The value is 0..[MAX_MS] in steps of [STEP_MS]; 0 = off (the direct MediaProjection → TextureView route, as before).
 *  - Ring: one GPU texture per stored frame. Sized for up to [PLAN_FPS] captured fps; if frames come faster than that,
 *    only the newest frame inside each 1/[PLAN_FPS] s slot is kept (a bounded, even cadence instead of stutter).
 */
object MirrorDelayPlan {
    const val MAX_MS = 500
    const val STEP_MS = 20
    const val PLAN_FPS = 60
    private const val SLOT_NS = 1_000_000_000L / PLAN_FPS

    fun clamp(ms: Int): Int {
        val c = ms.coerceIn(0, MAX_MS)
        return ((c + STEP_MS / 2) / STEP_MS) * STEP_MS
    }

    /** Textures in the ring for [delayMs]: frames inside the delay window at [PLAN_FPS], +1 being shown, +1 slack. */
    fun capacity(delayMs: Int): Int {
        if (delayMs <= 0) return 0
        return (delayMs * PLAN_FPS + 999) / 1000 + 2
    }

    /** Store this captured frame? Yes unless it falls in the same 1/[PLAN_FPS] s slot as the newest stored one. */
    fun keep(newestStoredNs: Long, tsNs: Long, hasStored: Boolean): Boolean =
        !hasStored || tsNs - newestStoredNs >= SLOT_NS

    /**
     * Index (0 = oldest) of the frame to show at [nowNs]: the newest frame captured at or before now − delay.
     * If every stored frame is newer than that (delay just raised / start), the oldest one. −1 when empty.
     */
    fun pick(ts: LongArray, n: Int, nowNs: Long, delayNs: Long): Int {
        if (n <= 0) return -1
        val target = nowNs - delayNs
        var best = 0
        for (i in 0 until n) if (ts[i] <= target) best = i
        return best
    }

    /** Bytes of GPU memory for the ring (RGBA8). */
    fun bytes(delayMs: Int, w: Int, h: Int): Long = capacity(delayMs).toLong() * w.toLong() * h.toLong() * 4L
}
