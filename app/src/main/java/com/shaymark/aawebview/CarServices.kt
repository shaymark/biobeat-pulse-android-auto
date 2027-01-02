package com.shaymark.aawebview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.net.Uri
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.car.app.CarContext
import androidx.car.app.hardware.CarHardwareManager
import androidx.car.app.hardware.common.CarValue
import androidx.car.app.hardware.common.OnCarDataAvailableListener
import androidx.car.app.hardware.info.CarHardwareLocation
import androidx.car.app.hardware.info.CarSensors
import androidx.core.app.ServiceCompat
import org.json.JSONObject
import org.json.JSONArray
import android.speech.tts.Voice
import java.io.File
import java.util.Locale
import java.util.concurrent.Executor

/**
 * Location + speech for the hub's "points of interest" page.
 *
 * Geo: phone GPS (LocationManager, fused provider when available) plus the car's own GPS through
 * the Car App Library (CarSensors) when the host offers it. Fixes are pushed into trusted pages as
 * window.__aaLoc({...}) and a `carlocation` event. Nothing is sent anywhere else.
 * Speech: native TextToSpeech in Hebrew (Android WebView has no speechSynthesis), played as
 * navigation guidance so it comes out of the car speakers and ducks the music.
 */
object Geo {
    private const val TAG = "Geo"
    private val main = Handler(Looper.getMainLooper())
    @Volatile var last: Location? = null; private set
    @Volatile var lastSrc = "phone"; private set
    private var lastCarFix = 0L
    private val sinks = mutableSetOf<(Location, String) -> Unit>()
    private var running = false
    private var lm: LocationManager? = null
    private var carSensors: CarSensors? = null
    private var carListener: OnCarDataAvailableListener<CarHardwareLocation>? = null

    fun permissions() = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
    fun granted(ctx: Context) = MediaSupport.has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ||
        MediaSupport.has(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)

    private val listener = object : LocationListener {
        override fun onLocationChanged(loc: Location) {
            // Prefer the car's own GPS while it keeps reporting.
            if (System.currentTimeMillis() - lastCarFix < 4000) return
            publish(loc, "phone")
        }
        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }

    private fun publish(loc: Location, src: String) = main.post {
        last = loc; lastSrc = src; lastPublish = System.currentTimeMillis()
        sinks.toList().forEach { runCatching { it(loc, src) } }
    }

    fun addSink(s: (Location, String) -> Unit) = main.post { sinks.add(s); last?.let { s(it, lastSrc) }; ensureTick() }
    private var lastPublish = 0L
    @Volatile private var republishing = false
    private var ticking = false
    private val tick = object : Runnable {
        override fun run() {
            if (sinks.isEmpty()) { ticking = false; return }
            val l = last
            if (l != null && System.currentTimeMillis() - lastPublish > 2500) {
                // keep-alive re-send of the last fix: flagged stale so pages (money counter) don't treat it as a new speed reading
                republishing = true
                try { sinks.toList().forEach { runCatching { it(l, lastSrc) } } } finally { republishing = false }
            }
            main.postDelayed(this, 2500)
        }
    }
    private fun ensureTick() { if (!ticking) { ticking = true; main.postDelayed(tick, 2500) } }
    fun removeSink(s: (Location, String) -> Unit) = main.post { sinks.remove(s) }

    /** Starts phone GPS updates (idempotent). Returns false without location permission. */
    @SuppressLint("MissingPermission")
    fun start(ctx: Context): Boolean {
        if (!granted(ctx)) return false
        if (running) return true
        val m = ctx.applicationContext.getSystemService(LocationManager::class.java) ?: return false
        lm = m
        val providers = buildList {
            if (Build.VERSION.SDK_INT >= 31 && m.allProviders.contains(LocationManager.FUSED_PROVIDER)) add(LocationManager.FUSED_PROVIDER)
            else {
                if (m.allProviders.contains(LocationManager.GPS_PROVIDER)) add(LocationManager.GPS_PROVIDER)
                if (m.allProviders.contains(LocationManager.NETWORK_PROVIDER)) add(LocationManager.NETWORK_PROVIDER)
            }
        }
        for (p in providers) {
            try {
                m.requestLocationUpdates(p, 1000L, 0f, listener, Looper.getMainLooper())
                m.getLastKnownLocation(p)?.let { if (last == null) publish(it, "phone") }
            } catch (e: Exception) { Log.w(TAG, "provider $p failed", e) }
        }
        running = providers.isNotEmpty()
        Log.i(TAG, "phone location via $providers")
        return running
    }

    /** Car GPS through the Car App Library, when the host supports it (API level 3+). */
    fun startCar(carContext: CarContext) {
        if (carListener != null || !granted(carContext)) return
        try {
            if (carContext.carAppApiLevel < 3) return
            val sensors = carContext.getCarService(CarHardwareManager::class.java).carSensors
            val l = OnCarDataAvailableListener<CarHardwareLocation> { data ->
                val v = data.location
                if (v.status == CarValue.STATUS_SUCCESS) v.value?.let { lastCarFix = System.currentTimeMillis(); publish(it, "car") }
            }
            val exec = Executor { r -> main.post(r) }
            sensors.addCarHardwareLocationListener(CarSensors.UPDATE_RATE_FASTEST, exec, l)
            carSensors = sensors; carListener = l
            Log.i(TAG, "car hardware location listener added")
        } catch (e: Throwable) { Log.i(TAG, "car hardware location not available: ${e.message}") }
    }

    fun stopCar() {
        try { carListener?.let { carSensors?.removeCarHardwareLocationListener(it) } } catch (_: Throwable) {}
        carListener = null; carSensors = null
    }

    fun stop() {
        if (!running) return
        try { lm?.removeUpdates(listener) } catch (_: Exception) {}
        running = false
    }

    fun js(loc: Location, src: String): String {
        val o = JSONObject()
        o.put("lat", loc.latitude); o.put("lon", loc.longitude); o.put("src", src)
        if (loc.hasAccuracy()) o.put("acc", loc.accuracy.toDouble())
        if (loc.hasSpeed()) o.put("speed", loc.speed.toDouble())
        if (loc.hasSpeedAccuracy()) o.put("speedAcc", loc.speedAccuracyMetersPerSecond.toDouble())
        if (republishing) o.put("stale", true)
        if (loc.hasBearing() && loc.hasSpeed() && loc.speed > 1f) o.put("heading", loc.bearing.toDouble())
        o.put("time", loc.time)
        val j = o.toString()
        return "(function(f){window.__carLocation=f;if(window.__aaLoc)window.__aaLoc(f);" +
            "try{window.dispatchEvent(new CustomEvent('carlocation',{detail:f}))}catch(e){}})($j)"
    }

    /** Keeps GPS flowing while the app is only on the car screen. */
    class LocationService : Service() {
        override fun onBind(intent: Intent?): IBinder? = null
        override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
            if (!granted(this)) { stopSelf(); return START_NOT_STICKY }
            MediaSupport.channel(this)
            val n = MediaSupport.builder(this).setContentTitle("Car Hub")
                .setContentText("מיקום פעיל עבור נקודות עניין ומונה החיסכון ברכב").setOngoing(true).build()
            try {
                ServiceCompat.startForeground(this, 3, n,
                    if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
                svcRunning = true
                start(this)
            } catch (e: Exception) { Log.w(TAG, "location FGS refused", e); svcRunning = false; stopSelf() }
            return START_NOT_STICKY
        }
        override fun onDestroy() { svcRunning = false; super.onDestroy() }
        companion object {
            @Volatile var svcRunning = false
            fun start(ctx: Context): Boolean {
                if (svcRunning) return true
                if (!granted(ctx)) return false
                return try {
                    val i = Intent(ctx, LocationService::class.java)
                    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
                    true
                } catch (e: Exception) { Log.w(TAG, "startForegroundService(location) refused", e); false }
            }
            fun stop(ctx: Context) {
                if (!svcRunning) return
                ctx.stopService(Intent(ctx, LocationService::class.java)); svcRunning = false
            }
        }
    }
}

object Speech {
    private const val TAG = "Speech"
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var hebrewOk = false
    /** Utterance waiting for an engine (init or fallback in progress). */
    private var pending: Pair<String, String>? = null
    private var focus: AudioFocusRequest? = null
    val listeners = mutableSetOf<(String, String) -> Unit>()
    private lateinit var app: Context

    private val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()

    /** Engine package actually in use (null only before the first engine reports). */
    private var engineUsed: String? = null
    private var gen = 0

    // ---------------- 2.43: automatic engine fallback ----------------
    private var candidates: List<String> = emptyList()
    /** Engines probed in the current init/scan round -> grade. */
    private val tried = LinkedHashMap<String, TtsEnginePlan.Grade>()
    private var scanning = false
    /** Engine to bind once the scan ends without an engine that has installed Hebrew voices. */
    private var finalPick: String? = null
    private var settling = false
    /** The utterance being spoken now (replayed on another engine if this one fails). */
    private var current: Pair<String, String>? = null
    /** Runtime: engines that failed for the current utterance. */
    private val failedRuntime = LinkedHashSet<String>()
    private var started = false
    /** Last time a re-scan was started because no installed Hebrew voice was found (rate limit). */
    private var lastRescan = 0L

    fun init(ctx: Context) {
        if (!::app.isInitialized) app = ctx.applicationContext
        if (tts != null || scanning) return
        startScan("init")
    }

    fun googleInstalled(): Boolean = engineEnabled(TtsVoicePlan.GOOGLE_ENGINE)

    private fun engineEnabled(pkg: String): Boolean = runCatching {
        app.packageManager.getApplicationInfo(pkg, 0).enabled
    }.getOrDefault(false)

    /** Installed TTS engines (the manifest <queries> TTS_SERVICE entry makes them visible on Android 11+). */
    private fun installedEngines(): List<String> = runCatching {
        val i = Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE)
        app.packageManager.queryIntentServices(i, 0).mapNotNull { it.serviceInfo?.packageName }
    }.getOrDefault(emptyList())

    private fun systemDefaultEngine(): String? = runCatching {
        android.provider.Settings.Secure.getString(app.contentResolver, android.provider.Settings.Secure.TTS_DEFAULT_SYNTH)
    }.getOrNull()?.takeIf { it.isNotBlank() }

    private fun rebuildCandidates() {
        val known = (installedEngines() + runCatching { tts?.engines?.map { it.name } ?: emptyList() }.getOrDefault(emptyList())).distinct()
        val fresh = TtsEnginePlan.candidates(googleInstalled(), systemDefaultEngine(), known)
        // keep engines already seen (order stable within a round)
        candidates = (fresh + candidates).distinct()
    }

    private fun startScan(why: String) {
        scanning = true; settling = false; finalPick = null
        tried.clear()
        rebuildCandidates()
        val first = candidates.firstOrNull()
        Diag.log(TAG, "scan ($why) candidates=$candidates")
        bind(first)
    }

    private fun bind(engine: String?) {
        val g = ++gen
        ready = false; hebrewOk = false; started = false
        runCatching { tts?.shutdown() }
        tts = null
        engineUsed = engine
        val listener = TextToSpeech.OnInitListener { st -> main.post { onInit(g, engine, st) } }
        tts = runCatching {
            if (engine != null) TextToSpeech(app, listener, engine) else TextToSpeech(app, listener)
        }.getOrNull()
        if (tts == null) main.post { onInit(g, engine, TextToSpeech.ERROR) }
    }

    private fun hebrewSupported(t: TextToSpeech): Boolean {
        val r = runCatching { t.setLanguage(Locale("he", "IL")) }.getOrDefault(TextToSpeech.ERROR)
        if (r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED && r != TextToSpeech.ERROR) return true
        return runCatching { t.setLanguage(Locale("iw", "IL")) }.getOrDefault(-2) >= 0
    }

    private fun installedHebrewCount(): Int = voiceList(force = true).count { TtsVoicePlan.isHebrew(it.lang) && it.installed }

    private fun onInit(g: Int, engine: String?, st: Int) {
        if (g != gen) return   // superseded
        val t = tts
        val actual = engine ?: runCatching { t?.defaultEngine }.getOrNull() ?: systemDefaultEngine() ?: "default"
        if (engineUsed == null) engineUsed = actual
        val initOk = st == TextToSpeech.SUCCESS && t != null
        var supported = false
        var voices = 0
        if (initOk) {
            t!!.setAudioAttributes(attrs)
            supported = hebrewSupported(t)
            if (supported) voices = installedHebrewCount()
        }
        val grade = TtsEnginePlan.grade(initOk, supported, voices)
        Diag.log(TAG, "engine $actual init=$st hebrew=$supported installedHebrewVoices=$voices -> $grade")

        if (scanning) {
            tried[actual] = grade
            if (engine != null) tried[engine] = grade
            rebuildCandidates()
            val d = TtsEnginePlan.decide(candidates, tried, actual, grade)
            when {
                d.accept != null && d.accept == actual && grade == TtsEnginePlan.Grade.HEBREW_VOICE -> { scanning = false; activate(actual, true) }
                d.next != null -> bind(d.next)
                else -> {
                    scanning = false
                    val pick = d.accept
                    if (pick == null) { activate(actual, false) }
                    else if (pick == actual) activate(actual, true)
                    else { settling = true; finalPick = pick; bind(pick) }   // go back to the best engine that supports Hebrew
                }
            }
            return
        }
        if (settling) {
            settling = false
            activate(actual, grade != TtsEnginePlan.Grade.UNUSABLE)
            return
        }
        // runtime re-bind after a failure
        if (grade == TtsEnginePlan.Grade.UNUSABLE) {
            failedRuntime.add(actual)
            val next = TtsEnginePlan.nextAfterFailure(candidates, failedRuntime)
            if (next != null) { bind(next); return }
            activate(actual, false)
            return
        }
        activate(actual, true)
    }

    /** Engine chosen: become ready and speak whatever is waiting. */
    private fun activate(engine: String, hebrew: Boolean) {
        engineUsed = engine
        hebrewOk = hebrew && tts != null
        ready = tts != null
        val t = tts
        if (t != null) {
            t.setAudioAttributes(attrs)
            if (hebrewOk) hebrewSupported(t)
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String) { main.post { if (current?.second == id.removeSuffix("#more")) started = true }; emit(id, "start") }
                override fun onDone(id: String) { if (!id.endsWith("#more")) { main.post { if (current?.second == id) current = null }; release(); emit(id, "done") } }
                @Deprecated("Deprecated in Java")
                override fun onError(id: String) { main.post { onUtteranceError(id) } }
                override fun onStop(id: String, interrupted: Boolean) { release(); emit(id.removeSuffix("#more"), "done") }
            })
            applyVoicePrefs()
        }
        Diag.log(TAG, "TTS active engine=$engine hebrew=$hebrewOk")
        val p = pending
        pending = null
        if (p != null) {
            if (hebrewOk) speakNow(p.first, p.second) else failAll(p.second)
        }
    }

    private fun failAll(id: String) {
        current = null
        release()
        emit(id, if (!hebrewOk) "nolang" else "error")
    }

    private fun onUtteranceError(rawId: String) {
        val id = rawId.removeSuffix("#more")
        val cur = current
        if (cur == null || cur.second != id) { release(); emit(id, "error"); return }
        Diag.log(TAG, "utterance error on engine $engineUsed")
        runtimeFallback(cur, "onError")
    }

    /** Current engine failed: mark it, bind the next candidate and replay the utterance there. */
    private fun runtimeFallback(utt: Pair<String, String>, why: String) {
        engineUsed?.let { failedRuntime.add(it) }
        rebuildCandidates()
        val next = TtsEnginePlan.nextAfterFailure(candidates, failedRuntime)
        if (next == null) {
            Diag.log(TAG, "all engines failed ($why): $failedRuntime")
            current = null
            release()
            emit(utt.second, "error")
            return
        }
        Diag.log(TAG, "fallback ($why) $engineUsed -> $next")
        pending = utt
        current = null
        bind(next)
    }

    /** 2.29: open the phone's text-to-speech settings screen (Samsung/AOSP), else general settings. */
    fun openSettings(ctx: Context) {
        val c = ctx.applicationContext
        val tries = listOf(Intent("com.android.settings.TTS_SETTINGS"), Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS), Intent(android.provider.Settings.ACTION_SETTINGS))
        for (i in tries) { if (runCatching { c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return }
    }

    /** 2.29: Google's "install voice data" screen; falls back to the TTS settings. */
    fun installVoiceData(ctx: Context) {
        val c = ctx.applicationContext
        val i = Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).setPackage(TtsVoicePlan.GOOGLE_ENGINE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (runCatching { c.startActivity(i) }.isFailure) openSettings(c)
    }

    private fun emit(id: String, ev: String) = main.post { listeners.toList().forEach { it(id, ev) } }

    private fun release() {
        val am = app.getSystemService(AudioManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) focus?.let { am.abandonAudioFocusRequest(it) }
        focus = null
    }

    fun speak(text: String, id: String) = main.post {
        if (!::app.isInitialized) return@post
        failedRuntime.clear()   // a new request: every engine may be tried again
        if (tts == null && !scanning && !settling) startScan("speak")
        if (!ready || scanning || settling) { pending = text to id; return@post }
        // 2.43: the engine has no Hebrew (e.g. voice data removed) -> look for another engine; also re-scan if the user
        // installed a Hebrew voice after we settled on an engine without one.
        if (!hebrewOk) {
            pending = text to id
            startScan("no Hebrew")
            return@post
        }
        speakNow(text, id)
    }

    private fun speakNow(text: String, id: String) {
        val t = tts ?: run { pending = text to id; return }
        if (!hebrewOk) { failAll(id); return }
        clipGen++; stopPlayer()   // 2.30: a spoken text replaces a playing prayer recording
        requestFocus()
        t.stop()
        applyVoicePrefs()   // 2.27: re-check the saved voice (falls back to the phone default if it disappeared)
        current = text to id
        started = false
        // TextToSpeech has a per-call length limit; split long stories at sentence ends.
        val parts = HebrewSpeech.normalize(text).split(Regex("(?<=[.!?])\\s+")).fold(mutableListOf<StringBuilder>()) { acc, s ->
            if (acc.isEmpty() || acc.last().length + s.length > 350) acc.add(StringBuilder(s)) else acc.last().append(' ').append(s); acc
        }
        var err = false
        parts.forEachIndexed { i, p ->
            val uid = if (i == parts.lastIndex) id else "$id#more"
            val r = t.speak(p.toString(), if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, uid)
            if (r == TextToSpeech.ERROR) err = true
        }
        if (err) { Diag.log(TAG, "speak() returned ERROR on $engineUsed"); runtimeFallback(text to id, "speak ERROR"); return }
        // 2.43: an engine can accept the text and then stay silent (no onStart, no onError). If nothing started after a while,
        // treat it as a failure and replay on the next engine.
        val watchGen = gen
        main.postDelayed({
            val cur = current
            if (cur != null && cur.second == id && !started && watchGen == gen && ready) {
                Diag.log(TAG, "no speech start within START_TIMEOUT_MS on $engineUsed")
                runCatching { tts?.stop() }
                runtimeFallback(cur, "silent")
            }
        }, START_TIMEOUT_MS)
    }

    private val START_TIMEOUT_MS = 6000L

    fun stop() = main.post { pending = null; current = null; clipGen++; stopPlayer(); tts?.stop(); release() }

    private fun requestFocus() {
        val am = app.getSystemService(AudioManager::class.java)
        if (Build.VERSION.SDK_INT >= 26 && am != null && focus == null) {
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attrs).build()
            am.requestAudioFocus(focus!!)
        }
    }

    // ---------------- 2.30: pre-recorded prayer clips ----------------
    // The hub ships ElevenLabs recordings of the fixed prayer texts (/tts/v1/<sha1 of the spoken text>.mp3). They play here with the
    // SAME audio attributes and focus as the TTS (navigation guidance, transient + may duck), so music ducks and comes back exactly
    // as it does for spoken text. Files come through HubCache (disk cache -> network -> copy bundled in the APK), so they work offline.
    // Any problem (unknown path, missing file, player error) reports 'cliperr' and the page falls back to the TTS for the same text.
    private var player: MediaPlayer? = null
    private var clipGen = 0

    fun playClips(paths: List<String>, id: String) = main.post {
        if (!::app.isInitialized) { emit(id, "cliperr"); return@post }
        val g = ++clipGen
        stopPlayer(); tts?.stop()
        if (paths.isEmpty() || paths.any { !HubRules.isTtsClip(it) }) { emit(id, "cliperr"); return@post }
        requestFocus()
        Thread {
            val files = paths.map { p -> runCatching { clipFile(p) }.getOrNull() }
            main.post {
                if (g != clipGen) return@post
                if (files.any { it == null }) { Diag.log(TAG, "clip missing"); release(); emit(id, "cliperr"); return@post }
                emit(id, "start")
                playAt(g, files.filterNotNull(), 0, id)
            }
        }.start()
    }

    private fun playAt(g: Int, files: List<File>, i: Int, id: String) {
        if (g != clipGen) return
        if (i >= files.size) { stopPlayer(); release(); emit(id, "done"); return }
        val mp = MediaPlayer()
        player = mp
        try {
            mp.setAudioAttributes(attrs)
            mp.setDataSource(files[i].path)
            mp.setOnPreparedListener { if (g == clipGen && player === it) it.start() }
            mp.setOnCompletionListener { m ->
                if (g != clipGen) return@setOnCompletionListener
                if (player === m) player = null
                runCatching { m.release() }
                playAt(g, files, i + 1, id)
            }
            mp.setOnErrorListener { _, what, extra ->
                if (g == clipGen) { Diag.log(TAG, "clip error $what/$extra"); stopPlayer(); release(); emit(id, "cliperr") }
                true
            }
            mp.prepareAsync()
        } catch (e: Exception) {
            Diag.log(TAG, "clip start failed ${e.javaClass.simpleName}"); stopPlayer(); release(); emit(id, "cliperr")
        }
    }

    private fun stopPlayer() {
        val p = player ?: return
        player = null
        runCatching { p.stop() }; runCatching { p.release() }
    }

    /** Bytes via the offline hub cache, stored under cacheDir/ttsclips/<sha1 of the bytes>.mp3 for MediaPlayer. */
    private fun clipFile(path: String): File? {
        val bytes = HubCache.hubFile(app, path) ?: return null
        if (bytes.size < 1024) return null
        val dir = File(app.cacheDir, "ttsclips").apply { mkdirs() }
        val f = File(dir, HubRules.sha1(bytes) + ".mp3")
        if (f.isFile && f.length() == bytes.size.toLong()) return f
        val tmp = File(dir, f.name + ".tmp" + System.nanoTime())
        tmp.writeBytes(bytes)
        if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) { tmp.delete(); return null } }
        return f
    }


    // ---------------- 2.27: «🔊 קול הקראה» ----------------
    private fun prefs() = app.getSharedPreferences("tts", Context.MODE_PRIVATE)
    private fun voiceList(force: Boolean = false): List<TtsVoicePlan.V> {
        val t = tts ?: return emptyList()
        if (!ready && !force) return emptyList()
        return runCatching {
            (t.voices ?: emptySet()).map { v ->
                val loc = v.locale
                val lang = loc?.language?.takeIf { it.isNotEmpty() } ?: loc?.toLanguageTag() ?: ""
                TtsVoicePlan.V(v.name, lang, v.quality, v.isNetworkConnectionRequired,
                    !(v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) ?: false))
            }
        }.getOrDefault(emptyList())
    }

    /** Apply the saved voice (if still installed) and speed. Otherwise the engine's default Hebrew voice. */
    private fun applyVoicePrefs() {
        val t = tts ?: return
        if (!ready || !::app.isInitialized) return
        val p = prefs()
        val saved = p.getString("voice", "") ?: ""
        // 2.29: saved voice if still installed, otherwise the best installed Hebrew voice (offline preferred)
        val use = TtsVoicePlan.choose(saved, voiceList())
        runCatching {
            val v = if (use != null) t.voices?.firstOrNull { it.name == use } else null
            if (v != null) t.voice = v else t.setLanguage(Locale("he", "IL"))
            t.setSpeechRate(TtsVoicePlan.clampRate(p.getFloat("rate", 1f)))
        }
    }

    fun setVoice(name: String) = main.post {
        if (!::app.isInitialized) return@post
        prefs().edit().putString("voice", name).apply()
        if (name.isEmpty()) runCatching { tts?.setLanguage(Locale("he", "IL")) }
        applyVoicePrefs()
    }

    fun setRate(r: Float) = main.post {
        if (!::app.isInitialized) return@post
        prefs().edit().putFloat("rate", TtsVoicePlan.clampRate(r)).apply()
        applyVoicePrefs()
    }

    /** {"ready":b,"hebrew":b,"engine":pkg(in use),"google":b,"googleInstalled":b,"auto":bestVoice,"hq":b,"engineLabel":s,"engines":[{name,label}],"voices":[{name,lang,quality,network,installed}],"voice":saved,"rate":r} */
    fun voicesJson(): String {
        // 2.43: if the active engine lists no installed Hebrew voice, look again (the user may have installed one, or
        // another engine may have one). Rate-limited; the Settings page polls while ready=false.
        if (::app.isInitialized && ready && !scanning && !settling && current == null && installedHebrewCount() == 0) {
            val now = android.os.SystemClock.elapsedRealtime()
            if (now - lastRescan > 15_000 || lastRescan == 0L) { lastRescan = now; startScan("settings: no Hebrew voice") }
        }
        val o = JSONObject()
        val t = tts
        o.put("ready", ready && t != null && !scanning && !settling)
        o.put("hebrew", hebrewOk)
        if (t != null && ready && !scanning && !settling) {
            val eng = engineUsed ?: runCatching { t.defaultEngine ?: "" }.getOrDefault("")
            val engines = runCatching { t.engines ?: emptyList() }.getOrDefault(emptyList())
            o.put("engine", eng)
            o.put("google", TtsVoicePlan.isGoogle(eng))
            o.put("engineLabel", engines.firstOrNull { it.name == eng }?.label ?: eng)
            o.put("engines", JSONArray().also { a -> engines.forEach { e -> a.put(JSONObject().put("name", e.name).put("label", e.label)) } })
            val all = voiceList()
            val he = TtsVoicePlan.hebrew(all)
            o.put("auto", TtsVoicePlan.best(all)?.name ?: "")
            o.put("hq", TtsVoicePlan.hasGoodLocal(all))
            val installedHe = he.filter { it.installed }
            o.put("voices", JSONArray().also { a ->
                // 2.43: if Hebrew works but the engine lists no installed Hebrew voice, report its Hebrew voices as usable,
                // so Settings does not claim "no Hebrew voices" while speaking works.
                val show = if (installedHe.isEmpty() && hebrewOk && he.isNotEmpty()) he.map { it.copy(installed = true) } else he
                show.forEach { v -> a.put(JSONObject().put("name", v.name).put("lang", v.lang).put("quality", v.quality).put("network", v.network).put("installed", v.installed)) }
            })
        } else { o.put("voices", JSONArray()); o.put("engines", JSONArray()) }
        if (::app.isInitialized) {
            o.put("googleInstalled", googleInstalled())
            val p = prefs()
            o.put("voice", p.getString("voice", "") ?: "")
            o.put("rate", TtsVoicePlan.clampRate(p.getFloat("rate", 1f)).toDouble())
        }
        return o.toString()
    }
}

/** window.AACar for the hub's own pages: speech only (location is pushed, never pulled). */
class CarJsBridge(private val webView: WebView) {
    private val main = Handler(Looper.getMainLooper())
    @JavascriptInterface fun speak(text: String, id: String) {
        main.post { if (MediaSupport.isTrusted(webView.url)) Speech.speak(text.take(4000), id) }
    }
    @JavascriptInterface fun stop() { Speech.stop() }
    /** 2.30: play pre-recorded hub clips in order (JSON array of "/tts/v1/<sha1>.mp3"); events like speak, plus 'cliperr'. */
    @JavascriptInterface fun playClips(json: String, id: String) {
        main.post {
            if (!MediaSupport.isTrusted(webView.url)) return@post
            val a = runCatching { JSONArray(json) }.getOrNull() ?: return@post
            Speech.playClips((0 until minOf(a.length(), 40)).map { a.optString(it) }, id)
        }
    }

    // ---- anonymous usage analytics (hub /common/analytics.js) ----
    /** Random install UUID (the only identifier sent). */
    @JavascriptInterface fun anId(): String = if (WebSetup.trusted(webView)) Analytics.installId(webView.context) else ""
    /** "car" (Android Auto screen) or "phone" (PhoneActivity). */
    @JavascriptInterface fun anSurface(): String {
        var c: android.content.Context? = webView.context
        while (c is android.content.ContextWrapper && c !is android.app.Activity) c = c.baseContext
        return if (c is PhoneActivity) "phone" else "car"
    }
    /** "1" agreed, "0" declined, "" not asked yet. */
    @JavascriptInterface fun anConsent(): String = if (WebSetup.trusted(webView)) Analytics.consent(webView.context) else ""
    @JavascriptInterface fun anSetConsent(on: Boolean) { if (WebSetup.trusted(webView)) Analytics.setConsent(webView.context, on) }
    /** Mixpanel project token from the hub config ("" = off). */
    @JavascriptInterface fun anConfig(token: String) { if (WebSetup.trusted(webView)) Analytics.setToken(webView.context, token) }
    /** Mixpanel ingestion host from the hub config (https://api-eu.mixpanel.com). */
    @JavascriptInterface fun anHost(host: String) { if (WebSetup.trusted(webView)) Analytics.setHost(webView.context, host) }
    /** Page event (allow-listed names / keys only; sanitized again natively). */
    @JavascriptInterface fun anTrack(event: String, propsJson: String) { if (WebSetup.trusted(webView)) Analytics.trackJson(webView.context, event, propsJson) }

    /** 2.27: «🔊 קול הקראה» – Hebrew voices of the phone's TTS engine, engines, saved voice and speed. */
    @JavascriptInterface fun ttsVoices(): String {
        if (!WebSetup.trusted(webView)) return "{}"
        Speech.init(webView.context)
        return Speech.voicesJson()
    }
    /** 2.29: open the phone's text-to-speech settings (trusted pages only). */
    @JavascriptInterface fun ttsOpenSettings() {
        main.post { if (WebSetup.trusted(webView)) Speech.openSettings(webView.context) }
    }
    /** 2.29: open Google's "install voice data" screen (falls back to the TTS settings). */
    @JavascriptInterface fun ttsInstallData() {
        main.post { if (WebSetup.trusted(webView)) Speech.installVoiceData(webView.context) }
    }
    /** "" = automatic (best Hebrew voice). */
    @JavascriptInterface fun ttsSetVoice(name: String) {
        main.post { if (WebSetup.trusted(webView)) { Speech.init(webView.context); Speech.setVoice(name) } }
    }
    @JavascriptInterface fun ttsSetRate(r: Float) {
        main.post { if (WebSetup.trusted(webView)) { Speech.init(webView.context); Speech.setRate(r) } }
    }

    /** Karaoke: is notification access (needed to read the playing song) granted? */
    @JavascriptInterface fun nowPlayingAccess(): Boolean = NowPlaying.granted(webView.context)
    /** Karaoke: open the notification-access settings screen on the phone. */
    @JavascriptInterface fun openNowPlayingAccess() {
        main.post { if (MediaSupport.isTrusted(webView.url)) NowPlaying.openSettings(webView.context) }
    }
    /** Karaoke: current now-playing JSON (same shape as the push). */
    @JavascriptInterface fun nowPlaying(): String { NowPlaying.refresh(); return NowPlaying.currentJson() }
    /** Karaoke: play / pause / toggle / next / prev on the playing app. */
    @JavascriptInterface fun mediaControl(cmd: String) {
        main.post { if (MediaSupport.isTrusted(webView.url)) NowPlaying.transport(cmd) }
    }

    // ---- «מהטלפון» tile (/media/): music and videos stored on the phone ----
    private val ctx get() = webView.context
    /** {"audio":bool,"video":bool,"asked":bool,"ver":"2.8","sdk":34} */
    @JavascriptInterface fun mediaAccess(): String =
        if (WebSetup.trusted(webView)) MediaLibrary.accessJson(ctx) else "{}"
    @JavascriptInterface fun requestMediaAccess() {
        main.post { if (MediaSupport.isTrusted(webView.url)) MediaLibrary.requestAccess(ctx) }
    }
    /** type "audio" | "video"; newest first. JSON {ok,total,offset,items:[{id,title,artist,album,duration,size,mime,folder,bucketId,path,added,width,height,src,thumb}]} */
    @JavascriptInterface fun listMedia(type: String, offset: Int, limit: Int): String =
        if (WebSetup.trusted(webView)) MediaLibrary.list(ctx, type, offset, limit) else UNTRUSTED
    @JavascriptInterface fun listFolders(type: String): String =
        if (WebSetup.trusted(webView)) MediaLibrary.folders(ctx, type) else UNTRUSTED
    @JavascriptInterface fun listAlbums(): String =
        if (WebSetup.trusted(webView)) MediaLibrary.albums(ctx) else UNTRUSTED
    /** Offline cache status for diagnostics (trusted hub pages only). */
    @JavascriptInterface fun offlineState(): String = if (WebSetup.trusted(webView)) HubCache.statusJson() else "{}"

    /** Base URL for file bytes/thumbnails (contains a per-run token). */
    @JavascriptInterface fun mediaBase(): String = if (WebSetup.trusted(webView)) MediaLibrary.base else ""
    /** The page tells the app it is about to play / stopped playing (older pages: music assumed). Synchronous on purpose: see [PhoneMedia]. */
    @JavascriptInterface fun mediaPlaying(on: Boolean) = mediaPlayingEx(on, false)
    /** Same, with the media kind (CONTENT_TYPE_MOVIE for video). Call BEFORE element.play() so our focus request precedes WebView's own. */
    @JavascriptInterface fun mediaPlayingEx(on: Boolean, video: Boolean) {
        if (on && !WebSetup.trusted(webView)) return
        PhoneMedia.playing(ctx, on, video)
    }
    /** Track + transport state for the system MediaSession; commands come back as window.__aaMediaCmd('play'|'pause'|'next'|'prev'|'stop'|'seek:<sec>'|'seekby:<sec>'). */
    @JavascriptInterface fun mediaSession(json: String) {
        if (WebSetup.trusted(webView)) PhoneMedia.update(ctx, json)
    }
    /** The player was closed: release focus and the media session. */
    @JavascriptInterface fun mediaStop() { PhoneMedia.stop(ctx) }
    /** Codec facts of a camera video: {ok,mime,w,h,fps,bitrate,hdr,platformDecoder,...} (2.11+). */
    @JavascriptInterface fun videoInfo(id: String): String {
        val n = id.toLongOrNull()
        return if (n != null && WebSetup.trusted(webView) && MediaLibrary.videoOk(ctx)) VideoXcode.info(ctx, n) else UNTRUSTED
    }
    /** Fallback for videos the WebView cannot decode (HEVC/HDR/8K): make an H.264 copy in the app cache. Returns status JSON. */
    @JavascriptInterface fun prepareVideo(id: String): String {
        val n = id.toLongOrNull()
        return if (n != null && WebSetup.trusted(webView) && MediaLibrary.videoOk(ctx)) VideoXcode.prepare(ctx, n) else UNTRUSTED
    }
    /** {state:'none'|'running'|'done'|'error', pct, src?, error?} */
    @JavascriptInterface fun prepareStatus(id: String): String {
        val n = id.toLongOrNull()
        return if (n != null && WebSetup.trusted(webView)) VideoXcode.status(n) else UNTRUSTED
    }
    @JavascriptInterface fun cancelPrepare() { if (WebSetup.trusted(webView)) VideoXcode.cancel() }

    // ---- native player for camera videos (2.12): ExoPlayer + hardware HEVC decoder, drawn over the page's video box ----
    @JavascriptInterface fun nvOpen(id: String, startMs: Long, play: Boolean): Boolean {
        val n = id.toLongOrNull() ?: return false
        if (!WebSetup.trusted(webView) || !MediaLibrary.videoOk(ctx)) return false
        main.post { if (MediaSupport.isTrusted(webView.url)) NativeVideo.open(webView, n, startMs, play) }
        return true
    }
    /** play | pause | seek(ms) | vol(0..100) | stop */
    @JavascriptInterface fun nvCmd(cmd: String, arg: Long) { main.post { NativeVideo.cmd(cmd, arg) } }
    /** Video box in CSS px (viewport coords), visible band [clipTop, clipBottom], devicePixelRatio. */
    @JavascriptInterface fun nvRect(x: Float, y: Float, w: Float, h: Float, clipTop: Float, clipBottom: Float, dpr: Float, visible: Boolean) {
        main.post { NativeVideo.rect(webView, x, y, w, h, clipTop, clipBottom, dpr, visible) }
    }
    /** {id, st: idle|buffering|ready|ended|error, playing, pwr, pos, dur, w, h, seekDone, codec, decoder, err?, msg?} */
    @JavascriptInterface fun nvState(): String = NativeVideo.stateJson()
    @JavascriptInterface fun focusState(): String = PhoneMedia.focusJson().toString()

    // ---- diagnostics (2.12) ----
    @JavascriptInterface fun diag(msg: String) { if (WebSetup.trusted(webView)) { Diag.init(ctx); Diag.log("page", msg.take(400)) } }
    @JavascriptInterface fun diagLines(n: Int): String = if (WebSetup.trusted(webView)) Diag.last(n) else "[]"
    @JavascriptInterface fun appVersion(): String = BuildConfig.VERSION_NAME
    // ---- 2.36: Brave-style native ad-blocker ----
    @JavascriptInterface fun adBlockEnabled(): Boolean = if (WebSetup.trusted(webView)) AdBlocker.isEnabled(ctx) else false
    @JavascriptInterface fun setAdBlockEnabled(on: Boolean) { if (WebSetup.trusted(webView)) AdBlocker.setEnabled(ctx, on) }
    @JavascriptInterface fun adBlockCount(): Int = if (WebSetup.trusted(webView)) AdBlocker.blockedCount() else 0
    @JavascriptInterface fun adBlockHostCount(): Int = if (WebSetup.trusted(webView)) AdBlocker.hostCount() else 0
    // ---- 2.39: show «חזרה» in fullscreen (default off) ----
    @JavascriptInterface fun fsBackEnabled(): Boolean = if (WebSetup.trusted(webView)) FsBackPref.isEnabled(ctx) else false
    @JavascriptInterface fun setFsBackEnabled(on: Boolean) {
        if (!WebSetup.trusted(webView)) return
        FsBackPref.setEnabled(ctx, on)
        CarWebRenderer.current?.refreshTemplate()   // apply right away if the car screen is fullscreen
    }
    /** 2.34: open the site's download page on the PHONE (browser on the phone screen; phone notification from the car screen). {ok, how, notif} */
    @JavascriptInterface fun openOnPhone(url: String?): String {
        if (!WebSetup.trusted(webView)) return "{}"
        val latch = java.util.concurrent.CountDownLatch(1)
        var res = "{}"
        main.post { res = runCatching { UpdateNotice.open(ctx, url) }.getOrDefault("{}"); latch.countDown() }
        latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
        return res
    }

    // ---- 2.31 «טיימר מרחק»: native GPS countdown (DistanceTimer foreground service) ----
    /** km > 0 starts a new countdown; km <= 0 resumes the paused one. Returns the state JSON. */
    @JavascriptInterface fun dtStart(km: Double): String = if (WebSetup.trusted(webView)) DistanceTimer.start(ctx, km) else "{}"
    @JavascriptInterface fun dtPause(): String = if (WebSetup.trusted(webView)) DistanceTimer.pause() else "{}"
    @JavascriptInterface fun dtReset(): String = if (WebSetup.trusted(webView)) DistanceTimer.reset() else "{}"
    /** {active,running,done,targetKm,remainingKm,traveledKm,remainingTxt,doneAt,svc,perm,notif,fixAgo,acc} */
    @JavascriptInterface fun dtState(): String = if (WebSetup.trusted(webView)) { DistanceTimer.init(ctx); DistanceTimer.stateJson() } else "{}"

    // ---- 2.33 «תזכורת חנייה» (/parking/): Parking (spot, lots, settings mode; auto-save when Android Auto disconnects) ----
    /** {mode, spot?:{at,lat?,lon?,acc?,floor,floorLabel,note,auto,photo,askFloor,lotId?,lotName?,agoS}, lots:[{id,name,lat,lon,lastFloor}], car, perm, notif, fix?, hereLot?, error?} */
    @JavascriptInterface fun pkState(): String = if (WebSetup.trusted(webView)) { Parking.init(ctx); Parking.stateJson() } else "{}"
    @JavascriptInterface fun pkPark(floor: String, note: String): String = if (WebSetup.trusted(webView)) Parking.park(ctx, floor, note) else "{}"
    @JavascriptInterface fun pkSetFloor(floor: String): String = if (WebSetup.trusted(webView)) Parking.setFloor(floor) else "{}"
    @JavascriptInterface fun pkSetNote(note: String): String = if (WebSetup.trusted(webView)) Parking.setNote(note) else "{}"
    /** JPEG as base64 (or a data: URL), already downscaled by the page. */
    @JavascriptInterface fun pkSetPhoto(b64: String): String = if (WebSetup.trusted(webView)) Parking.setPhoto(b64) else "{}"
    @JavascriptInterface fun pkClearPhoto(): String = if (WebSetup.trusted(webView)) Parking.clearPhoto() else "{}"
    @JavascriptInterface fun pkPhoto(): String = if (WebSetup.trusted(webView)) Parking.photoDataUrl() else ""
    @JavascriptInterface fun pkClear(): String = if (WebSetup.trusted(webView)) Parking.clear() else "{}"
    @JavascriptInterface fun pkSaveLot(name: String): String = if (WebSetup.trusted(webView)) Parking.saveLot(name) else "{}"
    @JavascriptInterface fun pkRenameLot(id: String, name: String): String = if (WebSetup.trusted(webView)) Parking.renameLot(id, name) else "{}"
    @JavascriptInterface fun pkDeleteLot(id: String): String = if (WebSetup.trusted(webView)) Parking.deleteLot(id) else "{}"
    /** off | all | lots */
    @JavascriptInterface fun pkSetMode(mode: String): String = if (WebSetup.trusted(webView)) { Parking.init(ctx); Parking.setMode(mode) } else "{}"
    @JavascriptInterface fun pkWalk() { if (WebSetup.trusted(webView)) Parking.walk(ctx, carNav) }
    @JavascriptInterface fun pkAskNotif() { if (WebSetup.trusted(webView)) Parking.askNotif(ctx) }
    @JavascriptInterface fun pkNotifSettings() { if (WebSetup.trusted(webView)) Parking.openNotifSettings(ctx) }

    // ---- «מה מתנגן?» tile (/recognize/): microphone clips for song recognition ----
    /** {"mic":bool,"asked":bool,"ver":"2.9","sdk":34} */
    @JavascriptInterface fun micAccess(): String =
        if (WebSetup.trusted(webView)) MicClip.accessJson(ctx) else "{}"
    /** Brings up the phone screen + Android's microphone dialog (or the app settings after a permanent refusal). */
    @JavascriptInterface fun requestMicAccess() {
        main.post { if (MediaSupport.isTrusted(webView.url)) MicClip.requestAccess(ctx) }
    }
    /** Records [seconds] (3..20) mono 16 kHz from the phone microphone. Result: window.__aaMicClip(r) / 'micclip'; levels: __aaMicLevel / 'miclevel'. */
    @JavascriptInterface fun recordClip(seconds: Int) {
        if (!WebSetup.trusted(webView)) return
        MicClip.record(ctx, seconds,
            { j -> main.post { if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(MicClip.clipJs(j), null) } },
            { j -> main.post { if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(MicClip.levelJs(j), null) } })
    }
    @JavascriptInterface fun cancelClip() { MicClip.cancel() }

    // ---- 2.51 voice search (YouTube tile + home) ----
    @JavascriptInterface fun voiceStatus(): String = if (WebSetup.trusted(webView)) VoiceSearch.statusJson(ctx) else "{}"
    @JavascriptInterface fun voiceStart() {
        if (!WebSetup.trusted(webView)) return
        VoiceSearch.start(ctx) { j -> main.post { if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(VoiceSearchCore.js(j), null) } }
    }
    @JavascriptInterface fun voiceStop() { VoiceSearch.stop() }
    @JavascriptInterface fun voiceCancel() { VoiceSearch.cancel() }

    // ---- 2.49 «טלפון» speed-dial: one-tap call on the phone display (CALL_PHONE is on demand) ----
    /** {"call":bool,"perm":"granted"|"denied","asked":bool,"ver":"2.49","sdk":N} */
    @JavascriptInterface fun callAccess(): String =
        if (WebSetup.trusted(webView)) PhoneCall.accessJson(ctx) else "{}"

    /** Phone screen + Android's CALL_PHONE dialog (or the app settings after a permanent refusal). Returns the grant state. */
    @JavascriptInterface fun requestCallAccess(): String {
        if (!WebSetup.trusted(webView)) return UNTRUSTED
        val latch = java.util.concurrent.CountDownLatch(1)
        main.post {
            if (MediaSupport.isTrusted(webView.url)) PhoneCall.requestAccess(ctx)
            latch.countDown()
        }
        if (!latch.await(3, java.util.concurrent.TimeUnit.SECONDS)) Log.w("CarJsBridge", "requestCallAccess timed out")
        return if (WebSetup.trusted(webView)) PhoneCall.accessJson(ctx) else UNTRUSTED
    }

    /**
     * Sanitize [phone] and place the call. CALL_PHONE granted -> ACTION_CALL on the phone display + «מחייג...».
     * Otherwise ACTION_DIAL on the phone display and the CALL_PHONE permission flow.
     * {"ok":true,"how":"call","perm":"granted"} | {"ok":true,"how":"dial","perm":"denied"} | {"ok":false,"error":"bad-number"}.
     */
    @JavascriptInterface fun callNumber(phone: String?): String {
        if (!WebSetup.trusted(webView)) return UNTRUSTED
        val latch = java.util.concurrent.CountDownLatch(1)
        var res = """{"ok":false,"error":"fail"}"""
        main.post {
            res = if (!MediaSupport.isTrusted(webView.url)) UNTRUSTED else PhoneCall.place(ctx, phone, carNav)
            latch.countDown()
        }
        if (!latch.await(3, java.util.concurrent.TimeUnit.SECONDS)) Log.w("CarJsBridge", "callNumber timed out")
        return res
    }

    // ---- 2.35 «🌈 ויזואלייזר» tile (/viz/): live audio frames (Visualizer on the output mix, or the microphone) ----
    /** 'media' | 'mic' -> {ok, src} | {ok:false, error:'permission'|'bad-src'}. Frames: window.__aaViz(f, w, rate, src); status: __aaVizSt. */
    @JavascriptInterface fun vizStart(src: String): String = if (WebSetup.trusted(webView)) { Viz.init(ctx); Viz.start(ctx, src) } else UNTRUSTED
    @JavascriptInterface fun vizStop() { Viz.stop(ctx) }
    /** Page heartbeat (every ~1.5 s); capture stops ~6 s after the last one. */
    @JavascriptInterface fun vizPing() { Viz.ping() }
    @JavascriptInterface fun vizState(): String = if (WebSetup.trusted(webView)) Viz.stateJson(ctx) else "{}"
    /** Phone screen + Android's microphone dialog (or app settings after a permanent refusal). */
    @JavascriptInterface fun vizAskMic() {
        main.post { if (MediaSupport.isTrusted(webView.url)) MicClip.requestAccess(ctx, "כדי שהוויזואלייזר ישמע את המוזיקה: פתחו את Car Hub בטלפון ואשרו גישה למיקרופון") }
    }

    // ---- «🪞 שיקוף מסך» tile (/mirror/, 2.14): view-only phone screen mirror (MediaProjection -> overlay) ----
    /** {st: idle|asking|starting|live|paused|stopped|denied|error, why, w, h, paused, shown, hidden, inCar, frames, ver, sdk}. Also the page heartbeat. */
    @JavascriptInterface fun smState(): String = if (WebSetup.trusted(webView)) ScreenMirror.stateJson() else "{}"
    /** 2.51: copyable mirror diagnostics (device, consent step, last error, recent mirror log). */
    @JavascriptInterface fun smDiag(): String = if (WebSetup.trusted(webView)) ScreenMirror.diagJson(ctx) else "{}"
    /** Opens Android's screen-share consent dialog on the phone (or re-attaches a running mirror to this page). */
    @JavascriptInterface fun smStart() { main.post { if (MediaSupport.isTrusted(webView.url)) ScreenMirror.start(webView) } }
    @JavascriptInterface fun smStop() { main.post { ScreenMirror.stop("page") } }
    /** Speed lock: true = stop rendering (picture covered by the page). */
    @JavascriptInterface fun smPause(p: Boolean) { main.post { ScreenMirror.pause(p) } }
    /** Mirror frame in CSS px (viewport coords), visible band [clipTop, clipBottom], devicePixelRatio. */
    @JavascriptInterface fun smRect(x: Float, y: Float, w: Float, h: Float, clipTop: Float, clipBottom: Float, dpr: Float, visible: Boolean) {
        main.post { ScreenMirror.rect(webView, x, y, w, h, clipTop, clipBottom, dpr, visible) }
    }

    // ---- 2.19: control the phone from the car + phone sound buttons ----
    /** Tap at fraction [fx],[fy] (0..1) of the mirror frame; [long] = long press. Result: smState().ctlR. */
    @JavascriptInterface fun smTap(fx: Double, fy: Double, long: Boolean) {
        main.post { if (MediaSupport.isTrusted(webView.url)) ScreenMirror.tap(webView, fx, fy, long) }
    }
    /** Drag by [dfx],[dfy] (fractions of the frame), from [fromFx],[fromFy] (or -1,-1 = picture center). */
    @JavascriptInterface fun smSwipe(dfx: Double, dfy: Double, fromFx: Double, fromFy: Double) {
        main.post { if (MediaSupport.isTrusted(webView.url)) ScreenMirror.swipe(webView, dfx, dfy, fromFx, fromFy) }
    }
    /** back | home | recents | notifications */
    @JavascriptInterface fun smKey(k: String) { main.post { if (MediaSupport.isTrusted(webView.url)) ScreenMirror.key(webView, k) } }
    /** Opens (on the phone) the accessibility page to turn on «Car Hub – שליטה מהרכב»; [appInfo] = app info page instead. */
    @JavascriptInterface fun smControlSettings(appInfo: Boolean) {
        main.post { if (MediaSupport.isTrusted(webView.url)) { if (appInfo) MirrorControl.openAppInfo(ctx) else MirrorControl.openSettings(ctx) } }
    }
    /** playpause on the phone's media session. */
    @JavascriptInterface fun smAudio(cmd: String) { main.post { if (MediaSupport.isTrusted(webView.url)) MirrorControl.audio(ctx, cmd) } }

    /** 2.27: «סנכרון קול» – delay the displayed mirror picture by [ms] (0..500, step 20). Persisted on the device. */
    @JavascriptInterface fun smAvDelay(ms: Int) {
        main.post { if (WebSetup.trusted(webView)) ScreenMirror.setAvDelay(webView, ms) }
    }


    /** 2.23: true = מילוי (cover the frame, crop overflow); false = התאמה (letterbox). Persisted on the device. */
    @JavascriptInterface fun smFill(on: Boolean) { main.post { if (WebSetup.trusted(webView)) ScreenMirror.setFill(webView, on) } }

    // ---- 2.20: true fullscreen for the mirror page ----
    /** Mirror page asks for fullscreen. True when this is the car WebView (the app then hides its own buttons and
     *  gives the page the whole surface); false on the phone screen / not trusted (page keeps its own exit bar).
     *  Leaving from the car (strip «יציאה», Back) calls window.__aaFsExit() in the page. */
    @JavascriptInterface fun smFullscreen(on: Boolean): Boolean {
        if (!WebSetup.trusted(webView)) return false
        return CarWebRenderer.current?.setPageFullscreen(webView, on) ?: false
    }

    /** 2.40: current Android Auto safe-area insets in CSS px, JSON {top,left,right,bottom,fs} (zeros outside fullscreen / on the phone). */
    @JavascriptInterface fun safeInsets(): String {
        if (!WebSetup.trusted(webView)) return "{"
        val r = CarWebRenderer.current
        return if (r != null && r.owns(webView)) r.safeInsetsJson() else "{\"top\":0,\"left\":0,\"right\":0,\"bottom\":0,\"fs\":false}"
    }

    /** 2.21: is the car screen in true fullscreen right now (e.g. kept from the ⛶ action across a page load)? */
    @JavascriptInterface fun aaFsState(): Boolean {
        if (!WebSetup.trusted(webView)) return false
        return CarWebRenderer.current?.pageFullscreenState(webView) ?: false
    }

    /** Hand a destination to the navigation app (Waze / Google Maps). Car: CarContext.startCarApp; phone: geo: intent. */
    // ---- 2.52: optional Home Front Command alert check (opt-in) for «המקלט הקרוב» ----
    @JavascriptInterface fun orefState(): String = if (WebSetup.trusted(webView)) OrefAlerts.stateJson() else "{}"
    @JavascriptInterface fun orefSetEnabled(on: Boolean) { if (WebSetup.trusted(webView)) { OrefAlerts.init(webView.context); OrefAlerts.setEnabled(on) } }

    private fun callerCar(): androidx.car.app.CarContext? {
        val r = CarWebRenderer.current
        return if (r != null && r.owns(webView)) r.navigationContext else null
    }

    @JavascriptInterface fun navigate(lat: Double, lon: Double, name: String) {
        main.post {
            if (!MediaSupport.isTrusted(webView.url)) return@post
            if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return@post
            // 2.43: always an explicit target (Waze, Google Maps, any other nav app) – never CarHub itself.
            val car = carNav
            runCatching {
                val shelterCar = if (CarNavigation.isShelterPage(webView.url)) callerCar() else null
                if (shelterCar != null) CarNavigation.start(shelterCar, lat, lon, NavTarget.WAZE)
                else if (CarNavigation.isShelterPage(webView.url)) {
                    // Phone: explicit-package intents, Waze first.
                    NavTarget.startOnPhone(webView.context, lat, lon, name.take(80))
                }
                else if (car != null && !PhoneActivity.visible) NavTarget.startOnCar(car, lat, lon, name.take(80))
                else NavTarget.startOnPhone(webView.context, lat, lon, name.take(80))
            }.onFailure { Log.w("CarJsBridge", "navigate failed", it) }
        }
    }

    /** 2.52: «Google Maps» on the shelter screen – always Google Maps, never the default (Waze). */
    @JavascriptInterface fun navigateGoogleMaps(lat: Double, lon: Double) {
        main.post {
            if (!MediaSupport.isTrusted(webView.url)) return@post
            if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return@post
            runCatching {
                val car = callerCar()
                if (car != null) {
                    CarNavigation.start(car, lat, lon, NavTarget.MAPS)
                } else {
                    val r = NavTarget.startGoogleMaps(webView.context, lat, lon) { webView.loadUrl(it) }
                    Diag.log("Nav", "navigateGoogleMaps -> " + r.status + " " + (r.pkg ?: ""))
                }
            }.onFailure { Log.w("CarJsBridge", "navigateGoogleMaps failed", it) }
        }
    }

    // ---- 2.47: Virtual Window screensaver (DreamService) preferences ----
    @JavascriptInterface fun setDreamPrefs(scene: String, showClock: Boolean, autoCycle: Boolean) {
        if (!WebSetup.trusted(webView)) return
        DreamPrefs.save(ctx, scene, showClock, autoCycle)
    }

    @JavascriptInterface fun getDreamPrefs(): String {
        if (!WebSetup.trusted(webView)) return "{}"
        return DreamPrefs.toJson(DreamPrefs.load(ctx))
    }

    companion object {
        const val JS_NAME = "AACar"
        private const val UNTRUSTED = """{"ok":false,"error":"untrusted"}"""
        /** Set by the car screen while Android Auto is connected; used for navigation hand-off. */
        @Volatile var carNav: androidx.car.app.CarContext? = null

        /** Wires a WebView to location pushes + speech events. Returns a detach function. */
        fun attach(ctx: Context, webView: WebView): () -> Unit {
            Speech.init(ctx)
            DistanceTimer.init(ctx)
            Parking.init(ctx)
            webView.addJavascriptInterface(CarJsBridge(webView), JS_NAME)
            val sink: (Location, String) -> Unit = { loc, src ->
                if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(Geo.js(loc, src), null)
            }
            Geo.addSink(sink)
            val dtl: (String) -> Unit = { j ->
                if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript("window.__aaDt&&__aaDt($j)", null)
            }
            DistanceTimer.addListener(dtl)
            val pkl: (String) -> Unit = { j ->
                if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript("window.__aaPk&&__aaPk($j)", null)
            }
            Parking.addListener(pkl)
            val tl: (String, String) -> Unit = { id, ev ->
                if (MediaSupport.isTrusted(webView.url))
                    webView.evaluateJavascript("window.__aaTtsEvent&&__aaTtsEvent(${JSONObject.quote(id)},'$ev')", null)
            }
            main.post { Speech.listeners.add(tl) }
            val np: (String) -> Unit = { j ->
                if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(NowPlaying.js(j), null)
            }
            NowPlaying.addSink(ctx, np)
            val mf: (String) -> Unit = { js ->
                if (MediaSupport.isTrusted(webView.url)) webView.evaluateJavascript(js, null)
            }
            PhoneMedia.addSink(mf)
            Viz.init(ctx)
            val vz: (String) -> Unit = { js ->
                val u = webView.url
                if (MediaSupport.isTrusted(u) && u != null && u.contains("/viz")) webView.evaluateJavascript(js, null)
            }
            Viz.addSink(vz)
            Diag.init(ctx)
            OrefAlerts.attach(webView)
            return {
                OrefAlerts.detach(webView)
                main.post { NativeVideo.release(webView); ScreenMirror.release(webView) }
                Geo.removeSink(sink); NowPlaying.removeSink(np); PhoneMedia.removeSink(mf); Viz.removeSink(vz)
                DistanceTimer.removeListener(dtl)
                Parking.removeListener(pkl)
                main.post { Speech.listeners.remove(tl) }
            }
        }

        private val main = Handler(Looper.getMainLooper())
    }
}
