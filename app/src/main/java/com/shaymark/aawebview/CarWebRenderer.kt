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
    private var stableArea: Rect? = null
    /** Where the WebView is laid out on the surface (surface px). Follows the host's visible area. */
    private val content = Rect()
    private val cw get() = content.width().coerceAtLeast(1)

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
            pushSafeInsets(force = true)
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
        // Areas the host reported for the old size are stale; keep them only if they still fit the new surface (the host
        // may report them before this call), and let relayout() clamp. A fresh report follows any real change.
        if (visibleArea?.let { it.right > w || it.bottom > h } == true) visibleArea = null
        if (stableArea?.let { it.right > w || it.bottom > h } == true) stableArea = null
        content.set(0, 0, w, h)
        val dm = carContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val created = dm.createVirtualDisplay(
            "AAWebView", w, h, d, surface,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY
        )
        virtualDisplay = created
        showPresentation(created.display, saved)
        relayout(force = true)   // apply the reported visible/stable area (split view) to the new display
        pushSafeInsets(force = true)
    }

    private fun showPresentation(display: Display, saved: Bundle?) {
        try {
            val p = WebPresentation(carContext, display, saved, { onPageChanged(it) }, chromeClient) { onCapture(it) }
            p.setOnDismissListener { if (presentation === p) presentation = null }
            p.show()
            presentation = p
            p.setContentRect(content)
        } catch (e: Exception) {
            Log.e(TAG, "Could not show presentation on car surface", e)
        }
    }

    override fun onVisibleAreaChanged(visibleArea: Rect) = runOnMain {
        Log.i(TAG, "visibleArea $visibleArea (surface ${width}x$height)")
        this.visibleArea = Rect(visibleArea)
        relayout()
        pushSafeInsets()   // 2.40: HUD safe-area CSS vars
    }

    override fun onStableAreaChanged(stableArea: Rect) = runOnMain {
        Log.i(TAG, "stableArea $stableArea")
        this.stableArea = Rect(stableArea)
        relayout()
        pushSafeInsets()
    }

    /**
     * Coolwalk split view keeps the same full-size surface and only reports a smaller visible area
     * (the media/call cards are drawn over the rest). Lay the WebView out inside that area so the page
     * really resizes (window resize event, no reload). Small changes, such as the action strip
     * fading in and out, are ignored so the page does not jump every few seconds.
     */
    private fun relayout(force: Boolean = false) {
        if (width <= 0 || height <= 0) return
        fun arr(r: Rect?) = r?.let { intArrayOf(it.left, it.top, it.right, it.bottom) }
        val tg = LayoutMath.target(width, height, arr(visibleArea), arr(stableArea), fullscreen)
        val cur = intArrayOf(content.left, content.top, content.right, content.bottom)
        val allowExpand = fullscreen && LayoutMath.expands(cur, tg)
        if (!LayoutMath.shouldRelayout(cur, tg, width, height, force || allowExpand, if (fullscreen) FS_RELAYOUT_MIN_FRACTION else RELAYOUT_MIN_FRACTION)) return
        val target = Rect(tg[0], tg[1], tg[2], tg[3])
        Log.i(TAG, "relayout content $content -> $target (fullscreen=$fullscreen)")
        finishDrag()
        content.set(target)
        presentation?.setContentRect(content)
    }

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
        if (url != lastUrl) { lastUrl = url; if (pageInput) finishDrag(); pageInput = false; if (fullscreen && !sticky) applyFullscreen(false) }
        val host = hostOf(url)
        if (host != lastHost) {
            lastHost = host
            manualMode = null
            finishDrag()
            bridgeReady = false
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

    // ---- page input bridge (hub games such as Endless Road) ----
    // A page that defines window.AAInput.steer(dx) gets raw horizontal drag deltas (CSS px) instead of a
    // synthetic touch drag, and AAInput.end() when the drag goes quiet. Taps stay native taps.
    // v2.5: steer gets (dx, dy) and pinch calls AAInput.zoom(factor, focusX, focusY) when defined (food map).
    private var lastUrl: String? = null
    private var pageInput = false
    private var inputDrag = false

    // ---- City Pulse JS bridge ----
    private var bridgeReady = false
    private var jsStick = false
    private var lastJump = 0L
    private val poll = object : Runnable {
        override fun run() {
            val wv = webView
            if (wv != null && MediaSupport.isTrusted(wv.url)) wv.evaluateJavascript(MediaSupport.JS, null)
            if (wv != null && isCityPulse()) {
                wv.evaluateJavascript(CityPulseBridge.JS + ";window.__aa&&__aa.active()") { r ->
                    bridgeReady = r == "true"
                }
            } else {
                bridgeReady = false
                wv?.evaluateJavascript("!!(window.AAInput&&window.AAInput.steer)") { r -> pageInput = r == "true" }
            }
            main.postDelayed(this, 700)
        }
    }
    init { main.post(poll); MediaSupport.carActive = true; CarJsBridge.carNav = carContext; current = this; startLocation() }

    // ---- GPS for the points-of-interest page ----
    private fun startLocation() {
        if (!Geo.granted(carContext)) {
            main.postDelayed({
                runCatching { androidx.car.app.CarToast.makeText(carContext, "פתח את Car Hub בטלפון כדי לאשר מיקום", androidx.car.app.CarToast.LENGTH_LONG).show() }
                MediaSupport.notifyOpenPhone(carContext, "אשר גישה למיקום עבור נקודות עניין ברכב. הקש כאן.")
            }, 4000)
            return
        }
        Geo.LocationService.start(carContext)   // keeps updates at full rate while only the car screen is used
        Geo.start(carContext)
        Geo.startCar(carContext)
    }

    // ---- in-game voice/video chat ----
    private val chromeClient = MediaSupport.ChromeClient(carContext, inCar = true) { what -> mediaMissing(what) }
    private var lastHint = 0L

    private fun mediaMissing(what: String) {
        val now = SystemClock.uptimeMillis()
        if (now - lastHint < 15000) return
        lastHint = now
        val msg = if (what == "background") "Open Car Hub on your phone once to enable the chat microphone"
                  else "Open Car Hub on your phone to allow the microphone and camera"
        runCatching { androidx.car.app.CarToast.makeText(carContext, msg, androidx.car.app.CarToast.LENGTH_LONG).show() }
        MediaSupport.notifyOpenPhone(carContext, "$msg (for in-game voice/video chat). Tap here.")
    }

    private fun onCapture(active: Boolean) {
        Log.i(TAG, "page capture $active")
        if (active) {
            MediaSupport.Route.active = true
            MediaSupport.Route.startWithRetry(carContext) { car ->
                Log.i(TAG, if (car) "chat audio on car hands-free" else "chat audio on phone (no car hands-free link)")
            }
        } else if (MediaSupport.Route.active) MediaSupport.Route.stop(carContext)  // only undo our own routing
    }

    private fun isCityPulse(): Boolean {
        val host = lastHost ?: hostOf(webView?.url)
        return host != null && host.startsWith(CityPulseBridge.HOST_PREFIX)
    }

    private fun js(code: String, cb: ((String?) -> Unit)? = null) {
        val wv = webView ?: return
        wv.evaluateJavascript(code) { cb?.invoke(it) }
    }

    override fun onClick(x: Float, y: Float) = runOnMain {
        if (!content.contains(x.toInt(), y.toInt())) return@runOnMain
        if (bridgeReady && isCityPulse()) {
            // Let the game's own buttons handle it (toggle GAS/BRAKE/DRIFT, short press others).
            if (dragging) { main.removeCallbacks(endDrag); main.postDelayed(endDrag, WALK_IDLE_MS) }
            js("window.__aa?__aa.tap(${x - content.left},${y - content.top},$cw):'native'") { r ->
                if (r == null || r == "\"native\"" || r == "null") nativeTap(x, y)
            }
            return@runOnMain
        }
        nativeTap(x, y)
    }

    private fun nativeTap(x: Float, y: Float) {
        val t = SystemClock.uptimeMillis()
        if (dragging && dragMode == DragMode.WALK && !jsStick) {
            val stick = P(0, dragX, dragY)
            val tap = P(1, x, y)
            val idx1 = 1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT
            dispatchPointers(MotionEvent.ACTION_POINTER_DOWN or idx1, dragDownTime, t, listOf(stick, tap))
            dispatchPointers(MotionEvent.ACTION_POINTER_UP or idx1, dragDownTime, t + 60, listOf(stick, tap))
            return
        }
        if (!jsStick) finishDrag()
        dispatch(MotionEvent.ACTION_DOWN, t, t, x, y)
        dispatch(MotionEvent.ACTION_UP, t, t + 60, x, y)
    }

    override fun onScroll(distanceX: Float, distanceY: Float) = runOnMain {
        val now = SystemClock.uptimeMillis()
        if (pageInput && !isCityPulse() && (!dragging || inputDrag)) {
            // GestureDetector convention: finger delta = -distance. Surface px -> CSS px.
            dragging = true; inputDrag = true
            js("window.AAInput&&AAInput.steer(${-distanceX / density},${-distanceY / density})")
            main.removeCallbacks(endDrag)
            main.postDelayed(endDrag, INPUT_IDLE_MS)
            return@runOnMain
        }
        if (!dragging) {
            dragMode = currentMode()
            dragging = true
            dragDownTime = now
            jsStick = dragMode == DragMode.WALK && bridgeReady && isCityPulse()
            if (jsStick) {
                js("window.__aa&&__aa.stickStart()")
            } else {
                val area = content
                if (dragMode == DragMode.WALK) {
                    // Fallback: City Pulse's stick rests at left 26px / bottom 24px, 116px wide (CSS px).
                    anchorX = content.left + (26f + 58f) * density
                    anchorY = content.bottom - (24f + 58f) * density
                } else {
                    anchorX = area.exactCenterX(); anchorY = area.exactCenterY()
                }
                dragX = anchorX; dragY = anchorY
                dispatch(MotionEvent.ACTION_DOWN, dragDownTime, now, dragX, dragY)
            }
        }
        var hitEdge = false
        if (jsStick) {
            // GestureDetector convention: distance = previous - current, so finger delta = -distance.
            js("window.__aa&&__aa.stickMove(${-distanceX},${-distanceY},$cw)")
        } else {
            dragX -= distanceX
            dragY -= distanceY
            if (dragMode == DragMode.WALK) {
                val r = STICK_RADIUS_DP * density
                val dx = dragX - anchorX; val dy = dragY - anchorY
                val len = Math.hypot(dx.toDouble(), dy.toDouble()).toFloat()
                if (len > r) { dragX = anchorX + dx / len * r; dragY = anchorY + dy / len * r }
            } else {
                hitEdge = dragX < content.left + 1 || dragY < content.top + 1 ||
                    dragX > content.right - 2 || dragY > content.bottom - 2
            }
            dragX = dragX.coerceIn(content.left + 1f, content.right - 2f)
            dragY = dragY.coerceIn(content.top + 1f, content.bottom - 2f)
            dispatch(MotionEvent.ACTION_MOVE, dragDownTime, now, dragX, dragY)
        }
        main.removeCallbacks(endDrag)
        // Android Auto never reports finger-up, so release after a quiet period.
        if (hitEdge) finishDrag()
        else main.postDelayed(endDrag, if (dragMode == DragMode.WALK) WALK_IDLE_MS else LOOK_IDLE_MS)
    }

    override fun onFling(velocityX: Float, velocityY: Float) = runOnMain {
        if (dragging && dragMode == DragMode.WALK) {
            // In a City Pulse car a fling means the finger lifted: release the steering now (pedal keeps cruising).
            if (jsStick) js("window.__aa&&__aa.fling?__aa.fling():'foot'") { r -> if (r == "\"car\"") finishDrag() }
            return@runOnMain // on foot: idle timer releases
        }
        if (inputDrag) { finishDrag(); return@runOnMain }   // finger lifted: let the page ease back
        finishDrag()
        webView?.flingScroll(-velocityX.toInt(), -velocityY.toInt())
    }

    override fun onScale(focusX: Float, focusY: Float, scaleFactor: Float) = runOnMain {
        if (isCityPulse()) {
            // Android Auto reports a second finger only as a pinch. While walking, treat it as JUMP.
            val now = SystemClock.uptimeMillis()
            if (bridgeReady && dragging && dragMode == DragMode.WALK && now - lastJump > 700) {
                lastJump = now
                js("window.__aa&&__aa.jump()")
                main.removeCallbacks(endDrag); main.postDelayed(endDrag, WALK_IDLE_MS)
            }
            return@runOnMain
        }
        if (pageInput) {
            // Map pages (food map) zoom themselves; games just ignore it.
            if (scaleFactor > 0f) js("window.AAInput&&AAInput.zoom&&AAInput.zoom(${scaleFactor.coerceIn(0.5f, 2f)},${focusX / density},${focusY / density})")
            return@runOnMain
        }
        if (scaleFactor > 0f) webView?.zoomBy(scaleFactor.coerceIn(0.5f, 2f))
    }

    private fun finishDrag() {
        main.removeCallbacks(endDrag)
        if (!dragging) return
        dragging = false
        if (inputDrag) { inputDrag = false; js("window.AAInput&&AAInput.end&&AAInput.end()"); return }
        if (jsStick) { jsStick = false; js("window.__aa&&__aa.stickEnd()"); return }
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
            MotionEvent.PointerCoords().apply {
                x = ps[i].x - content.left; y = ps[i].y - content.top; pressure = 1f; size = 1f
            }
        }
        val ev = MotionEvent.obtain(downTime, eventTime, action, ps.size, props, coords,
            0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
        wv.dispatchTouchEvent(ev)
        ev.recycle()
    }

    // ---- true fullscreen (2.20 mirror; 2.21 any page + the ⛶ strip action) ----
    // The page fills the whole surface (no space kept for the action strips) and the screen shows a template whose
    // action strip has a single «יציאה» action (the library requires at least one); the host fades the strips when idle.
    // sticky = entered from the car's ⛶ action: survives page navigation. Page-entered fullscreen ends when the URL changes.
    @Volatile private var fullscreen = false
    @Volatile private var sticky = false
    fun isFullscreen() = fullscreen

    /** True when [web] is this car WebView and fullscreen is on (the page asks after loading, for sticky fullscreen). */
    fun pageFullscreenState(web: WebView): Boolean = fullscreen && presentation?.webView === web

    /** From the page bridge (any thread). True when [web] is this car WebView, i.e. native fullscreen is available. */
    fun setPageFullscreen(web: WebView, on: Boolean): Boolean {
        if (presentation?.webView !== web) return false
        runOnMain {
            if (presentation?.webView !== web) return@runOnMain
            if (!on) sticky = false
            applyFullscreen(on)
        }
        return true
    }

    /** From the car's ⛶ strip action: fullscreen for whatever page is showing; the page is told so it can hide its own chrome. */
    fun enterFullscreen() = runOnMain {
        if (fullscreen) return@runOnMain
        sticky = true
        applyFullscreen(true)
        js("window.__aaFsEnter&&window.__aaFsEnter()")
    }

    /** From the car (strip action / Back): leave fullscreen and tell the page. */
    fun exitFullscreen() = runOnMain {
        if (!fullscreen) return@runOnMain
        sticky = false
        applyFullscreen(false)
        js("window.__aaFsExit&&window.__aaFsExit()")
    }

    private fun applyFullscreen(on: Boolean) {
        if (fullscreen == on) return
        finishDrag()
        fullscreen = on
        relayout(force = true)
        pushSafeInsets()   // 2.40: insets apply only in fullscreen
        onModeChanged()
    }

    // ---- 2.40: visibleArea safe-area insets for the hub's floating fullscreen HUD (see VisibleAreaInsets) ----
    private fun arr(r: Rect?) = r?.let { intArrayOf(it.left, it.top, it.right, it.bottom) }
    /** Current insets; fullscreen uses the larger per-edge inset of visible/stable area (as LayoutMath does). */
    fun safeInsets(): VisibleAreaInsets.Insets {
        val v = arr(visibleArea); val st = arr(stableArea)
        val merged = when {
            v == null -> st
            st == null -> v
            v[2] <= v[0] || v[3] <= v[1] -> st
            st[2] <= st[0] || st[3] <= st[1] -> v
            else -> intArrayOf(maxOf(v[0], st[0]), maxOf(v[1], st[1]), minOf(v[2], st[2]), minOf(v[3], st[3]))
        }
        return VisibleAreaInsets.compute(width, height, merged, intArrayOf(content.left, content.top, content.right, content.bottom), density, fullscreen)
    }
    fun safeInsetsJson(): String = safeInsets().json(fullscreen)
    /** True when [web] is this car WebView. */
    fun owns(web: WebView) = presentation?.webView === web
    val navigationContext: CarContext get() = carContext
    private var lastInsetsJs: String? = null
    /** Set --aa-* on the hub page (trusted CarHub pages only; external sites are never touched). */
    fun pushSafeInsets(force: Boolean = false) = runOnMain {
        val wv = webView ?: return@runOnMain
        if (!MediaSupport.isTrusted(wv.url)) return@runOnMain
        val code = safeInsets().js()
        if (!force && code == lastInsetsJs) return@runOnMain
        lastInsetsJs = code
        wv.evaluateJavascript(code, null)
    }
    /** Page (re)loaded: the new document has no inline vars yet. */
    fun onPageLoaded(web: WebView) = runOnMain { if (presentation?.webView === web) { lastInsetsJs = null; pushSafeInsets(force = true) } }

    fun reload() = runOnMain { webView?.reload() }

    fun goHome() = runOnMain { webView?.loadUrl(WebSetup.START_URL) }

    /** Ask the car screen to rebuild its template (e.g. the fullscreen Back setting changed). */
    fun refreshTemplate() = runOnMain { onModeChanged() }

    /**
     * 2.37 «חזרה»: one step back (see BackNav).
     * 2.39: when the Back button is shown in fullscreen (Settings, default off), it navigates back and stays in fullscreen.
     */
    fun goBack() = runOnMain {
        val w = webView ?: return@runOnMain
        val step = BackNav.apply(w, WebSetup.START_URL, carScreen = true)
        Log.i(TAG, "back -> $step (${w.url})")
    }

    fun release() = runOnMain {
        finishDrag()
        main.removeCallbacks(poll)
        MediaSupport.carActive = false
        CarJsBridge.carNav = null
        if (current === this) current = null
        fullscreen = false; sticky = false
        Geo.stopCar(); Geo.LocationService.stop(carContext)
        if (!PhoneActivity.visible) Geo.stop()
        Speech.stop()
        if (MediaSupport.Route.active) MediaSupport.Route.stop(carContext)
        MediaSupport.CaptureService.stop(carContext)
        presentation?.dismiss(); presentation = null
        virtualDisplay?.release(); virtualDisplay = null
    }

    private inline fun runOnMain(crossinline block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post { block() }
    }

    private class WebPresentation(
        context: Context, display: Display, private val saved: Bundle?,
        private val onPage: (String?) -> Unit,
        private val chrome: android.webkit.WebChromeClient,
        private val onCapture: (Boolean) -> Unit,
    ) :
        Presentation(context, display) {
        lateinit var webView: WebView
        private lateinit var container: android.widget.FrameLayout
        private var pendingRect: Rect? = null

        /** Size and place the WebView at [r] (surface px); the rest of the surface stays black. */
        fun setContentRect(r: Rect) {
            pendingRect = Rect(r)
            if (::webView.isInitialized) applyRect(r)
        }

        private fun applyRect(r: Rect) {
            val lp = android.widget.FrameLayout.LayoutParams(r.width(), r.height())
            lp.leftMargin = r.left; lp.topMargin = r.top
            webView.layoutParams = lp
        }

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
            container = android.widget.FrameLayout(getContext()).apply { setBackgroundColor(Color.BLACK) }
            webView = WebView(getContext())
            webView.setBackgroundColor(Color.BLACK)
            WebSetup.configure(webView, onPage, chrome)
            webView.addJavascriptInterface(MediaSupport.JsBridge(webView, onCapture), MediaSupport.JS_NAME)
            detachCar = CarJsBridge.attach(getContext(), webView)
            container.addView(webView, android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            setContentView(container, ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            pendingRect?.let { applyRect(it) }
            val restored = saved?.let { webView.restoreState(it) } != null
            if (!restored) webView.loadUrl(saved?.getString(KEY_URL) ?: WebSetup.START_URL)
        }

        private var detachCar: (() -> Unit)? = null

        override fun onStop() {
            detachCar?.invoke(); detachCar = null
            WebSetup.flushCookies()
            webView.destroy()
            super.onStop()
        }
    }

    companion object {
        /** The live car renderer (for the page bridge); null when Android Auto is not showing us. */
        @Volatile var current: CarWebRenderer? = null
        private const val TAG = "CarWebRenderer"
        private const val KEY_URL = "aawebview.url"
        private const val STICK_RADIUS_DP = 52f   // City Pulse knob travel (kk = 52 CSS px)
        private const val WALK_IDLE_MS = 900L
        private const val FS_RELAYOUT_MIN_FRACTION = 0.10f   // fullscreen target only changes by split cuts (>= 15%)
        private const val RELAYOUT_MIN_FRACTION = 0.20f   // split view removes ~30-50%; action strip ~10-15%
        private const val LOOK_IDLE_MS = 180L
        private const val INPUT_IDLE_MS = 150L
    }
}
