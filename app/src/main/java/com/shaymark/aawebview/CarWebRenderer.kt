package com.shaymark.aawebview

import android.app.Presentation
import android.content.Context
import android.graphics.Color
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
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
class CarWebRenderer(private val carContext: CarContext) : SurfaceCallback {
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
            val p = WebPresentation(carContext, display, saved)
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

    override fun onClick(x: Float, y: Float) = runOnMain {
        finishDrag()
        val t = SystemClock.uptimeMillis()
        dispatch(MotionEvent.ACTION_DOWN, t, t, x, y)
        dispatch(MotionEvent.ACTION_UP, t, t + 60, x, y)
    }

    override fun onScroll(distanceX: Float, distanceY: Float) = runOnMain {
        val now = SystemClock.uptimeMillis()
        if (!dragging) {
            val area = visibleArea ?: Rect(0, 0, width, height)
            dragX = area.exactCenterX(); dragY = area.exactCenterY()
            dragDownTime = now
            dragging = true
            dispatch(MotionEvent.ACTION_DOWN, dragDownTime, now, dragX, dragY)
        }
        // GestureDetector convention: distance = previous - current
        dragX -= distanceX
        dragY -= distanceY
        val hitEdge = dragX < 1 || dragY < 1 || dragX > width - 2 || dragY > height - 2
        dragX = dragX.coerceIn(1f, (width - 2).toFloat())
        dragY = dragY.coerceIn(1f, (height - 2).toFloat())
        dispatch(MotionEvent.ACTION_MOVE, dragDownTime, now, dragX, dragY)
        main.removeCallbacks(endDrag)
        if (hitEdge) finishDrag() else main.postDelayed(endDrag, 180)
    }

    override fun onFling(velocityX: Float, velocityY: Float) = runOnMain {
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

    private fun dispatch(action: Int, downTime: Long, eventTime: Long, x: Float, y: Float) {
        val wv = webView ?: return
        val ev = MotionEvent.obtain(downTime, eventTime, action, x, y, 0)
        ev.source = InputDevice.SOURCE_TOUCHSCREEN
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

    private class WebPresentation(context: Context, display: Display, private val saved: Bundle?) :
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
            WebSetup.configure(webView)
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
    }
}
