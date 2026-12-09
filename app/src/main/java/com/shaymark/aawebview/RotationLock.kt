package com.shaymark.aawebview

import android.content.Context
import android.graphics.PixelFormat
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager

/**
 * 2.28: forces the PHONE's orientation with an invisible 0x0 TYPE_APPLICATION_OVERLAY window whose
 * WindowManager.LayoutParams.screenOrientation is set. The window manager lets the top-most visible window that asks for a
 * fixed orientation decide (Android 12+), so this also turns the home screen and portrait-locked apps.
 * Needs «הצגה מעל אפליקציות אחרות» (SYSTEM_ALERT_WINDOW, Settings.canDrawOverlays). MAIN THREAD ONLY. Never leaks: removed when
 * the mirror stops, the toggle goes off, the mirror service is destroyed (ScreenMirror.stop -> MirrorRotation.onMirror(false)).
 */
object RotationLock {
    private var view: View? = null
    private var wm: WindowManager? = null
    private var orientation = -1

    val active: Boolean get() = view != null

    fun canDraw(c: Context): Boolean = runCatching { Settings.canDrawOverlays(c.applicationContext) }.getOrDefault(false)

    private fun params(orientation: Int) = WindowManager.LayoutParams(
        0, 0, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT
    ).apply { gravity = Gravity.TOP or Gravity.START; screenOrientation = orientation }

    /** Add the window the first time, update it afterwards. False when it could not be shown (no permission, error). */
    fun apply(c: Context, landscape: Boolean): Boolean {
        val ctx = c.applicationContext
        if (!canDraw(ctx)) { remove(ctx); return false }
        val o = RotationPlan.orientation(landscape)
        return runCatching {
            val m = wm ?: ctx.getSystemService(WindowManager::class.java).also { wm = it }
            val v = view
            if (v == null) {
                val nv = View(ctx)
                m.addView(nv, params(o)); view = nv
            } else if (orientation != o) {
                m.updateViewLayout(v, params(o))
            }
            orientation = o
            true
        }.getOrElse { Diag.log("mirror", "rotation overlay failed: ${it.javaClass.simpleName}: ${it.message}"); remove(ctx); false }
    }

    fun remove(c: Context) {
        val v = view ?: return
        view = null; orientation = -1
        runCatching { (wm ?: c.applicationContext.getSystemService(WindowManager::class.java)).removeViewImmediate(v) }
            .onFailure { Diag.log("mirror", "rotation overlay remove failed: ${it.message}") }
    }
}
