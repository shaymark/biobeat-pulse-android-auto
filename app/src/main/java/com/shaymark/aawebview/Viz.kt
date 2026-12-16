package com.shaymark.aawebview

import android.Manifest
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.Visualizer
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 2.35 «🌈 ויזואלייזר» (/viz/): live audio frames for the page's music visualizer.
 *
 * A WebView cannot hear other apps' audio (Web Audio only sees the page's own media / getUserMedia), so both sources are native:
 *  - "media": android.media.audiofx.Visualizer on audio session 0 (the phone's output mix: Spotify, YouTube Music, radio apps...).
 *             Needs RECORD_AUDIO (+ MODIFY_AUDIO_SETTINGS, already declared). ~20 frames/s (Visualizer.getMaxCaptureRate).
 *  - "mic":   AudioRecord from the phone microphone (22.05 kHz mono), 1024-point FFT here (VizCore), ~30 frames/s.
 *             Native on purpose: the page's getUserMedia would switch the phone into call mode and route to the car's
 *             hands-free link (MediaSupport.Route), which pauses / degrades the music we want to see.
 * While the app is only on the car screen the microphone foreground service (MediaSupport.CaptureService) is started first,
 * otherwise Android hands background apps silent audio.
 *
 * Bridge (AACar): vizStart('media'|'mic') -> {ok, src} | {ok:false, error:'permission'|'bad-src'}; vizStop(); vizPing() (page heartbeat,
 * capture stops ~6 s after the last one); vizState(); vizAskMic().
 * Pushes (only to WebViews showing /viz/): window.__aaViz(freqB64, waveB64, sampleRate, src) and
 * window.__aaVizSt({st:'on'|'off'|'err', src, error?}) (error: 'unavailable' | 'mic-busy' | 'fail').
 */
object Viz {
    private const val TAG = "Viz"
    private const val MIC_RATE = 22050
    private const val N = 1024
    private val main = Handler(Looper.getMainLooper())
    private val sinks = CopyOnWriteArraySet<(String) -> Unit>()

    @Volatile var src: String? = null; private set
    @Volatile private var lastPing = 0L
    @Volatile private var gen = 0
    private var worker: HandlerThread? = null
    private var vis: Visualizer? = null
    private var micThread: Thread? = null
    @Volatile private var startedService = false
    @Volatile var frames = 0L; private set

    fun addSink(s: (String) -> Unit) { sinks.add(s) }
    fun removeSink(s: (String) -> Unit) { sinks.remove(s) }
    private fun push(js: String) { main.post { for (s in sinks) runCatching { s(js) } } }

    private fun status(st: String, which: String?, error: String? = null) {
        val j = JSONObject().put("st", st).put("src", which ?: JSONObject.NULL)
        if (error != null) j.put("error", error)
        push("window.__aaVizSt&&__aaVizSt($j)")
    }

    private fun frame(freq: ByteArray, wave: ByteArray, rate: Int, which: String) {
        frames++
        val f = Base64.encodeToString(freq, Base64.NO_WRAP)
        val w = Base64.encodeToString(wave, Base64.NO_WRAP)
        push("window.__aaViz&&__aaViz('$f','$w',$rate,'$which')")
    }

    fun ping() { lastPing = SystemClock.elapsedRealtime() }

    fun stateJson(ctx: Context): String = JSONObject()
        .put("src", src ?: JSONObject.NULL).put("frames", frames)
        .put("mic", MediaSupport.has(ctx, Manifest.permission.RECORD_AUDIO))
        .put("ver", BuildConfig.VERSION_NAME).toString()

    @Synchronized fun start(ctx: Context, which: String): String {
        val app = ctx.applicationContext
        if (which != "media" && which != "mic") return JSONObject().put("ok", false).put("error", "bad-src").toString()
        if (!MediaSupport.has(app, Manifest.permission.RECORD_AUDIO)) return JSONObject().put("ok", false).put("error", "permission").toString()
        ping()
        if (src == which) return JSONObject().put("ok", true).put("src", which).put("already", true).toString()
        stopInternal(app, keepService = true)
        src = which
        val my = ++gen
        val ht = worker ?: HandlerThread("viz").also { it.start(); worker = it }
        val h = Handler(ht.looper)
        h.post {
            if (my != gen) return@post
            ensureService(app)
            if (my != gen) return@post
            if (which == "media") openVisualizer(my) else openMic(my)
        }
        watchdog()
        return JSONObject().put("ok", true).put("src", which).toString()
    }

    @Synchronized fun stop(ctx: Context) {
        if (src == null) return
        stopInternal(ctx.applicationContext, keepService = false)
        status("off", null)
    }

    private fun stopInternal(app: Context, keepService: Boolean) {
        gen++
        src = null
        val v = vis; vis = null
        worker?.let { w -> Handler(w.looper).post { runCatching { v?.enabled = false }; runCatching { v?.release() } } }
        micThread = null   // the loop sees the new gen and exits
        if (!keepService && startedService) { startedService = false; MediaSupport.CaptureService.stop(app) }
    }

    private fun ensureService(app: Context) {
        if (PhoneActivity.visible || MediaSupport.CaptureService.running) return
        val latch = CountDownLatch(1)
        MediaSupport.CaptureService.onStarted = { latch.countDown() }
        if (MediaSupport.CaptureService.start(app)) { startedService = true; latch.await(1800, TimeUnit.MILLISECONDS) }
    }

    private val tick = object : Runnable {
        override fun run() {
            if (src == null) return
            if (SystemClock.elapsedRealtime() - lastPing > 6000) {
                Log.i(TAG, "page heartbeat lost: stop")
                val c = appCtx; if (c != null) stop(c) else { gen++; src = null }
                return
            }
            main.postDelayed(this, 2000)
        }
    }
    @Volatile private var appCtx: Context? = null
    fun init(ctx: Context) { appCtx = ctx.applicationContext }
    private fun watchdog() { main.removeCallbacks(tick); main.postDelayed(tick, 2000) }

    // ---- media: Visualizer on the output mix (session 0) ----
    private fun openVisualizer(my: Int) {
        try {
            val v = Visualizer(0)
            val range = Visualizer.getCaptureSizeRange()
            v.enabled = false
            v.captureSize = minOf(N, range[1]).coerceAtLeast(range[0])
            runCatching { v.scalingMode = Visualizer.SCALING_MODE_NORMALIZED }
            val wave = ByteArray(VizCore.WAVE) { 128.toByte() }
            val freq = ByteArray(VizCore.BINS)
            val rate = (v.samplingRate / 1000).takeIf { it > 0 } ?: 44100
            v.setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
                override fun onWaveFormDataCapture(viz: Visualizer?, w: ByteArray?, samplingRate: Int) {
                    if (w != null) VizCore.waveU8(w, wave)
                }
                override fun onFftDataCapture(viz: Visualizer?, f: ByteArray?, samplingRate: Int) {
                    if (f == null || my != gen) return
                    VizCore.visualizerFft(f, freq)
                    frame(freq, wave, rate, "media")
                }
            }, Visualizer.getMaxCaptureRate(), true, true)
            if (my != gen) { v.release(); return }
            val rc = v.setEnabled(true)
            if (rc != Visualizer.SUCCESS) { v.release(); fail(my, "media", "unavailable"); return }
            vis = v
            status("on", "media")
        } catch (e: Throwable) {
            Log.w(TAG, "Visualizer(0) failed", e)
            fail(my, "media", "unavailable")
        }
    }

    private fun fail(my: Int, which: String, error: String) {
        synchronized(this) { if (my != gen) return; src = null; gen++ }
        status("err", which, error)
    }

    // ---- mic: AudioRecord + FFT ----
    private fun openMic(my: Int) {
        val t = Thread({ micLoop(my) }, "viz-mic")
        micThread = t
        t.start()
    }

    @Suppress("MissingPermission")
    private fun micLoop(my: Int) {
        var rec: AudioRecord? = null
        try {
            val min = AudioRecord.getMinBufferSize(MIC_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) { fail(my, "mic", "fail"); return }
            rec = AudioRecord(MediaRecorder.AudioSource.MIC, MIC_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, N * 4))
            if (rec.state != AudioRecord.STATE_INITIALIZED) { fail(my, "mic", "fail"); return }
            rec.startRecording()
            if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) { fail(my, "mic", "mic-busy"); return }
            status("on", "mic")
            val ring = ShortArray(N)
            val hop = ShortArray(N / 4)
            val frameBuf = ShortArray(N)
            val freq = ByteArray(VizCore.BINS); val wave = ByteArray(VizCore.WAVE)
            var pos = 0; var filled = 0; var last = 0L
            while (my == gen) {
                val r = rec.read(hop, 0, hop.size)
                if (r < 0) { fail(my, "mic", "fail"); return }
                for (i in 0 until r) { ring[pos] = hop[i]; pos = (pos + 1) % N }
                filled = minOf(N, filled + r)
                val now = SystemClock.elapsedRealtime()
                if (filled < N || now - last < 33) continue
                last = now
                for (i in 0 until N) frameBuf[i] = ring[(pos + i) % N]
                VizCore.pcmFrame(frameBuf, freq, wave)
                if (my == gen) frame(freq, wave, MIC_RATE, "mic")
            }
        } catch (e: Throwable) {
            Log.w(TAG, "mic loop failed", e); fail(my, "mic", "fail")
        } finally {
            runCatching { rec?.stop() }; runCatching { rec?.release() }
        }
    }
}
