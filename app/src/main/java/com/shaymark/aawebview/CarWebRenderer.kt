package com.shaymark.aawebview

import android.app.Presentation
import android.content.Context
import android.graphics.Color
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Display
import android.view.InputDevice
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import androidx.car.app.CarContext
import androidx.car.app.SurfaceCallback
import androidx.car.app.SurfaceContainer

/**
 * Renders a WebView into the Android Auto map surface:
 * car Surface -> private VirtualDisplay -> Presentation -> WebView.
 * Car touch callbacks are converted into synthetic MotionEvents for the WebView.
 * The VirtualDisplay survives surface loss (setSurface(null)) so the page keeps its state.
 */
class CarWebRenderer(
    private val carContext: CarContext,
    private val onModeChanged: () -> Unit = {},
) : SurfaceCallback {
    /**
     * Android Auto only reports drag *deltas* (onScroll), never where the finger is.
     * WALK: every drag is replayed as a held virtual joystick in the lower-left
     *       (City Pulse's stick only grabs touches that start at x < 45%, y > 30%).
     * LOOK: drags start at the screen centre (scroll pages, look around, swipe 2048).
     */
    enum class DragMode { WALK, LOOK }
    private var manualMode: DragMode? = null
    private var lastHost: String? = null

    private val main = Handler(Looper.getMainLooper())
    private var virtualDisplay: VirtualDisplay? = null
    private var presentation: WebPresentation? = null
    private var width = 0
    private var height = 0
    private var visibleArea: Rect? = null

    // Synthetic drag state for onScroll
    private var dragging = false
    private var dragDownTime = 0L
    private var dragX = 0f
    private var dragY = 0f
    private var anchorX = 0f
    private var anchorY = 0f
    private val endDrag = Runnable { finishDrag() }

    private val webView: WebView? get() = presentation?.webView

    private var dpi = 0

    override fun onSurfaceAvailable(container: SurfaceContainer) = runOnMain {
        val surface = container.surface ?: return@runOnMain
        val w = container.width
        val h = container.height
        val d = container.dpi.takeIf { it > 0 } ?: 160
        if (w <= 0 || h <= 0) return@runOnMain
        Log.i(TAG, "surface ${w}x$h @${d}dpi")
        val vd = virtualDisplay
        if (vd != null && w == width && h == height && d == dpi && presentation != null) {
            // Same size: just re-attach the new surface.
            vd.surface = surface
            return@runOnMain
        }
        // New or changed size (e.g. Coolwalk dashboard card <-> expanded full screen):
        // rebuild the display and presentation at the full surface size, keeping page state.
        finishDrag()
        val saved = presentation?.saveWebState()
        presentation?.let { it.setOnDismissListener(null); it.dismiss() }
        presentation = null
        vd?.release()
        width = w; height = h; dpi = d
        visibleArea = null
        val dm = carContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val created = dm.createVirtualDisplay(
            "AAWebView", w, h, d, surface,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY
        )
        virtualDisplay = created
        showPresentation(created.display, saved)
    }

    private fun showPresentation(display: Display, saved: Bundle?) {
        try {
            val p = WebPresentation(carContext, display, saved) { onPageChanged(it) }
            p.setOnDismissListener { if (presentation === p) presentation = null }
            p.show()
            presentation = p
        } catch (e: Exception) {
            Log.e(TAG, "Could not show presentation on car surface", e)
        }
    }

    override fun onVisibleAreaChanged(visibleArea: Rect) { this.visibleArea = Rect(visibleArea) }
    override fun onStableAreaChanged(stableArea: Rect) {}

    override fun onSurfaceDestroyed(container: SurfaceContainer) = runOnMain {
        finishDrag()
        // Keep the display + WebView alive so the page is not reloaded when the surface returns.
        virtualDisplay?.surface = null
    }

    // ---- touch input ----

    private val density get() = (if (dpi > 0) dpi else 160) / 160f
    private var dragMode = DragMode.LOOK

    private fun hostOf(url: String?): String? = url?.let { runCatching { Uri.parse(it).host }.getOrNull() }

    /** Called on every page load so the mode follows the site (WALK on City Pulse). */
    fun onPageChanged(url: String?) = runOnMain {
        val host = hostOf(url)
        if (host != lastHost) {
            lastHost = host
            manualMode = null
            finishDrag()
            onModeChanged()
        }
    }

    fun currentMode(): DragMode {
        manualMode?.let { return it }
        val host = lastHost ?: hostOf(webView?.url)
        return if (host != null && host.startsWith("biobeat-pulse-city")) DragMode.WALK else DragMode.LOOK
    }

    fun toggleMode() = runOnMain {
        finishDrag()
        manualMode = if (currentMode() == DragMode.WALK) DragMode.LOOK else DragMode.WALK
        onModeChanged()
    }

    override fun onClick(x: Float, y: Float) = runOnMain {
        val t = SystemClock.uptimeMillis()
        if (dragging && dragMode == DragMode.WALK) {
            // Keep the joystick held (pointer 0) and tap with a second finger (pointer 1),
            // so JUMP / other buttons work while walking.
            val stick = P(0, dragX, dragY)
            val tap = P(1, x, y)
            val idx1 = 1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT
            dispatchPointers(MotionEvent.ACTION_POINTER_DOWN or idx1, dragDownTime, t, listOf(stick, tap))
            dispatchPointers(MotionEvent.ACTION_POINTER_UP or idx1, dragDownTime, t + 60, listOf(stick, tap))
            return@runOnMain
        }
        finishDrag()
        dispatch(MotionEvent.ACTION_DOWN, t, t, x, y)
        dispatch(MotionEvent.ACTION_UP, t, t + 60, x, y)
    }

    override fun onScroll(distanceX: Float, distanceY: Float) = runOnMain {
        val now = SystemClock.uptimeMillis()
        if (!dragging) {
            dragMode = currentMode()
            val area = visibleArea?.takeIf { !it.isEmpty } ?: Rect(0, 0, width, height)
            if (dragMode == DragMode.WALK) {
                // Lower-left of the visible area, safely inside City Pulse's stick zone.
                anchorX = (area.left + area.width() * 0.20f).coerceAtMost(width * 0.40f)
                anchorY = (area.top + area.height() * 0.68f).coerceAtLeast(height * 0.35f)
            } else {
                anchorX = area.exactCenterX(); anchorY = area.exactCenterY()
            }
            dragX = anchorX; dragY = anchorY
            dragDownTime = now
            dragging = true
            dispatch(MotionEvent.ACTION_DOWN, dragDownTime, now, dragX, dragY)
        }
        // GestureDetector convention: distance = previous - current
        dragX -= distanceX
        dragY -= distanceY
        var hitEdge = false
        if (dragMode == DragMode.WALK) {
            // Clamp to the stick radius so reversing direction responds immediately;
            // a full push (radius) is City Pulse's sprint.
            val r = STICK_RADIUS_DP * density
            val dx = dragX - anchorX; val dy = dragY - anchorY
            val len = Math.hypot(dx.toDouble(), dy.toDouble()).toFloat()
            if (len > r) { dragX = anchorX + dx / len * r; dragY = anchorY + dy / len * r }
        } else {
            hitEdge = dragX < 1 || dragY < 1 || dragX > width - 2 || dragY > height - 2
        }
        dragX = dragX.coerceIn(1f, (width - 2).toFloat())
        dragY = dragY.coerceIn(1f, (height - 2).toFloat())
        dispatch(MotionEvent.ACTION_MOVE, dragDownTime, now, dragX, dragY)
        main.removeCallbacks(endDrag)
        // Android Auto never reports finger-up, so release after a quiet period.
        // WALK holds longer so a slow / steady push keeps walking.
        if (hitEdge) finishDrag()
        else main.postDelayed(endDrag, if (dragMode == DragMode.WALK) WALK_IDLE_MS else LOOK_IDLE_MS)
    }

    override fun onFling(velocityX: Float, velocityY: Float) = runOnMain {
        if (dragging && dragMode == DragMode.WALK) return@runOnMain // finger lifted soon; idle timer releases
        finishDrag()
        webView?.flingScroll(-velocityX.toInt(), -velocityY.toInt())
    }

    override fun onScale(focusX: Float, focusY: Float, scaleFactor: Float) = runOnMain {
        if (scaleFactor > 0f) webView?.zoomBy(scaleFactor.coerceIn(0.5f, 2f))
    }

    private fun finishDrag() {
        main.removeCallbacks(endDrag)
        if (!dragging) return
        dragging = false
        dispatch(MotionEvent.ACTION_UP, dragDownTime, SystemClock.uptimeMillis(), dragX, dragY)
    }

    private data class P(val id: Int, val x: Float, val y: Float)

    private fun dispatch(action: Int, downTime: Long, eventTime: Long, x: Float, y: Float) =
        dispatchPointers(action, downTime, eventTime, listOf(P(0, x, y)))

    private fun dispatchPointers(action: Int, downTime: Long, eventTime: Long, ps: List<P>) {
        val wv = webView ?: return
        val props = Array(ps.size) { i ->
            MotionEvent.PointerProperties().apply { id = ps[i].id; toolType = MotionEvent.TOOL_TYPE_FINGER }
        }
        val coords = Array(ps.size) { i ->
            MotionEvent.PointerCoords().apply { x = ps[i].x; y = ps[i].y; pressure = 1f; size = 1f }
        }
        val ev = MotionEvent.obtain(downTime, eventTime, action, ps.size, props, coords,
            0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
        wv.dispatchTouchEvent(ev)
        ev.recycle()
    }

    fun reload() = runOnMain { webView?.reload() }

    fun goHome() = runOnMain { webView?.loadUrl(WebSetup.START_URL) }

    fun release() = runOnMain {
        finishDrag()
        presentation?.dismiss(); presentation = null
        virtualDisplay?.release(); virtualDisplay = null
    }

    private inline fun runOnMain(crossinline block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post { block() }
    }

    private class WebPresentation(
        context: Context, display: Display, private val saved: Bundle?,
        private val onPage: (String?) -> Unit,
    ) :
        Presentation(context, display) {
        lateinit var webView: WebView

        fun saveWebState(): Bundle? = if (::webView.isInitialized) {
            Bundle().also { webView.saveState(it); it.putString(KEY_URL, webView.url) }
        } else null

        override fun onCreate(savedInstanceState: Bundle?) {
            super.onCreate(savedInstanceState)
            window?.apply {
                setBackgroundDrawableResource(android.R.color.black)
                addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                // Draw edge to edge across the whole car surface, no insets.
                decorView.setPadding(0, 0, 0, 0)
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) setDecorFitsSystemWindows(false)
            }
            webView = WebView(getContext())
            webView.setBackgroundColor(Color.BLACK)
            WebSetup.configure(webView, onPage)
            setContentView(webView, ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            val restored = saved?.let { webView.restoreState(it) } != null
            if (!restored) webView.loadUrl(saved?.getString(KEY_URL) ?: WebSetup.START_URL)
        }

        override fun onStop() {
            webView.destroy()
            super.onStop()
        }
    }

    companion object {
        private const val TAG = "CarWebRenderer"
        private const val KEY_URL = "aawebview.url"
        private const val STICK_RADIUS_DP = 52f   // City Pulse knob travel (kk = 52 CSS px)
        private const val WALK_IDLE_MS = 900L
        private const val LOOK_IDLE_MS = 180L
    }
}
