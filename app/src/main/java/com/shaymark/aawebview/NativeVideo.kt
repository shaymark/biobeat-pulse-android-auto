package com.shaymark.aawebview

import android.graphics.Color
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONObject

/**
 * Native player for phone videos the WebView's <video> cannot decode (Samsung camera HEVC / HDR10+ / 10-bit / 4K-8K).
 * Media3 ExoPlayer uses the phone's own hardware decoder (the same one the Gallery uses), and draws into a
 * TextureView laid over the page's video box. The page (hub /media/) keeps all UI and controls; it drives this
 * player through the bridge (nvOpen / nvCmd / nvRect / nvState) as if it were a <video> element.
 *
 * Threading: everything here runs on the main thread (ExoPlayer's application looper). [stateJson] is read from
 * the JavaBridge thread and only touches a @Volatile snapshot.
 */
object NativeVideo {
    private const val TAG = "nv"
    private val main = Handler(Looper.getMainLooper())

    private var player: ExoPlayer? = null
    private var host: WebView? = null
    private var box: FrameLayout? = null
    private var tv: TextureView? = null
    private var vw = 0; private var vh = 0; private var par = 1f
    private var lastRect: IntArray? = null
    @Volatile private var snap: String = """{"st":"idle"}"""
    private var openId = ""
    @Volatile private var decoderName = ""
    private var seekSeq = 0
    @Volatile private var seekDone = 0

    private val tick = object : Runnable {
        override fun run() { publish(); if (player != null) main.postDelayed(this, 250) }
    }

    fun stateJson(): String = snap

    /** Open video [id] (MediaStore) for the page in [web]. Main thread. */
    fun open(web: WebView, id: Long, startMs: Long, play: Boolean) {
        stop("reopen")
        val ctx = web.context.applicationContext
        Diag.init(ctx)
        val p = ExoPlayer.Builder(ctx).build()
        // Audio focus is handled by PhoneMedia (the page calls mediaPlayingEx before play), same as for <video>.
        p.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), false)
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) { Diag.log(TAG, "state=" + stName(state)); publish() }
            override fun onIsPlayingChanged(isPlaying: Boolean) { publish() }
            override fun onPlayerError(error: PlaybackException) {
                Diag.log(TAG, "ERROR ${error.errorCodeName}: ${error.message} cause=${error.cause?.javaClass?.simpleName}: ${error.cause?.message}")
                publish()
            }
            override fun onVideoSizeChanged(videoSize: VideoSize) {
                vw = videoSize.width; vh = videoSize.height; par = videoSize.pixelWidthHeightRatio
                Diag.log(TAG, "video size ${vw}x$vh par=$par rot=${videoSize.unappliedRotationDegrees}")
                layoutTexture(); publish()
            }
            override fun onRenderedFirstFrame() { Diag.log(TAG, "first frame rendered") }
            override fun onPositionDiscontinuity(o: Player.PositionInfo, n: Player.PositionInfo, reason: Int) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) { seekDone = seekSeq; publish() }
            }
        })
        p.addAnalyticsListener(object : androidx.media3.exoplayer.analytics.AnalyticsListener {
            override fun onVideoDecoderInitialized(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) {
                this@NativeVideo.decoderName = decoderName; Diag.log(TAG, "decoder $decoderName")
            }
            override fun onVideoInputFormatChanged(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, format: androidx.media3.common.Format, decoderReuseEvaluation: androidx.media3.exoplayer.DecoderReuseEvaluation?) {
                Diag.log(TAG, "format ${format.sampleMimeType} ${format.codecs} ${format.width}x${format.height} ${format.frameRate}fps color=${format.colorInfo}")
            }
        })
        player = p; host = web; decoderName = ""; openId = id.toString(); vw = 0; vh = 0
        attachView(web)
        p.setVideoTextureView(tv)
        p.setMediaItem(MediaItem.fromUri(MediaLibrary.videoUri(id)), startMs.coerceAtLeast(0))
        p.playWhenReady = play
        p.prepare()
        Diag.log(TAG, "open id=$id start=${startMs}ms play=$play")
        main.removeCallbacks(tick); main.post(tick)
    }

    fun cmd(c: String, arg: Long) {
        val p = player ?: return
        when (c) {
            "play" -> { if (p.playbackState == Player.STATE_ENDED) p.seekTo(0); if (p.playbackState == Player.STATE_IDLE) p.prepare(); p.play() }
            "pause" -> p.pause()
            "seek" -> { seekSeq++; p.seekTo(arg.coerceAtLeast(0)) }
            "vol" -> p.volume = (arg / 100f).coerceIn(0f, 1f)
            "stop" -> { stop("page"); return }
        }
        publish()
    }

    /** Place the video over the page's box. CSS px * dpr; clip = visible vertical band (below the fixed top bar). */
    fun rect(web: WebView, x: Float, y: Float, w: Float, h: Float, clipTop: Float, clipBottom: Float, dpr: Float, visible: Boolean) {
        if (host !== web || player == null) return
        val b = box ?: return
        if (!visible || w < 4 || h < 4 || clipBottom <= clipTop) { if (b.visibility != View.GONE) b.visibility = View.GONE; lastRect = null; return }
        val L = (web.left + x * dpr).toInt(); val T = (web.top + y * dpr).toInt()
        val W = (w * dpr).toInt(); val H = (h * dpr).toInt()
        val ct = ((clipTop - y) * dpr).toInt().coerceIn(0, H); val cb = ((clipBottom - y) * dpr).toInt().coerceIn(0, H)
        val key = intArrayOf(L, T, W, H, ct, cb)
        if (b.visibility != View.VISIBLE) b.visibility = View.VISIBLE
        if (lastRect?.contentEquals(key) == true) return
        lastRect = key
        val lp = (b.layoutParams as? FrameLayout.LayoutParams) ?: FrameLayout.LayoutParams(W, H)
        lp.width = W; lp.height = H; lp.leftMargin = L; lp.topMargin = T; lp.gravity = Gravity.TOP or Gravity.START
        b.layoutParams = lp
        b.clipBounds = Rect(0, ct, W, cb)
        layoutTexture()
    }

    private fun attachView(web: WebView) {
        val parent = web.parent as? FrameLayout ?: run { Diag.log(TAG, "no FrameLayout host: ${web.parent?.javaClass?.simpleName}"); return }
        val b = FrameLayout(web.context).apply { setBackgroundColor(Color.BLACK); visibility = View.GONE; isClickable = false; isFocusable = false }
        val t = TextureView(web.context)
        b.addView(t, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        parent.addView(b, FrameLayout.LayoutParams(2, 2).apply { gravity = Gravity.TOP or Gravity.START })
        box = b; tv = t; lastRect = null
    }

    /** Letterbox the texture inside the box (TextureView stretches its content to its own size). */
    private fun layoutTexture() {
        val b = box ?: return; val t = tv ?: return
        val bw = (b.layoutParams?.width ?: 0); val bh = (b.layoutParams?.height ?: 0)
        if (bw <= 2 || bh <= 2 || vw <= 0 || vh <= 0) return
        val ar = vw * par / vh
        var w = bw; var h = (bw / ar).toInt()
        if (h > bh) { h = bh; w = (bh * ar).toInt() }
        val lp = t.layoutParams as FrameLayout.LayoutParams
        if (lp.width != w || lp.height != h) { lp.width = w; lp.height = h; lp.gravity = Gravity.CENTER; t.layoutParams = lp }
    }

    private fun publish() {
        val p = player
        if (p == null) { snap = """{"st":"idle"}"""; return }
        val o = JSONObject()
            .put("id", openId)
            .put("st", stName(p.playbackState))
            .put("playing", p.isPlaying).put("pwr", p.playWhenReady)
            .put("pos", p.currentPosition).put("dur", if (p.duration == C.TIME_UNSET) -1 else p.duration)
            .put("w", vw).put("h", vh).put("seekDone", seekDone)
        p.playerError?.let { o.put("st", "error").put("err", it.errorCodeName).put("msg", it.message ?: "") }
        p.videoFormat?.let { f -> o.put("codec", f.codecs ?: f.sampleMimeType ?: "") }
        o.put("decoder", decoderName)
        snap = o.toString()
    }

    fun stop(why: String) {
        val p = player ?: return
        Diag.log(TAG, "stop ($why)")
        main.removeCallbacks(tick)
        runCatching { p.clearVideoTextureView(tv); p.release() }
        player = null
        box?.let { b -> (b.parent as? FrameLayout)?.removeView(b) }
        box = null; tv = null; host = null; lastRect = null
        snap = """{"st":"idle"}"""
    }

    /** The WebView is going away (activity / car screen stopped). */
    fun release(web: WebView) { if (host === web) stop("host gone") }

    private fun stName(s: Int) = when (s) {
        Player.STATE_IDLE -> "idle"; Player.STATE_BUFFERING -> "buffering"; Player.STATE_READY -> "ready"; Player.STATE_ENDED -> "ended"; else -> "?"
    }
}
