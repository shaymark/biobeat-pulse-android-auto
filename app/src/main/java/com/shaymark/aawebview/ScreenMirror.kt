package com.shaymark.aawebview

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.DisplayMetrics
import android.util.Log
import android.view.Display
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.webkit.WebView
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * «🪞 שיקוף מסך» tile (hub /mirror/): mirror of the phone screen on the car display.
 * 2.19: optional control from the car (taps / drags / Back-Home-Recents) through [MirrorControl]'s accessibility
 * service; car frame fraction -> fit/fill picture -> phone pixel math lives in [MirrorMath] (unit-tested).
 * 2.23: fill (מילוי) scales the picture to cover the frame and crops the overflow; fit (התאמה) is the old letterbox.
 *
 * Route: MediaProjection -> VirtualDisplay (AUTO_MIRROR) rendering straight into the SurfaceTexture of a TextureView
 * that is laid over the tile's frame inside the car Presentation (same overlay technique as NativeVideo). Zero copies,
 * GPU only: no ImageReader / JPEG / HTTP. The virtual display only produces frames when the phone screen changes.
 *
 * Flow: page smStart() -> ProjectionActivity (phone) shows Android's consent dialog (S24: whole screen or one app)
 *   -> RESULT_OK -> MirrorService.startForeground(type mediaProjection) (required since Android 14, and it must run
 *   before getMediaProjection) -> projection + callback registered -> createVirtualDisplay (once per token; later
 *   changes use resize()/setSurface()).
 * Pause (speed lock / overlay hidden): setSurface(null) -> the display stops rendering (saves battery).
 * Rotation: DisplayListener on the phone display -> resize(); onCapturedContentResize (API 34) -> resize() too.
 *   2.41: the size is always computed from the phone's real display size (MirrorMath.captureFor); the callback only
 *   contributes the aspect ratio of a single-app capture, never an absolute size (which could shrink on every rotation).
 * Stop: page smStop(), notification «עצור שיקוף», the system "stop sharing" control, revocation (onStop), the WebView
 *   going away, or no page heartbeat (smState) for 12 s. Everything is released and the page shows «התחל שיקוף».
 *
 * Threading: main thread; [stateJson] is read from the JavaBridge thread (volatile snapshot).
 */
object ScreenMirror {
    private const val TAG = "mirror"
    const val NOTIF_ID = 31
    private const val CH = "mirror"
    private val main = Handler(Looper.getMainLooper())

    // st: idle | asking | starting | live | paused | stopped | denied | error
    @Volatile private var st = "idle"
    @Volatile private var why = ""
    @Volatile private var snap = """{"st":"idle"}"""
    @Volatile private var lastPing = 0L
    private var askedAt = 0L
    // 2.51 diagnostics
    @Volatile private var consentShown = false
    @Volatile private var consentResult = ""
    @Volatile private var lastError = ""
    @Volatile private var captureMode = ""
    @Volatile private var lowRes = false

    private var app: Context? = null
    private var projection: MediaProjection? = null
    private var vd: VirtualDisplay? = null
    private var service: Service? = null
    private var host: WebView? = null
    private var box: PassThroughFrame? = null
    private var tv: TextureView? = null
    private var surface: Surface? = null
    private var surfaceAttached = false
    private var capW = 0; private var capH = 0; private var capDpi = 160
    private var contentW = 0; private var contentH = 0      // last onCapturedContentResize size (API 34+), 0 = none yet; only its aspect is used
    private var paused = false
    private var shown = false
    private var contentHidden = false
    private var frames = 0L
    private var lastRect: IntArray? = null
    @Volatile private var fillMode = false   // 2.23: true = cover the frame (crop); false = letterbox

    /** Snapshot + live control/sound facts: ctl (accessibility service on), ctlR (last control result), vol/volMax/muted. */
    fun stateJson(): String {
        lastPing = SystemClock.elapsedRealtime()
        val s = snap
        return s.substring(0, s.length - 1) + ",\"ctl\":${MirrorControl.enabled()},\"ctlR\":\"$ctlResult\",\"ctlN\":$ctlSeq" +
            "}"
    }
    @Volatile private var ctlResult = ""
    @Volatile private var ctlSeq = 0
    private fun ctlDone(r: String): String { ctlResult = r; ctlSeq++; if (r != "ok") Diag.log(TAG, "control: $r"); return r }

    private fun publish() {
        snap = JSONObject()
            .put("st", st).put("why", why)
            .put("w", capW).put("h", capH)
            .put("paused", paused).put("shown", shown).put("hidden", contentHidden)
            .put("inCar", host?.let { it.context !is Activity } ?: false)
            .put("frames", frames)
            .put("ver", BuildConfig.VERSION_NAME).put("sdk", Build.VERSION.SDK_INT)
            .put("fill", fillMode)
            .put("av", avDelayMs)
            .toString()
    }
    private fun set(s: String, w: String = "") { st = s; why = w; publish(); Diag.log(TAG, "state=$s ${if (w.isNotEmpty()) "($w)" else ""}") }

    // ---------------- start / consent ----------------

    /** From the tile (main thread). Brings up the phone consent dialog, or re-attaches a running mirror to [web]. */
    fun start(web: WebView) {
        val ctx = web.context.applicationContext
        app = ctx; Diag.init(ctx)
        if (!fillKnown) loadFill(ctx)
        if (!avKnown) loadAv(ctx)
        lastPing = SystemClock.elapsedRealtime()
        if (host !== web) { detachView(); host = web }
        if (projection != null) { attachView(); applySurface(); set(if (paused) "paused" else "live"); return }
        askedAt = SystemClock.elapsedRealtime()
        consentShown = false; consentResult = ""; lastError = ""
        Diag.log(TAG, "start requested: " + deviceSummary(ctx))
        set("asking")
        runCatching {
            ctx.startActivity(Intent(ctx, ProjectionActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
        }.onFailure { Diag.log(TAG, "consent activity start failed: ${it.message}"); lastError = "activity: ${it.javaClass.simpleName}" }
        notifyAsk(ctx)
        main.removeCallbacks(watch); main.postDelayed(watch, 2000)
    }

    /** Consent dialog result (ProjectionActivity, main thread). */
    fun onConsent(act: Activity, resultCode: Int, data: Intent?) {
        val ctx = act.applicationContext
        app = ctx
        cancelAsk(ctx)
        consentResult = if (resultCode == Activity.RESULT_OK && data != null) "ok" else "denied($resultCode)"
        Diag.log(TAG, "consent result: $consentResult")
        if (resultCode != Activity.RESULT_OK || data == null) { set("denied", "user"); return }
        if (st != "asking" && st != "denied" && st != "stopped" && st != "error" && st != "idle") return
        set("starting")
        val i = Intent(ctx, MirrorService::class.java).putExtra("code", resultCode).putExtra("data", data)
        // 2.51: start from the consent Activity while it is still in the foreground. Android 12+ can refuse a
        // foreground-service start from the background (ForegroundServiceStartNotAllowedException).
        val starter: Context = act
        val first = runCatching {
            if (Build.VERSION.SDK_INT >= 26) starter.startForegroundService(i) else starter.startService(i)
        }
        if (first.isFailure) {
            Diag.log(TAG, "service start from activity failed: ${first.exceptionOrNull()?.javaClass?.simpleName}: ${first.exceptionOrNull()?.message}")
            runCatching {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            }.onFailure { Diag.log(TAG, "service start failed: ${it.message}"); lastError = "service: ${it.javaClass.simpleName}"; set("error", "service") }
        }
    }

    /** MirrorService is foreground now; create the projection + virtual display. */
    internal fun onServiceReady(svc: Service, code: Int, data: Intent) {
        service = svc
        val ctx = svc.applicationContext; app = ctx
        try {
            val mpm = ctx.getSystemService(MediaProjectionManager::class.java)
            val p = mpm.getMediaProjection(code, data) ?: run { set("error", "projection"); stopService(); return }
            p.registerCallback(callback, main)        // must precede createVirtualDisplay on Android 14+
            projection = p
            contentW = 0; contentH = 0; contentHidden = false; frames = 0
            computeSize()
            vd = try {
                p.createVirtualDisplay("BioBeatMirror", capW, capH, capDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, null, null, main)
            } catch (e: Throwable) {
                // 2.51: some devices refuse the capture size/format. Retry once at half resolution before giving up.
                Diag.log(TAG, "createVirtualDisplay ${capW}x$capH failed: ${e.javaClass.simpleName}: ${e.message}; retrying smaller")
                lastError = "display: ${e.javaClass.simpleName}"
                lowRes = true
                capW = (capW / 2).coerceAtLeast(2) / 2 * 2; capH = (capH / 2).coerceAtLeast(2) / 2 * 2
                p.createVirtualDisplay("BioBeatMirror", capW, capH, capDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, null, null, main)
            }
            ctx.getSystemService(DisplayManager::class.java)?.registerDisplayListener(displayListener, main)
            Diag.log(TAG, "projection up ${capW}x$capH dpi=$capDpi")
            attachView(); applySurface()
            set(if (paused) "paused" else "live")
            lastPing = SystemClock.elapsedRealtime()
            main.removeCallbacks(watch); main.postDelayed(watch, 2000)
        } catch (e: Throwable) {
            Diag.log(TAG, "projection failed: ${e.javaClass.simpleName}: ${e.message}")
            lastError = "${e.javaClass.simpleName}: ${e.message ?: ""}".take(160)
            releaseCapture(); stopService(); set("error", if (e is SecurityException) "security" else e.javaClass.simpleName)
        }
    }

    private val callback = object : MediaProjection.Callback() {
        override fun onStop() { main.post { if (projection != null) { Diag.log(TAG, "projection stopped by system"); stop("system") } } }
        override fun onCapturedContentResize(width: Int, height: Int) {
            main.post { contentW = width; contentH = height; Diag.log(TAG, "content ${width}x$height"); resize() }
        }
        override fun onCapturedContentVisibilityChanged(isVisible: Boolean) {
            main.post { contentHidden = !isVisible; publish() }
        }
    }

    private val displayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) {}
        override fun onDisplayRemoved(displayId: Int) {}
        // 2.41: always follow the phone display (also after onCapturedContentResize set contentW), so a missed or
        // stale callback can never leave the capture in the old orientation.
        override fun onDisplayChanged(displayId: Int) { if (displayId == Display.DEFAULT_DISPLAY) resize() }
    }

    @Suppress("DEPRECATION")
    private fun phoneMetrics(): DisplayMetrics {
        val m = DisplayMetrics()
        app?.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)?.getRealMetrics(m)
        return m
    }

    private fun computeSize() {
        val m = phoneMetrics()
        // 2.41: stateless – the phone's real display size decides; the callback size only contributes its aspect ratio
        // (single-app capture). Never sized from the previous capture or from the callback's absolute size.
        val c = MirrorMath.captureFor(m.widthPixels, m.heightPixels, contentW, contentH)
        capW = c[0].coerceAtLeast(2); capH = c[1].coerceAtLeast(2)
        capDpi = MirrorMath.dpi(m.densityDpi, maxOf(m.widthPixels, m.heightPixels), maxOf(capW, capH))
    }

    private fun isDirect(): Boolean = avDelayMs == 0 || delayBroken

    /**
     * 2.42: TextureView.onSizeChanged() unconditionally overwrites SurfaceTexture.setDefaultBufferSize(viewW, viewH)
     * whenever the TextureView resizes (initial layout after 2x2, fullscreen toggle, phone rotation). Restoring
     * capW x capH and binding a fresh Surface(st) forces VirtualDisplay/ContentRecorder to re-read the surface's
     * default buffer size so the mirrored screen is never cropped or drawn at the wrong scale.
     */
    private fun rebindDirectSurface(st: SurfaceTexture) {
        val cw = capW.coerceAtLeast(2); val ch = capH.coerceAtLeast(2)
        st.setDefaultBufferSize(cw, ch)
        val old = surface
        surface = Surface(st)
        surfaceAttached = false; vdTarget = null
        applySurface()
        old?.release()
    }

    private fun resize() {
        val d = vd ?: return
        val ow = capW; val oh = capH
        computeSize()
        if (ow == capW && oh == capH) return
        Diag.log(TAG, "resize ${ow}x$oh -> ${capW}x$capH")
        val direct = isDirect()
        val st = tv?.surfaceTexture
        if (direct && st != null) st.setDefaultBufferSize(capW, capH)
        delayRenderer?.setCaptureSize(capW, capH)
        runCatching { d.resize(capW, capH, capDpi) }
        if (direct && st != null && surfaceAttached) rebindDirectSurface(st)
        layoutTexture(); publish()
    }

    // ---------------- page controls ----------------

    fun pause(p: Boolean) {
        if (paused == p) return
        paused = p; applySurface()
        if (projection != null) set(if (p) "paused" else "live") else publish()
    }

    /** Place the picture over the page's frame. CSS px * dpr; clip = visible vertical band (below a fixed top bar). */
    fun rect(web: WebView, x: Float, y: Float, w: Float, h: Float, clipTop: Float, clipBottom: Float, dpr: Float, visible: Boolean) {
        if (host !== web) return
        lastPing = SystemClock.elapsedRealtime()
        val b = box
        val show = visible && w >= 4 && h >= 4 && clipBottom > clipTop
        if (b == null || !show) { if (b != null && b.visibility != View.GONE) b.visibility = View.GONE; lastRect = null; if (shown) { shown = false; applySurface() }; return }
        val L = (web.left + x * dpr).toInt(); val T = (web.top + y * dpr).toInt()
        val W = (w * dpr).toInt(); val H = (h * dpr).toInt()
        val ct = ((clipTop - y) * dpr).toInt().coerceIn(0, H); val cb = ((clipBottom - y) * dpr).toInt().coerceIn(0, H)
        val key = intArrayOf(L, T, W, H, ct, cb)
        if (b.visibility != View.VISIBLE) b.visibility = View.VISIBLE
        if (!shown) { shown = true; applySurface() }
        if (lastRect?.contentEquals(key) == true) return
        lastRect = key
        val lp = (b.layoutParams as? FrameLayout.LayoutParams) ?: FrameLayout.LayoutParams(W, H)
        lp.width = W; lp.height = H; lp.leftMargin = L; lp.topMargin = T; lp.gravity = Gravity.TOP or Gravity.START
        b.layoutParams = lp
        b.clipBounds = Rect(0, ct, W, cb)
        layoutTexture()
    }

    // ---------------- remote control from the car (2.19) ----------------

    /** Why a car gesture cannot run now, or null when it can. */
    private fun ctlBlock(web: WebView): String? = when {
        host !== web -> "nohost"
        projection == null || vd == null -> "notlive"
        paused -> "paused"                           // speed lock / page hidden
        !MirrorControl.enabled() -> "off"
        else -> null
    }

    /** Current phone screen size (rotation-aware) and the frame size in px. Null when unknown. */
    private fun geom(): IntArray? {
        val r = lastRect ?: return null
        val m = phoneMetrics()
        if (m.widthPixels <= 0 || m.heightPixels <= 0 || capW <= 0 || capH <= 0) return null
        return intArrayOf(r[2], r[3], m.widthPixels, m.heightPixels)
    }

    private var lastTapN: DoubleArray? = null

    /** Tap (or long press) at fraction [fx],[fy] of the mirror frame. Main thread. Result also in state ctlR. */
    fun tap(web: WebView, fx: Double, fy: Double, long: Boolean): String {
        ctlBlock(web)?.let { return ctlDone(it) }
        val g = geom() ?: return ctlDone("nogeom")
        val n = MirrorMath.boxToContent(g[0], g[1], capW, capH, fx, fy, fillMode) ?: return ctlDone("outside")
        val p = MirrorMath.toScreen(n[0], n[1], g[2], g[3], capW, capH) ?: return ctlDone("rotating")
        lastTapN = n
        return ctlDone(if (MirrorControl.stroke(p, if (long) 750 else 60)) "ok" else "refused")
    }

    /**
     * Drag by [dfx],[dfy] (fractions of the frame). Android Auto only reports drag deltas, never where the finger went
     * down, so the stroke starts at the picture center (or at [fromFx],[fromFy] when the page knows it, e.g. phone touch).
     */
    fun swipe(web: WebView, dfx: Double, dfy: Double, fromFx: Double, fromFy: Double): String {
        ctlBlock(web)?.let { return ctlDone(it) }
        val g = geom() ?: return ctlDone("nogeom")
        val d = MirrorMath.deltaToContent(g[0], g[1], capW, capH, dfx, dfy, fillMode) ?: return ctlDone("nogeom")
        val start = (if (fromFx >= 0 && fromFy >= 0) MirrorMath.boxToContent(g[0], g[1], capW, capH, fromFx, fromFy, fillMode) else null)
            ?: doubleArrayOf(0.5, 0.5)
        val end = MirrorMath.swipeEnd(start[0], start[1], d[0], d[1])
        val a = MirrorMath.toScreen(start[0], start[1], g[2], g[3], capW, capH) ?: return ctlDone("rotating")
        val b = MirrorMath.toScreen(end[0], end[1], g[2], g[3], capW, capH) ?: return ctlDone("rotating")
        val len = Math.hypot((b[0] - a[0]).toDouble(), (b[1] - a[1]).toDouble())
        if (len < 8) return ctlDone("short")
        return ctlDone(if (MirrorControl.stroke(floatArrayOf(a[0], a[1], b[0], b[1]), MirrorMath.swipeMs(len))) "ok" else "refused")
    }

    /** back | home | recents | notifications */
    fun key(web: WebView, k: String): String {
        ctlBlock(web)?.let { return ctlDone(it) }
        return ctlDone(if (MirrorControl.key(k)) "ok" else "refused")
    }

    /** Render into our surface only while wanted: projection up, not paused (speed lock), frame on screen.
     *  2.27: with «סנכרון קול» > 0 the VirtualDisplay renders into the GL delay stage, which draws delayed frames
     *  onto the TextureView; at 0 it renders straight into the TextureView, exactly as before. */
    private fun applySurface() {
        val d = vd ?: return
        val want = !paused && shown && surface != null
        var target: Surface? = null
        if (want) {
            target = surface
            if (avDelayMs > 0 && !delayBroken) {
                val r = delayRenderer ?: MirrorDelayRenderer(
                    onInputReady = { s -> main.post { delayInput = s; applySurface() } },
                    onBroken = { main.post { delayBroken = true; applySurface() } },
                ).also { delayRenderer = it; it.start(); it.setDelay(avDelayMs); it.setCaptureSize(capW, capH) }
                r.setOutput(surface, tv?.width ?: 0, tv?.height ?: 0)
                target = delayInput ?: surface   // until the GL input is ready, stay direct
            }
        }
        if (target === vdTarget && (target != null) == surfaceAttached) return
        runCatching { d.surface = target }
        vdTarget = target
        surfaceAttached = target != null
        Diag.log(TAG, (if (target != null) "rendering" else "paused rendering") + if (target != null && target === delayInput) " (delayed ${avDelayMs}ms)" else "")
    }

    private var vdTarget: Surface? = null
    private var delayRenderer: MirrorDelayRenderer? = null
    private var delayInput: Surface? = null
    private var delayBroken = false
    @Volatile private var avDelayMs = 0
    private var avKnown = false

    private fun loadAv(ctx: Context) { avDelayMs = MirrorDelayPlan.clamp(prefs(ctx).getInt("avDelay", 0)); avKnown = true }

    /** 2.27: picture delay in ms (0..500, step 20), persisted on the device. */
    fun setAvDelay(web: WebView, ms: Int) {
        val ctx = web.context.applicationContext
        app = ctx
        avDelayMs = MirrorDelayPlan.clamp(ms); avKnown = true
        prefs(ctx).edit().putInt("avDelay", avDelayMs).apply()
        val st = tv?.surfaceTexture
        if (avDelayMs == 0) {
            delayRenderer?.release(); delayRenderer = null; delayInput = null
            if (st != null) rebindDirectSurface(st) else applySurface()
        } else {
            val t = tv
            if (st != null && t != null && t.width > 1 && t.height > 1) st.setDefaultBufferSize(t.width, t.height)
            delayRenderer?.setDelay(avDelayMs)
            applySurface()
        }
        publish()
    }

    // ---------------- overlay view ----------------

    private fun attachView() {
        val web = host ?: return
        if (box != null) return
        val parent = web.parent as? FrameLayout ?: run { Diag.log(TAG, "no FrameLayout host"); return }
        val b = PassThroughFrame(web.context, web).apply { setBackgroundColor(Color.BLACK); visibility = View.GONE; isClickable = false; isFocusable = false; clipChildren = true; clipToPadding = true }
        val t = TextureView(web.context).apply { isClickable = false; isFocusable = false }
        t.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(s: SurfaceTexture, width: Int, height: Int) {
                if (isDirect()) s.setDefaultBufferSize(capW.coerceAtLeast(2), capH.coerceAtLeast(2))
                val old = surface; surface = Surface(s); surfaceAttached = false; vdTarget = null; applySurface(); old?.release()
            }
            override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, width: Int, height: Int) {
                if (isDirect()) {
                    rebindDirectSurface(s)
                } else {
                    delayRenderer?.setOutput(surface, width, height)
                }
            }
            override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean {
                runCatching { vd?.surface = null }; surfaceAttached = false; vdTarget = null
                delayRenderer?.setOutput(null, 0, 0)
                surface?.release(); surface = null
                return true
            }
            override fun onSurfaceTextureUpdated(s: SurfaceTexture) { frames++ ; if (frames % 30L == 0L) publish() }
        }
        b.addView(t, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        parent.addView(b, FrameLayout.LayoutParams(2, 2).apply { gravity = Gravity.TOP or Gravity.START })
        box = b; tv = t; lastRect = null; shown = false
    }

    private fun layoutTexture() {
        val b = box ?: return; val t = tv ?: return
        val f = MirrorMath.picture(b.layoutParams?.width ?: 0, b.layoutParams?.height ?: 0, capW, capH, fillMode)
        if (f[0] <= 1 || f[1] <= 1) return
        val lp = t.layoutParams as FrameLayout.LayoutParams
        if (lp.width != f[0] || lp.height != f[1]) { lp.width = f[0]; lp.height = f[1]; lp.gravity = Gravity.CENTER; t.layoutParams = lp }
        b.clipChildren = true; b.clipToPadding = true
    }

    private var fillKnown = false
    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("mirror", Context.MODE_PRIVATE)
    private fun loadFill(ctx: Context) {
        fillMode = prefs(ctx).getBoolean("fill", false)
        fillKnown = true
    }

    /** 2.23: fill (cover/crop) vs fit (letterbox). Persisted; applied immediately to the running picture. */
    fun setFill(web: WebView, on: Boolean) {
        val ctx = web.context.applicationContext
        app = ctx
        fillMode = on; fillKnown = true
        prefs(ctx).edit().putBoolean("fill", on).apply()
        layoutTexture(); publish()
    }
    fun isFill(): Boolean = fillMode

    private fun detachView() {
        runCatching { vd?.surface = null }; surfaceAttached = false
        box?.let { b -> b.web = null; (b.parent as? FrameLayout)?.removeView(b) }
        box = null; tv = null; surface?.release(); surface = null; lastRect = null; shown = false
        vdTarget = null
        delayRenderer?.release(); delayRenderer = null; delayInput = null
    }

    // ---------------- stop / release ----------------

    /** Release everything. [reason]: page | notification | system | detach | nopage | ... */
    fun stop(reason: String) {
        val had = projection != null || st == "asking" || st == "starting"
        releaseCapture()
        detachView()
        stopService()
        app?.let { cancelAsk(it) }
        main.removeCallbacks(watch)
        paused = false
        if (had || st != "idle") set(if (reason == "page" || reason == "detach" || reason == "nopage") "idle" else "stopped", reason)
    }

    private fun releaseCapture() {
        app?.getSystemService(DisplayManager::class.java)?.unregisterDisplayListener(displayListener)
        runCatching { vd?.release() }; vd = null; surfaceAttached = false
        val p = projection; projection = null
        if (p != null) { runCatching { p.unregisterCallback(callback) }; runCatching { p.stop() } }
        capW = 0; capH = 0; contentW = 0; contentH = 0
    }

    private fun stopService() {
        val s = service; service = null
        if (s != null) runCatching {
            if (Build.VERSION.SDK_INT >= 24) s.stopForeground(Service.STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") s.stopForeground(true)
            s.stopSelf()
        }
    }

    /** The WebView that showed the tile is gone (car screen closed / phone screen destroyed). */
    fun release(web: WebView) { if (host === web) { stop("detach"); host = null } }

    private val watch = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            if (st == "asking" && !consentShown && now - askedAt > 12_000) {
                val c = app
                val notifOff = c != null && Build.VERSION.SDK_INT >= 33 && !MediaSupport.has(c, Manifest.permission.POST_NOTIFICATIONS)
                Diag.log(TAG, "consent screen did not open within 12 s (notifOff=$notifOff)")
                set("error", if (notifOff) "noconfirm_notif" else "noconfirm")
            }
            if (st == "asking" && now - askedAt > 90_000) { set("denied", "timeout"); app?.let { cancelAsk(it) } }
            if ((projection != null || st == "asking") && MirrorMath.stale(now, lastPing)) { Diag.log(TAG, "no page heartbeat"); stop("nopage"); return }
            if (projection != null || st == "asking" || st == "starting") main.postDelayed(this, 2000)
        }
    }

    // ---------------- 2.51 diagnostics ----------------

    private fun deviceSummary(ctx: Context): String =
        "sdk=${Build.VERSION.SDK_INT} ${Build.MANUFACTURER} ${Build.MODEL} notif=${notifOk(ctx)} batteryOptOff=${batteryUnrestricted(ctx)} bgRestricted=${bgRestricted(ctx)}"

    private fun notifOk(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || MediaSupport.has(ctx, Manifest.permission.POST_NOTIFICATIONS)

    private fun batteryUnrestricted(ctx: Context): Boolean = runCatching {
        ctx.getSystemService(android.os.PowerManager::class.java)?.isIgnoringBatteryOptimizations(ctx.packageName) ?: true
    }.getOrDefault(true)

    private fun bgRestricted(ctx: Context): Boolean = runCatching {
        Build.VERSION.SDK_INT >= 28 && (ctx.getSystemService(android.app.ActivityManager::class.java)?.isBackgroundRestricted ?: false)
    }.getOrDefault(false)

    /** Copyable report for a failing device: device facts + mirror state + recent mirror log lines. */
    fun diagJson(ctx: Context): String {
        Diag.init(ctx)
        val lines = runCatching { org.json.JSONArray(Diag.last(200)) }.getOrDefault(org.json.JSONArray())
        val keep = org.json.JSONArray()
        for (i in 0 until lines.length()) { val l = lines.optString(i); if (l.contains(" mirror ") || l.contains("voice")) keep.put(l) }
        return JSONObject()
            .put("app", BuildConfig.VERSION_NAME).put("sdk", Build.VERSION.SDK_INT).put("release", Build.VERSION.RELEASE)
            .put("device", "${Build.MANUFACTURER} ${Build.MODEL}")
            .put("st", st).put("why", why)
            .put("consentShown", consentShown).put("consentResult", consentResult)
            .put("lastError", lastError).put("lowRes", lowRes).put("capture", "${capW}x$capH")
            .put("frames", frames)
            .put("notifications", notifOk(ctx))
            .put("batteryUnrestricted", batteryUnrestricted(ctx))
            .put("backgroundRestricted", bgRestricted(ctx))
            .put("log", keep)
            .toString()
    }

    /** Whole-screen consent on Android 14+ (no "one app" choice, which shows black when that app is left). */
    private fun consentIntent(mpm: MediaProjectionManager): Intent {
        if (Build.VERSION.SDK_INT >= 34) {
            val i = runCatching { mpm.createScreenCaptureIntent(android.media.projection.MediaProjectionConfig.createConfigForDefaultDisplay()) }.getOrNull()
            if (i != null) { captureMode = "whole-screen"; return i }
        }
        captureMode = "default"
        @Suppress("DEPRECATION")
        return mpm.createScreenCaptureIntent()
    }

    // ---------------- notifications ----------------

    private fun channel(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CH) == null)
            nm.createNotificationChannel(android.app.NotificationChannel(CH, "שיקוף מסך", NotificationManager.IMPORTANCE_LOW))
    }
    @Suppress("DEPRECATION")
    private fun builder(ctx: Context): Notification.Builder =
        (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CH) else Notification.Builder(ctx)).setSmallIcon(R.drawable.ic_stat_carhub)

    /** Fallback when Android blocks opening the dialog from the background: a tap on this opens it. */
    private fun notifyAsk(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 33 && !MediaSupport.has(ctx, Manifest.permission.POST_NOTIFICATIONS)) return
        channel(ctx)
        val pi = PendingIntent.getActivity(ctx, 31, Intent(ctx, ProjectionActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val text = "לחצו כאן ואשרו «שיתוף מסך» כדי להציג את הטלפון במסך הרכב"
        val n = builder(ctx).setContentTitle("שיקוף מסך לרכב").setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(pi).setAutoCancel(true).build()
        runCatching { ctx.getSystemService(NotificationManager::class.java)?.notify(NOTIF_ID + 1, n) }
    }
    private fun cancelAsk(ctx: Context) { runCatching { ctx.getSystemService(NotificationManager::class.java)?.cancel(NOTIF_ID + 1) } }

    internal fun foregroundNotification(svc: Service): Notification {
        channel(svc)
        val stop = PendingIntent.getService(svc, 32, Intent(svc, MirrorService::class.java).setAction(MirrorService.ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = builder(svc).setContentTitle("משקף את המסך לרכב").setContentText(if (MirrorControl.enabled()) "התמונה מוצגת במסך הרכב, ואפשר לשלוט בטלפון מהרכב" else "התמונה מוצגת במסך הרכב")
            .setOngoing(true)
        b.addAction(Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(svc, R.drawable.ic_stat_carhub), "עצור שיקוף", stop).build())
        return b.build()
    }

    // ---------------- Android components ----------------

    /** Invisible phone screen that only shows Android's screen-share consent dialog. */
    class ProjectionActivity : Activity() {
        override fun onResume() { super.onResume(); consentShown = true }
        override fun onCreate(savedInstanceState: Bundle?) {
            super.onCreate(savedInstanceState)
            // 2.51: after a recreation (rotation / theme change) the consent dialog is still on top and its result
            // still arrives in onActivityResult; just don't launch a second dialog.
            if (savedInstanceState != null) { Diag.log(TAG, "consent activity recreated"); return }
            if (projection != null) { finish(); return }
            runCatching {
                val mpm = getSystemService(MediaProjectionManager::class.java)
                @Suppress("DEPRECATION")
                startActivityForResult(consentIntent(mpm), 77)
            }.onFailure { Log.w(TAG, "consent intent failed", it); onConsent(this, RESULT_CANCELED, null); finish() }
        }
        @Deprecated("Deprecated in Java")
        override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
            @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
            if (requestCode == 77) onConsent(this, resultCode, data)
            finish()
        }
    }

    /** Foreground service of type mediaProjection (required on Android 14+ while capturing). */
    class MirrorService : Service() {
        companion object { const val ACTION_STOP = "com.shaymark.aawebview.MIRROR_STOP" }
        override fun onBind(intent: Intent?): IBinder? = null
        override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
            if (intent?.action == ACTION_STOP) {
                if (service === this) main.post { stop("notification") } else stopSelf()
                return START_NOT_STICKY
            }
            val code = intent?.getIntExtra("code", 0) ?: 0
            @Suppress("DEPRECATION")
            val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent?.getParcelableExtra("data", Intent::class.java) else intent?.getParcelableExtra("data")
            try {
                val n = foregroundNotification(this)
                if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
                else startForeground(NOTIF_ID, n)
            } catch (e: Throwable) {
                Diag.log(TAG, "startForeground failed: ${e.javaClass.simpleName}: ${e.message}"); lastError = "fgs: ${e.javaClass.simpleName}"; set("error", "fgs"); stopSelf(); return START_NOT_STICKY
            }
            // 2.51: the system re-created the service without the consent data (process restart). Nothing to resume.
            if (data == null) { Diag.log(TAG, "service started without consent data"); if (projection == null && st == "starting") set("error", "nodata"); stopSelf(); return START_NOT_STICKY }
            onServiceReady(this, code, data)
            return START_NOT_STICKY
        }
        override fun onDestroy() { if (service === this) main.post { stop("service") }; super.onDestroy() }
    }
}
