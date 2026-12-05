package com.shaymark.aawebview

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Audio focus + system MediaSession for the «מהטלפון» tile (/media/) — local files only. YouTube and the other tiles
 * never call these bridges, so their behaviour is unchanged.
 *
 * WHY THIS EXISTS (the "one second then it cuts out" bug): Chromium's WebView takes audio focus itself (AudioFocusDelegate,
 * USAGE_MEDIA, GAIN) the moment a <video>/<audio> element starts, and pauses the element on AUDIOFOCUS_LOSS*. Our v2.8 code ALSO
 * requested focus from the same app with another listener when the page said "playing". Two focus holders in one app kick each
 * other out: whichever asked second made the first receive AUDIOFOCUS_LOSS; Chromium then suspended the element (≈1 s of sound,
 * then silence) and the page's own focus handler paused it too and its watchdog restarted it, which re-triggered the fight:
 * stutter. YouTube (IFrame) never asked for focus from our side, hence it was fine.
 *
 * POLICY NOW
 *  - The page calls mediaPlayingEx(true, video) BEFORE element.play(). We request AUDIOFOCUS_GAIN (USAGE_MEDIA, MUSIC or MOVIE,
 *    delayed gain allowed, no pause-on-duck) synchronously, so other apps (Spotify...) stop first.
 *  - When Chromium then asks for its own focus (page <video> path), our request is pushed out. A LOSS shortly after our
 *    request / the last play signal is that hand-off, not an external app: we ignore it, remember [handedOff], and never
 *    request again (until the player is closed), so we cannot kick Chromium's focus out again. Chromium then owns focus.
 *  - The native ExoPlayer path is different: Chromium is not the renderer. [nativeHold] suppresses the hand-off and we
 *    re-take focus if the empty <video> element still asks for it, so ExoPlayer stays audible.
 *  - If we do hold the focus: LOSS_TRANSIENT -> ignored (never pause), CAN_DUCK -> page lowers volume, GAIN -> restore,
 *    permanent LOSS (a real other player, not a hand-off) -> page pauses politely, no auto-restart.
 *  - A MediaSession is kept active while a track is loaded (metadata, position, transport controls); the car/phone UI and
 *    media buttons route play/pause/next/prev/seek back into the page ('window.__aaMediaCmd').
 */
object PhoneMedia {
    private const val TAG = "PhoneMedia"
    /** A LOSS this soon after our request / last play signal is Chromium's own focus request, not another app. */
    const val HANDOFF_WINDOW_MS = 8000L

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val lock = Any()

    // ---- JS sinks (WebViews that currently show our pages); touched on the main thread only ----
    private val sinks = mutableSetOf<(String) -> Unit>()
    fun addSink(s: (String) -> Unit) = main.post { sinks.add(s) }
    fun removeSink(s: (String) -> Unit) = main.post { sinks.remove(s) }
    private fun emitJs(js: String) = main.post { sinks.toList().forEach { it(js) } }

    fun focusJs(ev: String) =
        "(function(e){if(window.__aaMediaFocus)window.__aaMediaFocus(e);try{window.dispatchEvent(new CustomEvent('mediafocus',{detail:e}))}catch(x){}})('$ev')"
    fun cmdJs(cmd: String) =
        "(function(c){if(window.__aaMediaCmd)window.__aaMediaCmd(c);try{window.dispatchEvent(new CustomEvent('mediacmd',{detail:c}))}catch(x){}})('$cmd')"

    // ---------------- audio focus ----------------
    private var req: AudioFocusRequest? = null
    private var reqAt = 0L
    private var lastPlayAt = 0L
    private var handedOff = false
    private var wantFocus = false
    private var ducked = false
    /** True while [NativeVideo] is the renderer: a LOSS is not Chromium taking over, so we keep / re-take focus. */
    @Volatile var nativeHold = false
        private set
    private var appCtx: Context? = null
    private var lastVideo = false
    private var reassert = 0

    fun setNativeHold(ctx: Context?, on: Boolean) {
        nativeHold = on
        if (ctx != null) appCtx = ctx.applicationContext
        if (on) synchronized(lock) { handedOff = false; reassert = 0 }
    }

    fun focusJson(): JSONObject = synchronized(lock) {
        JSONObject()
            .put("held", req != null)
            .put("want", wantFocus)
            .put("handedOff", handedOff)
            .put("ducked", ducked)
            .put("native", nativeHold)
            .put("reassert", reassert)
    }

    /** Bridge thread. Must run synchronously: the page calls it right before play(). */
    fun playing(ctx: Context, on: Boolean, video: Boolean) {
        val am = ctx.applicationContext.getSystemService(AudioManager::class.java) ?: return
        if (Build.VERSION.SDK_INT < 26) return
        synchronized(lock) {
            if (on) {
                wantFocus = true
                lastVideo = video
                appCtx = ctx.applicationContext
                lastPlayAt = SystemClock.elapsedRealtime()
                // Native player never hands off to Chromium; if a previous <video> had, take focus back.
                if (nativeHold) handedOff = false
                if (handedOff || req != null) return
                val r = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(if (video) AudioAttributes.CONTENT_TYPE_MOVIE else AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setAcceptsDelayedFocusGain(true)
                    .setWillPauseWhenDucked(false)
                    .setOnAudioFocusChangeListener({ ch -> onFocusChange(ch) }, main)
                    .build()
                req = r; reqAt = lastPlayAt
                val res = runCatching { am.requestAudioFocus(r) }.getOrDefault(AudioManager.AUDIOFOCUS_REQUEST_FAILED)
                Log.i(TAG, "focus request -> $res (video=$video)")
                // FAILED is not fatal (Android 15 limits background requests): playback still goes ahead, WebView asks itself.
            } else {
                wantFocus = false
                req?.let { r -> runCatching { am.abandonAudioFocusRequest(r) } }
                req = null; ducked = false
            }
        }
    }

    /** The player was closed: forget the hand-off so the next session starts clean. */
    fun stop(ctx: Context) {
        playing(ctx, false, false)
        synchronized(lock) { handedOff = false }
        main.post { releaseSession() }
    }

    private fun onFocusChange(ch: Int) {
        val now = SystemClock.elapsedRealtime()
        when (ch) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                val own: Boolean
                val takeBack: Boolean
                synchronized(lock) {
                    // Native ExoPlayer is our renderer: Chromium may still request focus (empty <video> in the page).
                    // Steal it back (same app) instead of treating this as a hand-off, which would leave nobody
                    // holding focus and — on some Samsung builds — a silent picture.
                    takeBack = nativeHold && wantFocus && reassert < 5
                    own = !takeBack && wantFocus && now - maxOf(reqAt, lastPlayAt) < HANDOFF_WINDOW_MS
                    req = null; ducked = false
                    if (own) handedOff = true
                    if (takeBack) reassert++
                }
                Log.i(TAG, "AUDIOFOCUS_LOSS own-handoff=$own native-reassert=$takeBack")
                if (takeBack) {
                    appCtx?.let { c -> main.post { playing(c, true, lastVideo) } }
                } else if (!own) {
                    emitJs(focusJs("loss"))                 // another app really took over: pause politely
                }
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> Log.i(TAG, "LOSS_TRANSIENT ignored (no pause)")
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> { synchronized(lock) { ducked = true }; emitJs(focusJs("duck")) }
            AudioManager.AUDIOFOCUS_GAIN -> { val d = synchronized(lock) { ducked.also { ducked = false } }; emitJs(focusJs(if (d) "unduck" else "gain")) }
        }
    }

    // ---------------- MediaSession ----------------
    private var session: MediaSession? = null
    private var artKey: String? = null
    private var art: Bitmap? = null

    private fun ensureSession(ctx: Context): MediaSession {
        session?.let { return it }
        val app = ctx.applicationContext
        val s = MediaSession(app, "BioBeatPhoneMedia")
        @Suppress("DEPRECATION")
        s.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
        s.setPlaybackToLocal(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        runCatching {
            val pi = PendingIntent.getActivity(app, 7, Intent(app, PhoneActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            s.setSessionActivity(pi)
        }
        s.setCallback(object : MediaSession.Callback() {
            override fun onPlay() { emitJs(cmdJs("play")) }
            override fun onPause() { emitJs(cmdJs("pause")) }
            override fun onStop() { emitJs(cmdJs("stop")) }
            override fun onSkipToNext() { emitJs(cmdJs("next")) }
            override fun onSkipToPrevious() { emitJs(cmdJs("prev")) }
            override fun onFastForward() { emitJs(cmdJs("seekby:10")) }
            override fun onRewind() { emitJs(cmdJs("seekby:-10")) }
            override fun onSeekTo(pos: Long) { emitJs(cmdJs("seek:" + (pos / 1000.0))) }
        }, main)
        session = s
        return s
    }

    private fun releaseSession() {
        session?.let { runCatching { it.isActive = false; it.release() } }
        session = null; artKey = null; art = null
    }

    /**
     * json: {title, artist, album, durationMs, posMs, state:"playing"|"paused"|"buffering"|"stopped",
     *        type:"audio"|"video", id, hasPrev, hasNext}
     */
    fun update(ctx: Context, json: String) {
        val j = runCatching { JSONObject(json) }.getOrNull() ?: return
        main.post {
            runCatching {
                val state = j.optString("state", "paused")
                if (state == "stopped") { releaseSession(); return@post }
                val s = ensureSession(ctx)
                val video = j.optString("type") == "video"
                val id = j.optString("id")
                val key = j.optString("type") + id
                val md = MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, j.optString("title"))
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, j.optString("artist"))
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, j.optString("album"))
                val dur = j.optLong("durationMs", 0)
                if (dur > 0) md.putLong(MediaMetadata.METADATA_KEY_DURATION, dur)
                if (key == artKey && art != null) md.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
                s.setMetadata(md.build())
                if (key != artKey) {
                    artKey = key; art = null
                    val num = id.toLongOrNull()
                    if (num != null) io.execute {
                        val b = MediaLibrary.artwork(ctx.applicationContext, video, num)
                        main.post {
                            if (b != null && artKey == key && session === s) {
                                art = b
                                runCatching { s.setMetadata(MediaMetadata.Builder(s.controller.metadata ?: md.build())
                                    .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, b).build()) }
                            }
                        }
                    }
                }
                var actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                    PlaybackState.ACTION_STOP or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND
                if (j.optBoolean("hasNext")) actions = actions or PlaybackState.ACTION_SKIP_TO_NEXT
                if (j.optBoolean("hasPrev")) actions = actions or PlaybackState.ACTION_SKIP_TO_PREVIOUS
                val st = when (state) {
                    "playing" -> PlaybackState.STATE_PLAYING
                    "buffering" -> PlaybackState.STATE_BUFFERING
                    else -> PlaybackState.STATE_PAUSED
                }
                s.setPlaybackState(PlaybackState.Builder().setActions(actions)
                    .setState(st, j.optLong("posMs", 0), if (st == PlaybackState.STATE_PLAYING) 1f else 0f, SystemClock.elapsedRealtime()).build())
                if (!s.isActive) s.isActive = true
            }.onFailure { Log.w(TAG, "session update failed", it) }
        }
    }
}
