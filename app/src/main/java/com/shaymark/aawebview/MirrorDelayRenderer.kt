package com.shaymark.aawebview

import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/**
 * 2.27: «סנכרון קול». The mirror is GPU-only (MediaProjection → VirtualDisplay → the TextureView's SurfaceTexture),
 * so the delay lives in a small GL stage on its own thread:
 *
 *   VirtualDisplay → [input SurfaceTexture] → copy into a ring of textures (timestamped)
 *                  → draw the frame captured ≈ delay ago → [output = the TextureView's Surface]
 *
 * Only used while delay > 0; at 0 ScreenMirror points the VirtualDisplay straight at the TextureView, as before.
 * Ring: MirrorDelayPlan.capacity(delay) textures of the capture size (RGBA8) → bounded (≤ 32 × capture).
 * If the source produces faster than 60 fps, only the newest frame of each 1/60 s slot is kept.
 * On any GL failure [onBroken] is called (main thread) and ScreenMirror falls back to the direct route.
 */
internal class MirrorDelayRenderer(
    private val onInputReady: (Surface) -> Unit,
    private val onBroken: () -> Unit,
) {
    private val thread = HandlerThread("mirror-delay").apply { start() }
    private val gl = Handler(thread.looper)
    private val main = Handler(Looper.getMainLooper())

    // ---- GL thread state ----
    private var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
    private var eglConfig: EGLConfig? = null
    private var pbuffer: EGLSurface = EGL14.EGL_NO_SURFACE
    private var window: EGLSurface = EGL14.EGL_NO_SURFACE
    private var outSurface: Surface? = null
    private var outW = 0; private var outH = 0
    private var inTex = 0
    private var inSt: SurfaceTexture? = null
    private var inSurface: Surface? = null
    private var capW = 2; private var capH = 2
    private val stMatrix = FloatArray(16)
    private var progOes = 0; private var prog2d = 0
    private class Slot(val tex: Int, val fbo: Int, var ts: Long)
    /** Oldest first. */
    private val ring = ArrayDeque<Slot>()
    private val freeSlots = ArrayList<Slot>()
    private var capacity = 0
    private var delayNs = 0L
    private var shownSlot: Slot? = null
    private var broken = false

    private val quad: FloatBuffer = ByteBuffer.allocateDirect(16 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply {
        // x, y, u, v
        put(floatArrayOf(-1f, -1f, 0f, 0f, 1f, -1f, 1f, 0f, -1f, 1f, 0f, 1f, 1f, 1f, 1f, 1f)); position(0)
    }

    // ---------------- API (any thread) ----------------

    /** Creates the GL context and the input surface (→ [onInputReady] on main). */
    fun start() { gl.post { ensureEgl() } }

    fun setDelay(ms: Int) {
        gl.post {
            ensureEgl()
            delayNs = ms * 1_000_000L
            capacity = MirrorDelayPlan.capacity(ms)
            while (ring.size > capacity) dropOldest()
            freeSlots.forEach { deleteSlot(it) }; freeSlots.clear()
            schedulePresent()
        }
    }

    fun setCaptureSize(w: Int, h: Int) {
        val nw = w.coerceAtLeast(2); val nh = h.coerceAtLeast(2)
        // Update buffer size immediately so a synchronous VirtualDisplay.resize() on the main thread sees the new size.
        runCatching { inSt?.setDefaultBufferSize(nw, nh) }
        gl.post {
            if (nw != capW || nh != capH) { capW = nw; capH = nh; inSt?.setDefaultBufferSize(capW, capH); freeAll() }
        }
    }

    fun setOutput(s: Surface?, w: Int, h: Int) {
        gl.post {
            outW = w; outH = h
            if (s !== outSurface) { destroyWindow(); outSurface = s }
            shownSlot = null
            schedulePresent()
        }
    }

    fun release() {
        gl.post {
            presentTick?.let { gl.removeCallbacks(it) }
            destroyWindow(); freeAll()
            inSurface?.release(); inSurface = null
            inSt?.release(); inSt = null
            if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                EGL14.eglMakeCurrent(eglDisplay, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
                if (pbuffer != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay, pbuffer)
                if (eglContext != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(eglDisplay, eglContext)
                EGL14.eglTerminate(eglDisplay)
            }
            eglDisplay = EGL14.EGL_NO_DISPLAY; eglContext = EGL14.EGL_NO_CONTEXT; pbuffer = EGL14.EGL_NO_SURFACE
            thread.quitSafely()
        }
    }

    // ---------------- GL thread ----------------

    private fun fail(why: String) {
        if (broken) return
        broken = true
        Diag.log("mirror", "av-delay GL failed: $why")
        main.post { onBroken() }
    }

    private fun ensureEgl(): Boolean {
        if (broken) return false
        if (eglContext != EGL14.EGL_NO_CONTEXT) return true
        eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        val ver = IntArray(2)
        if (!EGL14.eglInitialize(eglDisplay, ver, 0, ver, 1)) { fail("eglInitialize"); return false }
        val attribs = intArrayOf(
            EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT,
            EGL14.EGL_NONE)
        val cfgs = arrayOfNulls<EGLConfig>(1); val n = IntArray(1)
        if (!EGL14.eglChooseConfig(eglDisplay, attribs, 0, cfgs, 0, 1, n, 0) || n[0] == 0) { fail("eglChooseConfig"); return false }
        eglConfig = cfgs[0]
        eglContext = EGL14.eglCreateContext(eglDisplay, eglConfig, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
        pbuffer = EGL14.eglCreatePbufferSurface(eglDisplay, eglConfig, intArrayOf(EGL14.EGL_WIDTH, 2, EGL14.EGL_HEIGHT, 2, EGL14.EGL_NONE), 0)
        if (eglContext == EGL14.EGL_NO_CONTEXT || !EGL14.eglMakeCurrent(eglDisplay, pbuffer, pbuffer, eglContext)) { fail("eglMakeCurrent"); return false }
        progOes = program(VS, FS_OES); prog2d = program(VS, FS_2D)
        if (progOes == 0 || prog2d == 0) { fail("shader"); return false }
        val t = IntArray(1); GLES20.glGenTextures(1, t, 0); inTex = t[0]
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, inTex)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
        val st = SurfaceTexture(inTex)
        st.setDefaultBufferSize(capW, capH)
        st.setOnFrameAvailableListener({ onFrame() }, gl)
        inSt = st
        val s = Surface(st); inSurface = s
        main.post { onInputReady(s) }
        return true
    }

    private fun makeCurrentOutput(): Boolean {
        val s = outSurface ?: return false
        if (window == EGL14.EGL_NO_SURFACE) {
            if (!s.isValid) return false
            window = EGL14.eglCreateWindowSurface(eglDisplay, eglConfig, s, intArrayOf(EGL14.EGL_NONE), 0)
            if (window == EGL14.EGL_NO_SURFACE) return false
        }
        return EGL14.eglMakeCurrent(eglDisplay, window, window, eglContext)
    }

    private fun destroyWindow() {
        if (window != EGL14.EGL_NO_SURFACE && eglDisplay != EGL14.EGL_NO_DISPLAY) {
            EGL14.eglMakeCurrent(eglDisplay, pbuffer, pbuffer, eglContext)
            EGL14.eglDestroySurface(eglDisplay, window)
        }
        window = EGL14.EGL_NO_SURFACE
    }

    private fun onFrame() {
        if (broken || !ensureEgl()) return
        val st = inSt ?: return
        try { st.updateTexImage() } catch (e: Exception) { return }
        if (capacity <= 0) return
        val now = System.nanoTime()
        st.getTransformMatrix(stMatrix)
        // same 1/60 s slot as the newest stored frame → replace it (keep the newest picture of the slot)
        val newest = ring.lastOrNull()
        val slot: Slot
        if (newest != null && !MirrorDelayPlan.keep(newest.ts, now, true)) { slot = newest; if (shownSlot === slot) shownSlot = null }
        else {
            while (ring.size >= capacity && ring.isNotEmpty()) dropOldest()
            slot = freeSlots.removeLastOrNull() ?: newSlot()
            ring.addLast(slot)
        }
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, slot.fbo)
        GLES20.glViewport(0, 0, capW, capH)
        draw(progOes, GLES11Ext.GL_TEXTURE_EXTERNAL_OES, inTex, stMatrix)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
        slot.ts = now
        schedulePresent()
    }

    private var presentTick: Runnable? = null
    private fun schedulePresent() {
        presentTick?.let { gl.removeCallbacks(it) }
        val r = Runnable { presentTick = null; present() }
        presentTick = r
        gl.post(r)
    }

    private fun present() {
        if (broken || ring.isEmpty() || outSurface == null) return
        if (!ensureEgl()) return
        val list = ring.toList()
        val n = list.size
        val ts = LongArray(n) { list[it].ts }
        val idx = MirrorDelayPlan.pick(ts, n, System.nanoTime(), delayNs)
        if (idx < 0) return
        val slot = list[idx]
        if (slot !== shownSlot) {
            if (makeCurrentOutput()) {
                val ew = IntArray(1); val eh = IntArray(1)
                EGL14.eglQuerySurface(eglDisplay, window, EGL14.EGL_WIDTH, ew, 0)
                EGL14.eglQuerySurface(eglDisplay, window, EGL14.EGL_HEIGHT, eh, 0)
                val w = when { ew[0] > 0 -> ew[0]; outW > 0 -> outW; else -> capW }
                val h = when { eh[0] > 0 -> eh[0]; outH > 0 -> outH; else -> capH }
                GLES20.glViewport(0, 0, w, h)
                draw(prog2d, GLES20.GL_TEXTURE_2D, slot.tex, IDENT)
                EGLExt.eglPresentationTimeANDROID(eglDisplay, window, SystemClock.elapsedRealtimeNanos())
                if (EGL14.eglSwapBuffers(eglDisplay, window)) shownSlot = slot
            }
        }
        // recycle frames older than the one shown, but keep one older frame
        for (i in 0 until idx - 1) dropOldest()
        // wake up when the next stored frame becomes due
        if (idx + 1 < n) {
            val due = list[idx + 1].ts + delayNs
            val waitMs = ((due - System.nanoTime()) / 1_000_000L).coerceAtLeast(1L)
            val r = Runnable { presentTick = null; present() }
            presentTick = r
            gl.postDelayed(r, waitMs)
        }
    }

    private fun dropOldest() {
        val s = ring.removeFirstOrNull() ?: return
        if (shownSlot === s) shownSlot = null
        freeSlots.add(s)
    }

    private fun freeAll() {
        (ring + freeSlots).forEach { deleteSlot(it) }
        ring.clear(); freeSlots.clear(); shownSlot = null
    }

    private fun newSlot(): Slot {
        val t = IntArray(1); GLES20.glGenTextures(1, t, 0)
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, t[0])
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, capW, capH, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
        val f = IntArray(1); GLES20.glGenFramebuffers(1, f, 0)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, f[0])
        GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, t[0], 0)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
        return Slot(t[0], f[0], 0L)
    }

    private fun deleteSlot(s: Slot) {
        GLES20.glDeleteFramebuffers(1, intArrayOf(s.fbo), 0)
        GLES20.glDeleteTextures(1, intArrayOf(s.tex), 0)
    }

    private fun draw(prog: Int, target: Int, tex: Int, mtx: FloatArray) {
        GLES20.glUseProgram(prog)
        val aPos = GLES20.glGetAttribLocation(prog, "aPos")
        val aUv = GLES20.glGetAttribLocation(prog, "aUv")
        quad.position(0)
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, quad)
        GLES20.glEnableVertexAttribArray(aPos)
        quad.position(2)
        GLES20.glVertexAttribPointer(aUv, 2, GLES20.GL_FLOAT, false, 16, quad)
        GLES20.glEnableVertexAttribArray(aUv)
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uMtx"), 1, false, mtx, 0)
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(target, tex)
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    private fun program(vs: String, fs: String): Int {
        fun sh(type: Int, src: String): Int {
            val s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s)
            val ok = IntArray(1); GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
            return if (ok[0] == 0) 0 else s
        }
        val v = sh(GLES20.GL_VERTEX_SHADER, vs); val f = sh(GLES20.GL_FRAGMENT_SHADER, fs)
        if (v == 0 || f == 0) return 0
        val p = GLES20.glCreateProgram(); GLES20.glAttachShader(p, v); GLES20.glAttachShader(p, f); GLES20.glLinkProgram(p)
        val ok = IntArray(1); GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
        return if (ok[0] == 0) 0 else p
    }

    companion object {
        private val IDENT = floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)
        private const val VS = "attribute vec2 aPos; attribute vec2 aUv; uniform mat4 uMtx; varying vec2 vUv;" +
            "void main(){ vUv = (uMtx * vec4(aUv, 0.0, 1.0)).xy; gl_Position = vec4(aPos, 0.0, 1.0); }"
        private const val FS_OES = "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying vec2 vUv; uniform samplerExternalOES uTex;" +
            "void main(){ gl_FragColor = texture2D(uTex, vUv); }"
        private const val FS_2D = "precision mediump float; varying vec2 vUv; uniform sampler2D uTex;" +
            "void main(){ gl_FragColor = texture2D(uTex, vUv); }"
    }
}
