package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DistanceTimerCoreTest {
    private val m1 = 1.0 / 111195.0 // ~1 m of latitude
    private val lat0 = 31.67
    private var now = 1_000_000L

    /** Drives [meters] north at 20 m/s from [fromM] (metres north of lat0), one fix per second. Returns the new position. */
    private fun drive(c: DistanceTimerCore, fromM: Double, meters: Double): Double {
        var pos = fromM; var left = meters
        while (left > 0) {
            val step = minOf(20.0, left); pos += step; left -= step; now += 1000
            c.onFix(lat0 + pos * m1, 34.57, 5.0, now, now)
        }
        return pos
    }

    @Test fun firstRunCountsDown() {
        val c = DistanceTimerCore(); c.start(10.0); c.onFix(lat0, 34.57, 5.0, now, now)
        drive(c, 0.0, 3000.0)
        assertEquals(7000.0, c.remainingM, 40.0)
    }

    @Test fun resetThenStartCountsAgain() {
        val c = DistanceTimerCore(); c.start(10.0); c.onFix(lat0, 34.57, 5.0, now, now)
        val p = drive(c, 0.0, 2000.0)
        c.reset()
        assertFalse(c.active); assertFalse(c.running); assertEquals(0.0, c.traveledM, 0.0)
        c.start(10.0)
        assertEquals(10000.0, c.remainingM, 0.0)
        val p2 = drive(c, p, 3000.0) // first fix only anchors
        assertEquals(7000.0, c.remainingM, 60.0)
        assertTrue(p2 > p)
    }

    @Test fun staleAnchorAfterResetIsNotUsed() {
        val c = DistanceTimerCore(); c.start(10.0); c.onFix(lat0, 34.57, 5.0, now, now)
        drive(c, 0.0, 1000.0)
        c.reset()
        now += 3_600_000L // an hour later, 80 km away: the old anchor must not poison / jump the counter
        c.start(5.0)
        val far = 80_000.0
        assertEquals(DistanceTimerCore.Result.IGNORED, c.onFix(lat0 + far * m1, 34.57, 5.0, now, now))
        assertEquals(5000.0, c.remainingM, 0.0)
        drive(c, far, 1000.0)
        assertEquals(4000.0, c.remainingM, 30.0)
    }

    @Test fun pauseResumeDoesNotCountTheGap() {
        val c = DistanceTimerCore(); c.start(10.0); c.onFix(lat0, 34.57, 5.0, now, now)
        val p = drive(c, 0.0, 1000.0)
        c.pause(); assertFalse(c.running)
        assertEquals(DistanceTimerCore.Result.IGNORED, c.onFix(lat0 + (p + 20) * m1, 34.57, 5.0, now + 1000, now + 1000)) // ignored while paused
        val before = c.remainingM
        now += 120_000L
        c.start(0.0); assertTrue(c.running); assertEquals(before, c.remainingM, 0.0)
        drive(c, p + 9000.0, 1000.0) // moved 9 km while paused: not counted
        assertEquals(before - 1000.0, c.remainingM, 30.0)
    }

    @Test fun startAfterReachingZeroWorks() {
        val c = DistanceTimerCore(); c.start(1.0); c.onFix(lat0, 34.57, 5.0, now, now)
        val p = drive(c, 0.0, 1100.0)
        assertTrue(c.done); assertFalse(c.running); assertEquals(0.0, c.remainingM, 0.0)
        assertTrue(c.start(0.0)) // «שוב»: same distance again
        assertFalse(c.done); assertEquals(1000.0, c.remainingM, 0.0)
        drive(c, p, 500.0)
        assertEquals(500.0, c.remainingM, 30.0)
        // and a brand new distance after done
        drive(c, p + 500.0, 600.0); assertTrue(c.done)
        c.start(2.0); assertEquals(2000.0, c.remainingM, 0.0); assertTrue(c.running)
    }

    @Test fun oldCachedFixIsIgnored() {
        val c = DistanceTimerCore(); c.start(5.0)
        assertEquals(DistanceTimerCore.Result.IGNORED, c.onFix(lat0, 34.57, 5.0, now - 60_000, now))
        // the stale fix must not have become the anchor: next real fixes still count from the first fresh one
        c.onFix(lat0 + 5000 * m1, 34.57, 5.0, now, now)
        c.onFix(lat0 + 5100 * m1, 34.57, 5.0, now + 5000, now + 5000)
        assertEquals(4900.0, c.remainingM, 5.0)
    }

    @Test fun restoredRunningTimerStartsWithFreshAnchor() {
        val c = DistanceTimerCore(); c.restore(10000.0, 4000.0, true, false)
        assertTrue(c.running)
        assertEquals(DistanceTimerCore.Result.IGNORED, c.onFix(lat0 + 30000 * m1, 34.57, 5.0, now, now))
        assertEquals(6000.0, c.remainingM, 0.0)
    }

    @Test fun repeatedStartDoesNotLoseProgressOrAnchorTwice() {
        val c = DistanceTimerCore(); c.start(10.0); c.onFix(lat0, 34.57, 5.0, now, now)
        val p = drive(c, 0.0, 1000.0)
        c.start(0.0) // e.g. page tap / watchdog re-arm: keeps progress
        assertEquals(9000.0, c.remainingM, 30.0)
        drive(c, p, 1000.0)
        assertEquals(8000.0, c.remainingM, 60.0)
    }
}
