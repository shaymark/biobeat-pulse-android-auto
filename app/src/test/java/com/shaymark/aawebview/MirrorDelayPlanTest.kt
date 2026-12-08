package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MirrorDelayPlanTest {
    private val ms = 1_000_000L

    @Test fun clampStepsAndBounds() {
        assertEquals(0, MirrorDelayPlan.clamp(-40))
        assertEquals(0, MirrorDelayPlan.clamp(0))
        assertEquals(20, MirrorDelayPlan.clamp(11))
        assertEquals(260, MirrorDelayPlan.clamp(250)); assertEquals(240, MirrorDelayPlan.clamp(240))
        assertEquals(500, MirrorDelayPlan.clamp(900))
    }

    @Test fun capacityBounded() {
        assertEquals(0, MirrorDelayPlan.capacity(0))
        assertEquals(32, MirrorDelayPlan.capacity(500))   // 30 frames at 60 fps + 2
        assertEquals(8, MirrorDelayPlan.capacity(100))
    }

    @Test fun keepThinsToSixtyFps() {
        assertTrue(MirrorDelayPlan.keep(0, 0, false))
        assertFalse(MirrorDelayPlan.keep(1000 * ms, 1008 * ms, true))   // 120 fps source: same slot
        assertTrue(MirrorDelayPlan.keep(1000 * ms, 1017 * ms, true))
    }

    @Test fun pickNewestFrameOldEnough() {
        val ts = longArrayOf(0, 100 * ms, 200 * ms, 300 * ms)
        assertEquals(1, MirrorDelayPlan.pick(ts, 4, 350 * ms, 200 * ms))   // target 150 -> frame at 100
        assertEquals(3, MirrorDelayPlan.pick(ts, 4, 350 * ms, 0))
        assertEquals(0, MirrorDelayPlan.pick(ts, 4, 50 * ms, 500 * ms))    // nothing old enough -> oldest
        assertEquals(-1, MirrorDelayPlan.pick(ts, 0, 0, 0))
    }

    @Test fun memoryBoundAtMaxDelay() {
        // S24 portrait capture: 1080x2340 scaled to long side 1280 -> 590x1280
        val c = MirrorMath.capture(1080, 2340)
        val bytes = MirrorDelayPlan.bytes(500, c[0], c[1])
        assertTrue("bytes=$bytes", bytes <= 100L * 1024 * 1024)
    }
}
