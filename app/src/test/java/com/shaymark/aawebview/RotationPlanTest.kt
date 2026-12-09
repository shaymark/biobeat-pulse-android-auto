package com.shaymark.aawebview

import com.shaymark.aawebview.RotationPlan.Method
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RotationPlanTest {
    private fun m(want: Boolean = true, overlay: Boolean = false, write: Boolean = false, sdk: Int = 34) =
        RotationPlan.method(want, overlay, write, sdk)

    @Test fun fallbackOrderOverlayThenSettingsThenNone() {
        assertEquals(Method.OVERLAY, m(overlay = true, write = true))      // both permissions: overlay wins, settings untouched
        assertEquals(Method.OVERLAY, m(overlay = true))
        assertEquals(Method.SETTINGS, m(write = true))                     // no overlay permission -> USER_ROTATION path
        assertEquals(Method.NONE, m())                                     // nothing granted -> only the car-side rotation remains
    }

    @Test fun nothingWhenNotWanted() {
        assertEquals(Method.NONE, m(want = false, overlay = true, write = true))
    }

    @Test fun overlayNeedsAndroid12() {
        assertEquals(Method.SETTINGS, m(overlay = true, write = true, sdk = 30))
        assertEquals(Method.NONE, m(overlay = true, sdk = 30))
        assertEquals(Method.OVERLAY, m(overlay = true, sdk = 31))
    }

    @Test fun overlayFailureDegrades() {
        assertEquals(Method.SETTINGS, RotationPlan.afterOverlayFailure(canWrite = true))
        assertEquals(Method.NONE, RotationPlan.afterOverlayFailure(canWrite = false))
    }

    @Test fun orientationValuesMatchActivityInfo() {
        assertEquals(6, RotationPlan.orientation(true))    // SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        assertEquals(1, RotationPlan.orientation(false))   // SCREEN_ORIENTATION_PORTRAIT
    }

    @Test fun carSideRotationOnlyWhileFrameIsPortrait() {
        // nothing applied (no permission): immediate, but only for a portrait frame
        assertTrue(RotationPlan.viewRotate(true, 590, 1280, Method.NONE, Long.MAX_VALUE))
        assertFalse(RotationPlan.viewRotate(true, 1280, 590, Method.NONE, Long.MAX_VALUE))   // frame already landscape: no double rotation
        assertFalse(RotationPlan.viewRotate(false, 590, 1280, Method.NONE, Long.MAX_VALUE))  // toggle off
        assertFalse(RotationPlan.viewRotate(true, 0, 0, Method.NONE, 0))                     // no capture yet
        assertFalse(RotationPlan.viewRotate(true, 800, 800, Method.NONE, 0))                 // square
    }

    @Test fun carSideRotationWaitsForThePhoneToTurn() {
        // overlay / settings applied just now: the frame is still portrait for a moment -> no flicker
        assertFalse(RotationPlan.viewRotate(true, 590, 1280, Method.OVERLAY, 200))
        assertFalse(RotationPlan.viewRotate(true, 590, 1280, Method.SETTINGS, RotationPlan.GRACE_MS - 1))
        // the phone did not turn (portrait-only screen etc.): after the grace time the car takes over
        assertTrue(RotationPlan.viewRotate(true, 590, 1280, Method.OVERLAY, RotationPlan.GRACE_MS))
        // the phone turned: never rotated again, however long it takes
        assertFalse(RotationPlan.viewRotate(true, 1280, 590, Method.OVERLAY, 10_000))
    }

    @Test fun resultStringsForThePage() {
        assertEquals("", RotationPlan.result(false, true, Method.NONE, false, false, true))
        assertEquals("nomirror", RotationPlan.result(true, false, Method.NONE, false, false, true))
        assertEquals("overlay", RotationPlan.result(true, true, Method.OVERLAY, false, false, true))
        assertEquals("settings", RotationPlan.result(true, true, Method.SETTINGS, true, false, true))
        assertEquals("writefail", RotationPlan.result(true, true, Method.SETTINGS, false, false, true))
        assertEquals("overlayfail", RotationPlan.result(true, true, Method.NONE, false, true, true))
        assertEquals("noperm", RotationPlan.result(true, true, Method.NONE, false, false, false))
    }

    @Test fun settingsPathIsLeftAloneWhileOverlayIsInCharge() {
        // overlay chosen -> the settings step must not apply, and must restore an old backup
        assertEquals(MirrorRotation.Op.NONE, MirrorRotation.decide(want = false, permitted = true, saved = false))
        assertEquals(MirrorRotation.Op.RESTORE, MirrorRotation.decide(want = false, permitted = true, saved = true))
    }
}
