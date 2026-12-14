package com.shaymark.aawebview

import com.shaymark.aawebview.ParkingCore.Fix
import com.shaymark.aawebview.ParkingCore.Lot
import com.shaymark.aawebview.ParkingCore.Mode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ParkingCoreTest {
    private val t0 = 1_000_000_000L
    // 0.001° lat ≈ 111 m
    private val lat = 32.0740; private val lon = 34.7920

    @Test fun bestFixTakesLatestGoodFixNotOldestMostAccurate() {
        val fixes = listOf(
            Fix(lat - 0.01, lon, 4.0, t0 - 240_000),   // very accurate but 1 km back on the road
            Fix(lat, lon, 12.0, t0 - 30_000),          // at the lot entrance
            Fix(lat + 0.0003, lon, 150.0, t0 - 5_000), // underground: bad
        )
        assertEquals(fixes[1], ParkingCore.bestFix(fixes, t0))
    }

    @Test fun bestFixFallsBackToMostAccurateWhenNoneGood() {
        val fixes = listOf(Fix(lat, lon, 90.0, t0 - 60_000), Fix(lat, lon, 60.0, t0 - 50_000), Fix(lat, lon, 200.0, t0 - 1000))
        assertEquals(60.0, ParkingCore.bestFix(fixes, t0)!!.acc, 0.0)
    }

    @Test fun bestFixIgnoresFixesOutsideWindow() {
        assertNull(ParkingCore.bestFix(listOf(Fix(lat, lon, 5.0, t0 - 6 * 60_000)), t0))
        assertNull(ParkingCore.bestFix(emptyList(), t0))
    }

    @Test fun unknownAccuracyCountsAsGood() {
        val fixes = listOf(Fix(lat, lon, 10.0, t0 - 60_000), Fix(lat + 0.0001, lon, -1.0, t0 - 10_000))
        assertEquals(-1.0, ParkingCore.bestFix(fixes, t0)!!.acc, 0.0)
    }

    @Test fun bufferDropsOldAndDuplicateFixes() {
        val b = ParkingCore.FixBuffer(keepMs = 60_000)
        b.add(Fix(lat, lon, 5.0, t0))
        b.add(Fix(lat, lon, 5.0, t0 + 500))          // keep-alive re-send
        b.add(Fix(0.0, 0.0, 5.0, t0 + 600))          // invalid
        assertEquals(1, b.size)
        b.add(Fix(lat + 0.001, lon, 5.0, t0 + 70_000))
        assertEquals(1, b.size)
        assertEquals(lat + 0.001, b.snapshot()[0].lat, 0.0)
    }

    @Test fun distanceIsAboutRight() {
        val d = ParkingCore.distanceM(lat, lon, lat + 0.001, lon)
        assertTrue("d=$d", d in 110.0..112.5)
    }

    @Test fun matchLotPicksNearestWithinRadius() {
        val lots = listOf(Lot("a", "עבודה", lat + 0.0005, lon), Lot("b", "קניון", lat + 0.0002, lon), Lot("c", "בית", lat + 0.01, lon))
        assertEquals("b", ParkingCore.matchLot(lots, lat, lon)!!.id)
        assertNull(ParkingCore.matchLot(lots, lat - 0.005, lon))
        // ~78 m in, ~89 m out
        assertEquals("x", ParkingCore.matchLot(listOf(Lot("x", "x", lat + 0.0007, lon)), lat, lon)!!.id)
        assertNull(ParkingCore.matchLot(listOf(Lot("x", "x", lat + 0.0008, lon)), lat, lon))
    }

    @Test fun decideRespectsMode() {
        val lots = listOf(Lot("a", "עבודה", lat, lon))
        val near = Fix(lat + 0.0002, lon, 10.0, t0)
        val far = Fix(lat + 0.01, lon, 10.0, t0)
        assertFalse(ParkingCore.decide(Mode.OFF, near, lots).ask)
        assertTrue(ParkingCore.decide(Mode.ALL, far, lots).ask)
        assertNull(ParkingCore.decide(Mode.ALL, far, lots).lot)
        assertTrue(ParkingCore.decide(Mode.ALL, null, lots).ask)
        assertEquals("a", ParkingCore.decide(Mode.LOTS, near, lots).lot!!.id)
        assertFalse(ParkingCore.decide(Mode.LOTS, far, lots).ask)
        assertFalse(ParkingCore.decide(Mode.LOTS, null, lots).ask)
        assertFalse(ParkingCore.decide(Mode.LOTS, near, emptyList()).ask)
    }

    @Test fun modeParsingDefaultsToLots() {
        assertEquals(Mode.LOTS, Mode.of(null))
        assertEquals(Mode.LOTS, Mode.of("weird"))
        assertEquals(Mode.ALL, Mode.of("all"))
        assertEquals(Mode.OFF, Mode.of("off"))
    }

    @Test fun quickFloorsPutLastFloorFirst() {
        assertEquals(listOf("-1", "-2"), ParkingCore.quickFloors(null))
        assertEquals(listOf("-3", "-1"), ParkingCore.quickFloors("-3"))
        assertEquals(listOf("-1", "-2"), ParkingCore.quickFloors("-1"))
        assertEquals(listOf("P2", "-1"), ParkingCore.quickFloors("P2"))
    }

    @Test fun labelsAndCleaning() {
        assertEquals("\u200E-2", ParkingCore.floorLabel("-2"))
        assertEquals("גג", ParkingCore.floorLabel("גג"))
        assertEquals("-2", ParkingCore.cleanFloor(" -2\n"))
        assertEquals(20, ParkingCore.cleanFloor("x".repeat(50)).length)
        assertEquals("חניון 2", ParkingCore.nextLotName(listOf(Lot("a", "חניון 1", lat, lon))))
    }
}
