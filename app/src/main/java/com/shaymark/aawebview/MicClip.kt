package com.shaymark.aawebview

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.min
import kotlin.math.sqrt

/**
 * «מה מתנגן?» tile (/recognize/): short microphone clips for song recognition.
 *
 * Bridge (window.AACar): micAccess(), requestMicAccess(), recordClip(seconds), cancelClip().
 * - micAccess() -> {"mic":bool,"asked":bool,"ver":"2.9","sdk":N}
 * - requestMicAccess(): the permission dialog needs an Activity, so the phone screen is brought up (from the car
 *   a notification is also posted in case Android blocks the background start). After a permanent refusal
 *   (Android no longer shows the dialog) the app's settings page is opened instead.
 * - recordClip(sec) records mono 16-bit PCM from the phone microphone (AudioRecord, 16 kHz, UNPROCESSED source when
 *   the phone supports it so music is not "denoised" away) on a worker thread and pushes the result to the page:
 *     window.__aaMicClip(r) + 'micclip' event, r = {ok:true, wav:<base64 WAV>, sampleRate, seconds, peak}
 *                                                 | {ok:false, error:'permission'|'busy'|'silent'|'cancelled'|'fail'}
 *     window.__aaMicLevel(r) + 'miclevel' event every ~100 ms, r = {level: 0..1}
 *   While the app is only on the car screen the microphone foreground service (CaptureService) is started first,
 *   otherwise Android would hand the app a silent microphone.
 */
object MicClip {
    private const val TAG = "MicClip"
    const val REQ = 42
    const val EXTRA_ASK = "askMic"
    private const val RATE = 16000
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var job: Thread? = null
    @Volatile private var cancel = false

    fun granted(ctx: Context) = MediaSupport.has(ctx, Manifest.permission.RECORD_AUDIO)
    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("mic", Context.MODE_PRIVATE)

    fun accessJson(ctx: Context): String = JSONObject()
        .put("mic", granted(ctx)).put("asked", prefs(ctx).getBoolean("asked", false))
        .put("ver", BuildConfig.VERSION_NAME).put("sdk", Build.VERSION.SDK_INT).toString()

    // ---------- permission ----------
    fun requestAccess(ctx: Context, why: String = "כדי לזהות שירים מהרדיו: פתחו את Car Hub בטלפון ואשרו גישה למיקרופון") {
        val app = ctx.applicationContext
        if (granted(app)) return
        val act = PhoneActivity.current
        if (act != null && PhoneActivity.visible) { ask(act); return }
        runCatching {
            app.startActivity(Intent(app, PhoneActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_ASK, true))
        }.onFailure { Log.w(TAG, "open phone screen failed", it) }
        MediaSupport.notifyOpenPhone(app, why)
    }

    fun ask(act: Activity) {
        if (granted(act)) return
        val p = prefs(act)
        val asked = p.getBoolean("asked", false)
        val blocked = asked && !act.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) && p.getInt("denied", 0) >= 1
        if (blocked) { openAppSettings(act); return }
        p.edit().putBoolean("asked", true).apply()
        act.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ)
    }

    /** Any permission result: remember whether the microphone was refused (so the next ask opens settings). */
    fun onResult(act: Activity) {
        val p = prefs(act)
        if (!granted(act)) p.edit().putInt("denied", p.getInt("denied", 0) + 1).apply()
        else p.edit().putInt("denied", 0).apply()
    }

    private fun openAppSettings(ctx: Context) = runCatching {
        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }.onFailure { Log.w(TAG, "open app settings failed", it) }

    // ---------- recording ----------
    fun cancel() { cancel = true }

    fun record(ctx: Context, seconds: Int, emit: (String) -> Unit, level: (String) -> Unit) {
        val app = ctx.applicationContext
        if (!granted(app)) { emit(err("permission")); return }
        if (job?.isAlive == true) { emit(err("busy")); return }
        cancel = false
        val secs = seconds.coerceIn(3, 20)
        val t = Thread({ run(app, secs, emit, level) }, "mic-clip")
        job = t
        t.start()
    }

    private fun err(code: String) = JSONObject().put("ok", false).put("error", code).toString()

    private fun source(ctx: Context): Int {
        if (Build.VERSION.SDK_INT >= 24) {
            val am = ctx.getSystemService(AudioManager::class.java)
            if (am?.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true")
                return MediaRecorder.AudioSource.UNPROCESSED
        }
        return MediaRecorder.AudioSource.MIC
    }

    private fun run(ctx: Context, secs: Int, emit: (String) -> Unit, level: (String) -> Unit) {
        var rec: AudioRecord? = null
        var startedService = false
        try {
            // In the car the phone screen is not visible: a microphone foreground service must be running first.
            if (!PhoneActivity.visible && !MediaSupport.CaptureService.running) {
                val latch = java.util.concurrent.CountDownLatch(1)
                MediaSupport.CaptureService.onStarted = { latch.countDown() }
                if (MediaSupport.CaptureService.start(ctx)) { startedService = true; latch.await(1800, java.util.concurrent.TimeUnit.MILLISECONDS) }
            }
            val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) { emit(err("fail")); return }
            val buf = maxOf(min, RATE / 5 * 2) * 2
            @Suppress("MissingPermission")
            fun open(src: Int) = AudioRecord(src, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, buf)
            rec = open(source(ctx))
            if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); rec = open(MediaRecorder.AudioSource.MIC) }
            if (rec.state != AudioRecord.STATE_INITIALIZED) { emit(err("fail")); return }
            rec.startRecording()
            if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) { emit(err("fail")); return }

            val total = RATE * secs
            val pcm = ShortArray(total)
            var n = 0
            val chunk = ShortArray(RATE / 10)   // 100 ms
            var peak = 0
            var lastLv = 0L
            var smooth = 0.0
            while (n < total && !cancel) {
                val r = rec.read(chunk, 0, min(chunk.size, total - n))
                if (r < 0) { emit(err("fail")); return }
                if (r == 0) continue
                var sum = 0.0; var pk = 0
                for (i in 0 until r) {
                    val v = chunk[i].toInt(); pcm[n + i] = chunk[i]
                    sum += v.toDouble() * v; val a = if (v < 0) -v else v; if (a > pk) pk = a
                }
                n += r
                if (pk > peak) peak = pk
                val rms = sqrt(sum / r) / 32768.0
                // gentle log-ish curve so quiet radio still moves the animation
                val lv = (sqrt(rms) * 2.2).coerceIn(0.0, 1.0)
                smooth = if (lv > smooth) lv else smooth * 0.6 + lv * 0.4
                val now = System.nanoTime()
                if (now - lastLv > 90_000_000L) {
                    lastLv = now
                    val j = JSONObject().put("level", Math.round(smooth * 100) / 100.0).toString()
                    level(j)
                }
            }
            if (cancel) { emit(err("cancelled")); return }
            if (peak < 40) { emit(err("silent")); return }   // all zeros: Android gave us a muted microphone
            emit(JSONObject().put("ok", true).put("sampleRate", RATE).put("seconds", n / RATE.toDouble())
                .put("peak", peak).put("wav", Base64.encodeToString(wav(pcm, n), Base64.NO_WRAP)).toString())
        } catch (e: Exception) {
            Log.w(TAG, "record failed", e); emit(err("fail"))
        } finally {
            runCatching { rec?.stop() }; runCatching { rec?.release() }
            // We started the microphone service only for this clip: stop it so its notification goes away.
            if (startedService) MediaSupport.CaptureService.stop(ctx)
            job = null
        }
    }

    private fun wav(pcm: ShortArray, n: Int): ByteArray {
        val bb = ByteBuffer.allocate(44 + n * 2).order(ByteOrder.LITTLE_ENDIAN)
        bb.put("RIFF".toByteArray()).putInt(36 + n * 2).put("WAVE".toByteArray()).put("fmt ".toByteArray())
            .putInt(16).putShort(1).putShort(1).putInt(RATE).putInt(RATE * 2).putShort(2).putShort(16)
            .put("data".toByteArray()).putInt(n * 2)
        for (i in 0 until n) bb.putShort(pcm[i])
        return bb.array()
    }

    // ---------- push to the page ----------
    fun clipJs(j: String) =
        "(function(r){if(window.__aaMicClip)window.__aaMicClip(r);try{window.dispatchEvent(new CustomEvent('micclip',{detail:r}))}catch(e){}})($j)"
    fun levelJs(j: String) =
        "(function(r){if(window.__aaMicLevel)window.__aaMicLevel(r);try{window.dispatchEvent(new CustomEvent('miclevel',{detail:r}))}catch(e){}})($j)"
}
