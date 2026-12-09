package com.shaymark.aawebview

/**
 * 2.28: pure decision logic for «🔄 אופקי / אנכי» (JVM-tested). How the PHONE is turned to landscape while mirroring, in order:
 *  1. OVERLAY  – invisible 0x0 TYPE_APPLICATION_OVERLAY window with screenOrientation (needs «הצגה מעל אפליקציות אחרות»,
 *                Android 12+: the top-most visible window with a fixed orientation wins, also over portrait-locked apps);
 *  2. SETTINGS – Settings.System ACCELEROMETER_ROTATION=0 + USER_ROTATION=90 (needs «שינוי הגדרות מערכת»; only a default,
 *                an on-screen app that asks for an orientation overrides it);
 *  3. car-side 90° rotation of the picture – only while the captured frame is still portrait (see [viewRotate]).
 */
object RotationPlan {
    enum class Method { NONE, OVERLAY, SETTINGS }

    /** SCREEN_ORIENTATION_PORTRAIT / SENSOR_LANDSCAPE (ActivityInfo values, duplicated so the logic stays JVM-testable). */
    const val ORIENT_PORTRAIT = 1
    const val ORIENT_SENSOR_LANDSCAPE = 6
    /** The overlay window only takes part in orientation decisions from Android 12 (API 31). */
    const val OVERLAY_MIN_SDK = 31
    /** After applying a phone rotation the capture needs a moment to follow; no car-side rotation during this time. */
    const val GRACE_MS = 1500L

    fun orientation(landscape: Boolean): Int = if (landscape) ORIENT_SENSOR_LANDSCAPE else ORIENT_PORTRAIT

    /** [want] = toggle on and a mirror session running. */
    fun method(want: Boolean, canOverlay: Boolean, canWrite: Boolean, sdk: Int): Method = when {
        !want -> Method.NONE
        canOverlay && sdk >= OVERLAY_MIN_SDK -> Method.OVERLAY
        canWrite -> Method.SETTINGS
        else -> Method.NONE
    }

    /** A planned OVERLAY whose window could not be added degrades to SETTINGS (if permitted) or NONE. */
    fun afterOverlayFailure(canWrite: Boolean): Method = if (canWrite) Method.SETTINGS else Method.NONE

    /**
     * Car-side 90° rotation of the picture: only when landscape is wanted AND the captured frame is still portrait.
     * While a phone rotation was just applied ([method] != NONE) wait [GRACE_MS] so the capture can follow (no flicker,
     * no double rotation); once the frame is landscape it is never rotated again.
     */
    fun viewRotate(want: Boolean, capW: Int, capH: Int, method: Method, msSinceApply: Long): Boolean =
        want && capW > 0 && capH > capW && (method == Method.NONE || msSinceApply >= GRACE_MS)

    /** Value for smState.landRes (the page explains it on screen). */
    fun result(pref: Boolean, mirroring: Boolean, method: Method, applied: Boolean, overlayFailed: Boolean, anyPerm: Boolean): String = when {
        !pref -> ""
        !mirroring -> "nomirror"
        method == Method.OVERLAY -> "overlay"
        method == Method.SETTINGS -> if (applied) "settings" else "writefail"
        overlayFailed -> "overlayfail"
        !anyPerm -> "noperm"
        else -> "none"
    }
}
