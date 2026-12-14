package com.shaymark.aawebview

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 2.33 «תזכורת חנייה»: the pure logic behind [Parking] (no Android types, JVM-tested in ParkingCoreTest).
 *  - [FixBuffer] keeps the last few minutes of GPS fixes while Android Auto is connected;
 *  - [bestFix] picks the fix that represents where the car was left (underground lots have no signal, so the last
 *    fixes before the disconnect are often bad: take the LATEST good one in the window, else the most accurate one);
 *  - [matchLot] finds a saved lot within [LOT_RADIUS_M] of that fix;
 *  - [decide] applies the settings mode (off / every parking / only my lots).
 */
object ParkingCore {
    const val LOT_RADIUS_M = 80.0
    const val GOOD_ACC_M = 35.0
    const val WINDOW_MS = 5 * 60_000L

    data class Fix(val lat: Double, val lon: Double, val acc: Double, val atMs: Long) {
        /** acc < 0 = unknown accuracy (some car GPS units): treated as good. */
        val good get() = acc < 0 || acc <= GOOD_ACC_M
    }
    data class Lot(val id: String, val name: String, val lat: Double, val lon: Double, val lastFloor: String = "")

    enum class Mode(val key: String) {
        OFF("off"), ALL("all"), LOTS("lots");
        companion object {
            val DEFAULT = LOTS
            fun of(s: String?): Mode = values().firstOrNull { it.key == s } ?: DEFAULT
        }
    }

    /** Ring of recent fixes (oldest dropped after [keepMs] or [max] entries). */
    class FixBuffer(private val keepMs: Long = 10 * 60_000L, private val max: Int = 600) {
        private val list = ArrayDeque<Fix>()
        val size get() = list.size
        fun add(f: Fix) {
            if (f.lat !in -90.0..90.0 || f.lon !in -180.0..180.0 || (f.lat == 0.0 && f.lon == 0.0)) return
            val last = list.lastOrNull()
            if (last != null && last.lat == f.lat && last.lon == f.lon && last.acc == f.acc && f.atMs - last.atMs < 2000) return
            list.addLast(f)
            while (list.size > max || (list.isNotEmpty() && f.atMs - list.first().atMs > keepMs)) list.removeFirst()
        }
        fun snapshot(): List<Fix> = list.toList()
        fun clear() = list.clear()
    }

    /**
     * The fix that best marks where the car was left at [endMs]: among fixes in [endMs - windowMs, endMs + 5 s],
     * the latest GOOD one (accuracy <= [GOOD_ACC_M]); if none is good, the most accurate (ties: the later one); null if none.
     */
    fun bestFix(fixes: List<Fix>, endMs: Long, windowMs: Long = WINDOW_MS): Fix? {
        val c = fixes.filter { it.atMs in (endMs - windowMs)..(endMs + 5000) }
        if (c.isEmpty()) return null
        c.filter { it.good }.maxByOrNull { it.atMs }?.let { return it }
        return c.minWithOrNull(compareBy<Fix> { it.acc }.thenByDescending { it.atMs })
    }

    fun distanceM(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371008.8
        val p1 = Math.toRadians(lat1); val p2 = Math.toRadians(lat2)
        val dp = p2 - p1; val dl = Math.toRadians(lon2 - lon1)
        val a = sin(dp / 2) * sin(dp / 2) + cos(p1) * cos(p2) * sin(dl / 2) * sin(dl / 2)
        return 2 * r * asin(sqrt(minOf(1.0, a)))
    }

    /** Nearest saved lot within [radiusM] of (lat, lon), or null. */
    fun matchLot(lots: List<Lot>, lat: Double, lon: Double, radiusM: Double = LOT_RADIUS_M): Lot? =
        lots.map { it to distanceM(lat, lon, it.lat, it.lon) }.filter { it.second <= radiusM }.minByOrNull { it.second }?.first

    data class Decision(val ask: Boolean, val lot: Lot?, val reason: String)

    /** What to do when the car disconnects: [fix] = [bestFix] (null = no usable location). */
    fun decide(mode: Mode, fix: Fix?, lots: List<Lot>): Decision {
        val lot = fix?.let { matchLot(lots, it.lat, it.lon) }
        return when (mode) {
            Mode.OFF -> Decision(false, null, "mode off")
            Mode.ALL -> Decision(true, lot, if (fix == null) "every parking, no fix" else if (lot != null) "every parking, lot ${lot.id}" else "every parking")
            Mode.LOTS -> when {
                fix == null -> Decision(false, null, "my lots only, no fix")
                lot == null -> Decision(false, null, "my lots only, no lot within ${LOT_RADIUS_M.toInt()} m")
                else -> Decision(true, lot, "my lots only, lot ${lot.id}")
            }
        }
    }

    /** The two floors offered as notification buttons (the third is «אחר»): the lot's last floor first. */
    fun quickFloors(lastFloor: String?): List<String> {
        val common = listOf("-1", "-2", "-3", "0")
        val last = lastFloor?.trim().orEmpty()
        if (last.isEmpty()) return common.take(2)
        return listOf(last, common.first { it != last })
    }

    /** "-2" → "‎-2" (LRM so the minus stays on the left in Hebrew text); free text unchanged. */
    fun floorLabel(f: String): String {
        val t = f.trim()
        return if (Regex("^[+-]?\\d+$").matches(t)) "\u200E" + t else t
    }

    /** Cleans a floor value from the page / a notification button (max 20 chars, no control characters). */
    fun cleanFloor(f: String?): String = f.orEmpty().replace(Regex("[\\p{Cntrl}]"), "").trim().take(20)
    fun cleanText(s: String?, max: Int): String = s.orEmpty().replace(Regex("[\\p{Cntrl}]"), " ").trim().take(max)

    /** Next default lot name: «חניון N» with the lowest free N. */
    fun nextLotName(lots: List<Lot>): String {
        var n = 1
        while (lots.any { it.name == "חניון $n" }) n++
        return "חניון $n"
    }
}
