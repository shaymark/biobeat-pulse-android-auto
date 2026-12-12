package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Test

class DistanceMeterTest {
    private val m1lat = 1.0 / 111195.0 // ~1 m of latitude

    @Test fun ignoresJitterWhileParked() {
        val m = DistanceMeter(); var sum = 0.0
        for (i in 0 until 200) sum += m.feed(31.67 + (i % 5) * 2 * m1lat, 34.57, 8.0, i * 1000L)
        assertEquals(0.0, sum, 1e-9)
    }
    @Test fun ignoresPoorAccuracy() {
        val m = DistanceMeter()
        m.feed(31.67, 34.57, 5.0, 0)
        assertEquals(0.0, m.feed(31.67 + 500 * m1lat, 34.57, 80.0, 20000), 1e-9)
    }
    @Test fun countsDriving() {
        val m = DistanceMeter(); var sum = 0.0
        for (i in 0..100) sum += m.feed(31.67 + i * 20 * m1lat, 34.57, 6.0, i * 1000L)
        assertEquals(2000.0, sum, 5.0)
    }
    @Test fun slowCrawlEventuallyCounts() {
        val m = DistanceMeter(); var sum = 0.0
        for (i in 0..100) sum += m.feed(31.67 + i * 1 * m1lat, 34.57, 5.0, i * 1000L)
        assertEquals(96.0, sum, 15.0)
    }
    @Test fun dropsTeleportThenRecovers() {
        val m = DistanceMeter()
        m.feed(31.67, 34.57, 5.0, 0)
        assertEquals(0.0, m.feed(31.67 + 5000 * m1lat, 34.57, 5.0, 1000), 1e-9)
        m.feed(31.67 + 5000 * m1lat, 34.57, 5.0, 2000); m.feed(31.67 + 5000 * m1lat, 34.57, 5.0, 3000)
        assertEquals(20.0, m.feed(31.67 + 5020 * m1lat, 34.57, 5.0, 4000), 1.0)
    }
    @Test fun km1() {
        assertEquals("0.0", DistanceMeter.km1(0.0)); assertEquals("0.1", DistanceMeter.km1(1.0))
        assertEquals("4.3", DistanceMeter.km1(4250.0)); assertEquals("10.0", DistanceMeter.km1(10000.0))
    }
}
