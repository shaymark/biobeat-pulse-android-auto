package com.shaymark.aawebview

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.widget.Toast

/**
 * «🔄 אופקי / אנכי» on the mirror page – turns the PHONE to landscape while mirroring ([RotationPlan] fallback order):
 *  2.28 1) invisible overlay window with screenOrientation ([RotationLock], needs «הצגה מעל אפליקציות אחרות»);
 *  2.27 2) Settings.System ACCELEROMETER_ROTATION=0 + USER_ROTATION=ROTATION_90 (needs WRITE_SETTINGS; only a default);
 *  2.28 3) the car rotates the picture itself (ScreenMirror) while the captured frame is still portrait.
 * The user's previous system values (path 2) are saved in SharedPreferences *before* the change and restored when mirroring
 * stops (page / notification / system / no page heartbeat), the toggle goes off, or – if the process was killed meanwhile –
 * on the next process start ([recover]). The overlay (path 1) is removed in all of those cases and dies with the process.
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
    private val main by lazy { Handler(Looper.getMainLooper()) }   // lazy: keeps the pure logic JVM-testable

    /** Method currently applied, when it was applied (elapsedRealtime) and the result string for the page. */
    @Volatile var method = RotationPlan.Method.NONE
        private set
    @Volatile private var appliedAt = 0L
    /** smState.landRes: overlay | settings | noperm | nomirror | writefail | overlayfail | none | "" */
    @Volatile var writeResult = ""
        private set
    /** Called after anything changed, so the mirror view re-lays out and re-checks the capture size (ScreenMirror). */
    @Volatile var onPrefChanged: (() -> Unit)? = null
    private var lastRecheck = 0L

    fun msSinceApply(): Long = if (method == RotationPlan.Method.NONE) Long.MAX_VALUE else SystemClock.elapsedRealtime() - appliedAt

    /** Car-side 90° rotation of the picture (fallback 3): only while the captured frame is still portrait. */
    fun viewRotate(c: Context, capW: Int, capH: Int): Boolean =
        RotationPlan.viewRotate(pref(c), capW, capH, method, msSinceApply())

    /** Called by ScreenMirror when a projection starts / stops. */
    fun onMirror(c: Context, running: Boolean) {
        mirroring = running
        sync(c)
    }

    /** Toggle from the page. */
    fun setLandscape(c: Context, on: Boolean) {
        setPref(c, on)
        sync(c)
    }

    /** Page heartbeat: pick up a permission the user granted meanwhile (throttled to 1 s). */
    fun recheck(c: Context) {
        val now = SystemClock.elapsedRealtime()
        if (now - lastRecheck < 1000) return
        lastRecheck = now
        if (!mirroring || !pref(c)) return
        val ctx = c.applicationContext
        val plan = RotationPlan.method(true, RotationLock.canDraw(ctx), canWrite(ctx), Build.VERSION.SDK_INT)
        if (plan != method || (plan == RotationPlan.Method.OVERLAY && !RotationLock.active)) sync(ctx)
    }

    /** All rotation work runs on the main thread (the overlay window needs it). */
    fun sync(c: Context) {
        if (Looper.myLooper() != Looper.getMainLooper()) { main.post { sync(c) }; return }
        doSync(c.applicationContext)
    }

    @Synchronized
    private fun doSync(ctx: Context) {
        val p = prefs(ctx)
        val pref = p.getBoolean(K_PREF, false)
        val want = mirroring && pref
        val canOverlay = RotationLock.canDraw(ctx)
        val canW = canWrite(ctx)
        var m = RotationPlan.method(want, canOverlay, canW, Build.VERSION.SDK_INT)
        var overlayFailed = false
        // 1) overlay window: add / update while wanted, remove otherwise
        if (m == RotationPlan.Method.OVERLAY) {
            if (!RotationLock.apply(ctx, true)) { m = RotationPlan.afterOverlayFailure(canW); overlayFailed = true }
        } else RotationLock.remove(ctx)
        // 2) system settings: only when the overlay is not in charge
        var applied = isSaved(ctx)
        when (decide(m == RotationPlan.Method.SETTINGS, canW, p.getBoolean(K_SAVED, false))) {
            Op.APPLY -> applied = applySettings(ctx, p)
            Op.RESTORE -> { restore(ctx, "sync"); applied = false }
            Op.NONE -> {}
        }
        val before = method
        if (m != before) { method = m; appliedAt = SystemClock.elapsedRealtime() }
        writeResult = RotationPlan.result(pref, mirroring, m, applied, overlayFailed, canOverlay || canW)
        Diag.log("mirror", "rotation: want=$want method=$m result=$writeResult overlay=$canOverlay write=$canW")
        onPrefChanged?.invoke()
    }

    private fun applySettings(ctx: Context, p: android.content.SharedPreferences): Boolean = runCatching {
        val accel = Settings.System.getInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 1)
        val user = Settings.System.getInt(ctx.contentResolver, Settings.System.USER_ROTATION, 0)
        // persist the backup first (commit), so a crash right after the write can still restore
        p.edit().putInt(K_ACCEL, accel).putInt(K_USER, user).putBoolean(K_SAVED, true).commit()
        val w1 = Settings.System.putInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0)
        val w2 = Settings.System.putInt(ctx.contentResolver, Settings.System.USER_ROTATION, ROTATION_90)
        // read back: a write can "succeed" without the value sticking
        val rbA = Settings.System.getInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, -1)
        val rbU = Settings.System.getInt(ctx.contentResolver, Settings.System.USER_ROTATION, -1)
        Diag.log("mirror", "rotation settings write (saved accel=$accel user=$user, read accel=$rbA user=$rbU)")
        w1 && w2 && rbA == 0 && rbU == ROTATION_90
    }.getOrElse { Diag.log("mirror", "rotation apply failed: ${it.message}"); false }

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

    /**
     * Opens the phone's permission page for Car Hub: «הצגה מעל אפליקציות אחרות» first (Android 12+), else «שינוי הגדרות מערכת»,
     * plus a Hebrew toast on the phone. The car shows its own message (page).
     */
    fun openPermission(c: Context) {
        val ctx = c.applicationContext
        val overlay = Build.VERSION.SDK_INT >= RotationPlan.OVERLAY_MIN_SDK && !RotationLock.canDraw(ctx)
        val action = if (overlay || canWrite(ctx)) Settings.ACTION_MANAGE_OVERLAY_PERMISSION else Settings.ACTION_MANAGE_WRITE_SETTINGS
        runCatching {
            Toast.makeText(ctx, if (action == Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
                "כדי לסובב את הטלפון לרוחב: אשרו «הצגה מעל אפליקציות אחרות» עבור Car Hub"
            else "כדי לסובב את הטלפון לרוחב: אשרו «שינוי הגדרות מערכת» עבור Car Hub", Toast.LENGTH_LONG).show()
        }
        runCatching {
            ctx.startActivity(Intent(action, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure {
            runCatching { ctx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }
}
