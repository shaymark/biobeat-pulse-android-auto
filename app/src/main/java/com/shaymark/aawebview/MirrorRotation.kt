package com.shaymark.aawebview

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings

/**
 * 2.27: «🔄 אופקי / אנכי» on the mirror page. Forces the PHONE into landscape while mirroring by writing
 * Settings.System ACCELEROMETER_ROTATION=0 + USER_ROTATION=ROTATION_90 (needs the WRITE_SETTINGS special permission).
 * The user's previous values are saved in SharedPreferences *before* the change and restored when mirroring stops
 * (page / notification / system / no page heartbeat), the toggle goes off, the car session or phone screen is destroyed,
 * or – if the process was killed meanwhile – on the next process start ([recover]).
 */
object MirrorRotation {
    private const val P = "mirror"
    private const val K_PREF = "landscape"          // the toggle
    private const val K_SAVED = "rotSaved"          // we changed the system and must restore
    private const val K_ACCEL = "rotSavedAccel"
    private const val K_USER = "rotSavedUser"
    const val ROTATION_90 = 1

    /** What to do with the system rotation settings. Pure (JVM-tested). */
    enum class Op { NONE, APPLY, RESTORE }

    /**
     * [want] = toggle on and a mirror session is running; [saved] = we hold the user's previous values.
     * Apply only when wanted, permitted and not yet applied; restore whenever we hold saved values and no longer want them.
     */
    fun decide(want: Boolean, permitted: Boolean, saved: Boolean): Op = when {
        want && permitted && !saved -> Op.APPLY
        saved && !(want && permitted) -> Op.RESTORE
        else -> Op.NONE
    }

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(P, Context.MODE_PRIVATE)

    fun pref(c: Context) = prefs(c).getBoolean(K_PREF, false)
    fun setPref(c: Context, on: Boolean) { prefs(c).edit().putBoolean(K_PREF, on).apply() }
    fun canWrite(c: Context) = runCatching { Settings.System.canWrite(c.applicationContext) }.getOrDefault(false)
    fun isSaved(c: Context) = prefs(c).getBoolean(K_SAVED, false)

    @Volatile private var mirroring = false

    /** Called by ScreenMirror when a projection starts / stops. */
    fun onMirror(c: Context, running: Boolean) {
        mirroring = running
        if (running && pref(c) && !canWrite(c)) writeResult = "noperm"
        if (!running && writeResult == "nomirror") writeResult = ""
        sync(c)
    }

    /**
     * 2.28: «rotate the mirrored picture in the car» – the page-side fallback. USER_ROTATION is only honoured "when no
     * on-screen Activity expresses a preference", and Samsung keeps the home screen portrait by default, so the phone
     * often stays portrait even after a successful write. The car then rotates the picture itself (90°), unless the
     * captured phone screen is already landscape.
     */
    fun viewRotate(wantLandscape: Boolean, capW: Int, capH: Int): Boolean =
        wantLandscape && capW > 0 && capH > 0 && capH > capW

    /** Result of the last system-rotation write: "" (none) | ok | noperm | nomirror | writefail. */
    @Volatile var writeResult = ""
        private set
    /** Called after the toggle changes, so the mirror view can re-layout (ScreenMirror). */
    @Volatile var onPrefChanged: (() -> Unit)? = null

    /** Toggle from the page. */
    fun setLandscape(c: Context, on: Boolean) {
        setPref(c, on)
        if (!on) writeResult = ""
        else if (!canWrite(c)) writeResult = "noperm"
        else if (!mirroring) writeResult = "nomirror"
        sync(c)
        onPrefChanged?.invoke()
    }

    @Synchronized
    fun sync(c: Context) {
        val ctx = c.applicationContext
        val p = prefs(ctx)
        when (decide(mirroring && p.getBoolean(K_PREF, false), canWrite(ctx), p.getBoolean(K_SAVED, false))) {
            Op.APPLY -> runCatching {
                val accel = Settings.System.getInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 1)
                val user = Settings.System.getInt(ctx.contentResolver, Settings.System.USER_ROTATION, 0)
                // persist the backup first (commit), so a crash right after the write can still restore
                p.edit().putInt(K_ACCEL, accel).putInt(K_USER, user).putBoolean(K_SAVED, true).commit()
                val w1 = Settings.System.putInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0)
                val w2 = Settings.System.putInt(ctx.contentResolver, Settings.System.USER_ROTATION, ROTATION_90)
                // read back: a write can "succeed" without the value sticking
                val rbA = Settings.System.getInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, -1)
                val rbU = Settings.System.getInt(ctx.contentResolver, Settings.System.USER_ROTATION, -1)
                writeResult = if (w1 && w2 && rbA == 0 && rbU == ROTATION_90) "ok" else "writefail"
                Diag.log("mirror", "rotation: landscape write=$writeResult (saved accel=$accel user=$user, read accel=$rbA user=$rbU)")
            }.onFailure { writeResult = "writefail"; Diag.log("mirror", "rotation apply failed: ${it.message}") }
            Op.RESTORE -> restore(ctx, "sync")
            Op.NONE -> {}
        }
    }

    @Synchronized
    fun restore(c: Context, why: String) {
        val ctx = c.applicationContext
        val p = prefs(ctx)
        if (!p.getBoolean(K_SAVED, false)) return
        if (!canWrite(ctx)) { Diag.log("mirror", "rotation restore ($why): no WRITE_SETTINGS, keeping backup"); return }
        runCatching {
            Settings.System.putInt(ctx.contentResolver, Settings.System.USER_ROTATION, p.getInt(K_USER, 0))
            Settings.System.putInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, p.getInt(K_ACCEL, 1))
            p.edit().putBoolean(K_SAVED, false).commit()
            Diag.log("mirror", "rotation restored ($why)")
        }.onFailure { Diag.log("mirror", "rotation restore failed: ${it.message}") }
    }

    /** Process start: a backup left by a killed process and no running mirror -> restore. */
    fun recover(c: Context) {
        if (!mirroring && isSaved(c)) restore(c, "recover")
    }

    /** Opens the phone's «Modify system settings» page for Car Hub. */
    fun openPermission(c: Context) {
        val ctx = c.applicationContext
        runCatching {
            ctx.startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${ctx.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure {
            runCatching { ctx.startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }
}
