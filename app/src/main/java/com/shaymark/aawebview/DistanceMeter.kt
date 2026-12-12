package com.shaymark.aawebview

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sqrt
import kotlin.math.sin

/**
 * 2.31 «טיימר מרחק»: turns raw GPS fixes into driven metres, ignoring jitter (pure, JVM-tested).
 * - fixes with accuracy worse than [maxAcc] m are skipped;
 * - distance is measured from the last accepted point (anchor) and only counted once it exceeds
 *   max([minStep], accuracy), so a parked phone does not creep;
 * - impossible jumps (> [maxSpeed] m/s) are dropped; after 3 dropped jumps in a row the anchor is re-set
 *   (without counting) so a bad anchor cannot freeze the counter.
 */
class DistanceMeter(
    private val maxAcc: Double = 35.0,
    private val minStep: Double = 12.0,
    private val maxSpeed: Double = 75.0,
) {
    private var aLat = Double.NaN
    private var aLon = Double.NaN
    private var aTime = 0L
    private var jumps = 0

    fun reset() { aLat = Double.NaN; aLon = Double.NaN; aTime = 0L; jumps = 0 }

    /** Returns metres to add for this fix (0 when ignored). acc < 0 = unknown accuracy. */
    fun feed(lat: Double, lon: Double, acc: Double, timeMs: Long): Double {
        if (acc > maxAcc) return 0.0
        if (aLat.isNaN()) { aLat = lat; aLon = lon; aTime = timeMs; return 0.0 }
        val d = haversine(aLat, aLon, lat, lon)
        if (d < maxOf(minStep, if (acc > 0) acc else 0.0)) return 0.0
        val dt = (timeMs - aTime) / 1000.0
        if (dt > 0 && d / dt > maxSpeed) {
            if (++jumps >= 3) { aLat = lat; aLon = lon; aTime = timeMs; jumps = 0 }
            return 0.0
        }
        jumps = 0
        aLat = lat; aLon = lon; aTime = timeMs
        return d
    }

    companion object {
        fun haversine(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val r = 6371000.0
            val p1 = Math.toRadians(lat1); val p2 = Math.toRadians(lat2)
            val dp = p2 - p1; val dl = Math.toRadians(lon2 - lon1)
            val h = sin(dp / 2) * sin(dp / 2) + cos(p1) * cos(p2) * sin(dl / 2) * sin(dl / 2)
            return 2 * r * asin(sqrt(minOf(1.0, h)))
        }
        /** "12.3" – one decimal, rounded up so 0.0 only shows when really done. */
        fun km1(m: Double): String {
            val tenths = Math.ceil(maxOf(0.0, m) / 100.0 - 1e-9).toLong()
            return "${tenths / 10}.${tenths % 10}"
        }
    }
}
