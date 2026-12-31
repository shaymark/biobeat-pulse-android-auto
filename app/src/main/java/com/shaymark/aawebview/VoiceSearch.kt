package com.shaymark.aawebview

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import org.json.JSONObject

/**
 * 2.51 voice search (YouTube tile + home screen). Bridge (window.AACar):
 *   voiceStatus() -> {"ok":bool,"available":bool,"mic":bool,"phone":bool,"ver":..}
 *   voiceStart(prompt)  – starts listening (he-IL, then en-US once). Events are pushed to the page:
 *        window.__aaVoice(r) and the 'aavoice' event, r.state = listening | partial | result | error | cancelled
 *        error codes: permission | unavailable | nomatch | network | busy | audio | failed
 *   voiceStop()   – stop listening and keep what was heard
 *   voiceCancel() – abort, no result
 * If RECORD_AUDIO is missing, the phone's permission dialog is requested (MicClip.requestAccess: from the car the
 * phone screen is brought up) and the page gets error "permission".
 * While the app is only on the car screen a microphone foreground service keeps the mic usable (as in MicClip).
 */
object VoiceSearch {
    private const val TAG = "voice"
    private val main = Handler(Looper.getMainLooper())
    private var rec: SpeechRecognizer? = null
    private var emit: ((String) -> Unit)? = null
    private var langs = VoiceSearchCore.languages()
    private var langIdx = 0
    private var session = 0
    private var active = false
    private var startedService = false
    private var appCtx: Context? = null
    private var lastPartial = ""

    private fun available(ctx: Context) = runCatching { SpeechRecognizer.isRecognitionAvailable(ctx) }.getOrDefault(false)

    fun statusJson(ctx: Context): String = JSONObject()
        .put("ok", true)
        .put("available", available(ctx))
        .put("mic", MicClip.granted(ctx))
        .put("phone", PhoneActivity.visible)
        .put("ver", BuildConfig.VERSION_NAME)
        .toString()

    fun start(ctx: Context, sink: (String) -> Unit) {
        val app = ctx.applicationContext
        appCtx = app
        Diag.init(app)
        main.post {
            if (active) cancelInternal(false)
            emit = sink
            if (!available(app)) { Diag.log(TAG, "no recognition service"); send(VoiceSearchCore.event("error", mapOf("error" to "unavailable"))); return@post }
            if (!MicClip.granted(app)) {
                Diag.log(TAG, "mic permission missing -> asking")
                MicClip.requestAccess(app, "כדי לחפש בקול: פתחו את Car Hub בטלפון ואשרו גישה למיקרופון")
                send(VoiceSearchCore.event("error", mapOf("error" to "permission")))
                return@post
            }
            active = true
            langs = VoiceSearchCore.languages(); langIdx = 0; lastPartial = ""
            session++
            ensureMicService(app)
            listen(app)
        }
    }

    fun stop() { main.post { runCatching { rec?.stopListening() } } }

    fun cancel() { main.post { if (active) { cancelInternal(true) } } }

    private fun cancelInternal(notify: Boolean) {
        session++
        active = false
        runCatching { rec?.cancel() }
        destroyRec()
        releaseMicService()
        if (notify) send(VoiceSearchCore.event("cancelled"))
    }

    private fun destroyRec() { runCatching { rec?.destroy() }; rec = null }

    private fun ensureMicService(app: Context) {
        if (!PhoneActivity.visible && !MediaSupport.CaptureService.running) {
            startedService = MediaSupport.CaptureService.start(app)
        }
    }

    private fun releaseMicService() {
        if (startedService) { startedService = false; appCtx?.let { MediaSupport.CaptureService.stop(it) } }
    }

    private fun send(json: String) { emit?.invoke(json) }

    private fun listen(app: Context) {
        destroyRec()
        val lang = langs[langIdx]
        val my = session
        val r = try { SpeechRecognizer.createSpeechRecognizer(app) } catch (e: Throwable) {
            Diag.log(TAG, "create failed ${e.javaClass.simpleName}"); finish(VoiceSearchCore.event("error", mapOf("error" to "unavailable"))); return
        }
        rec = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { if (my == session) send(VoiceSearchCore.event("listening", mapOf("lang" to lang))) }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {
                if (my != session) return
                val t = VoiceSearchCore.clean(partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
                if (t.isNotEmpty()) { lastPartial = t; send(VoiceSearchCore.event("partial", mapOf("text" to t))) }
            }
            override fun onResults(results: Bundle?) {
                if (my != session) return
                val t = VoiceSearchCore.clean(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
                if (t.isNotEmpty()) { Diag.log(TAG, "result lang=$lang"); finish(VoiceSearchCore.event("result", mapOf("text" to t, "lang" to lang))); return }
                onError(VoiceSearchCore.ERROR_NO_MATCH)
            }
            override fun onError(error: Int) {
                if (my != session) return
                Diag.log(TAG, "error $error lang=$lang")
                if (VoiceSearchCore.tryNextLanguage(lang, error) && langIdx + 1 < langs.size) {
                    langIdx++
                    main.postDelayed({ if (my == session && active) listen(app) }, 250)
                    return
                }
                if (lastPartial.isNotEmpty() && (error == VoiceSearchCore.ERROR_NO_MATCH || error == VoiceSearchCore.ERROR_SPEECH_TIMEOUT)) {
                    finish(VoiceSearchCore.event("result", mapOf("text" to lastPartial, "lang" to lang))); return
                }
                finish(VoiceSearchCore.event("error", mapOf("error" to VoiceSearchCore.errorCode(error), "code" to error)))
            }
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.packageName)
        try { r.startListening(i) } catch (e: Throwable) {
            Log.w(TAG, "startListening failed", e)
            finish(VoiceSearchCore.event("error", mapOf("error" to "failed")))
        }
        // Safety: never leave the mic open forever.
        main.postDelayed({ if (my == session && active) { Diag.log(TAG, "timeout"); if (lastPartial.isNotEmpty()) finish(VoiceSearchCore.event("result", mapOf("text" to lastPartial, "lang" to lang))) else finish(VoiceSearchCore.event("error", mapOf("error" to "nomatch"))) } }, 20_000)
    }

    private fun finish(json: String) {
        session++
        active = false
        destroyRec()
        releaseMicService()
        send(json)
    }
}
