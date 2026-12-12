package com.shaymark.aawebview

/**
 * 2.32 «טיימר מרחק»: the pure state machine behind DistanceTimer (no Android types, JVM-tested).
 * One instance, one [DistanceMeter]; the anchor of the meter is cleared on EVERY start / resume / pause / reset,
 * so the first fix after a restart is never compared with an old position. Fixes older than [maxFixAgeMs]
 * (e.g. the replay of an old cached location) are ignored.
 */
class DistanceTimerCore(private val meter: DistanceMeter = DistanceMeter(), private val maxFixAgeMs: Long = 15000L) {
    enum class Result { IGNORED, COUNTED, FINISHED }

    var targetM = 0.0; private set
    var traveledM = 0.0; private set
    var running = false; private set
    var done = false; private set
    val remainingM get() = maxOf(0.0, targetM - traveledM)
    val active get() = targetM > 0

    /** Loads saved state. A restored "running" timer starts with a fresh anchor. */
    fun restore(target: Double, traveled: Double, running: Boolean, done: Boolean) {
        targetM = target; traveledM = traveled; this.done = done; this.running = running && !done && target > 0
        meter.reset()
    }

    /** km > 0: new countdown. km <= 0: resume the paused one, or restart the finished one with the same distance. */
    fun start(km: Double): Boolean {
        if (km > 0) { targetM = minOf(km, 2000.0) * 1000.0; traveledM = 0.0; done = false }
        else if (done && targetM > 0) { traveledM = 0.0; done = false }
        if (targetM <= 0) return false
        running = true
        meter.reset()
        return true
    }

    fun pause() { running = false; meter.reset() }

    fun reset() { running = false; done = false; targetM = 0.0; traveledM = 0.0; meter.reset() }

    fun onFix(lat: Double, lon: Double, acc: Double, timeMs: Long, nowMs: Long): Result {
        if (!running || done) return Result.IGNORED
        if (timeMs > 0 && nowMs - timeMs > maxFixAgeMs) return Result.IGNORED
        val add = meter.feed(lat, lon, acc, if (timeMs > 0) timeMs else nowMs)
        if (add <= 0.0) return Result.IGNORED
        traveledM += add
        if (remainingM <= 0.0) { traveledM = targetM; done = true; running = false; return Result.FINISHED }
        return Result.COUNTED
    }
}
