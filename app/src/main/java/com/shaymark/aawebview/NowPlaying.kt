package com.shaymark.aawebview

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/**
 * Now playing for the hub's karaoke page.
 *
 * Reading other apps' media sessions (Spotify, YouTube Music, any player) needs
 * MediaSessionManager.getActiveSessions, which Android only allows to an enabled
 * notification listener. [MediaListener] is that listener; it does nothing with notifications.
 *
 * Pushed to the page as window.__aaNowPlaying(f) + a 'nowplaying' event, like carlocation.
 * f = { perm, active, pkg, title, artist, album, durationMs, positionMs, speed, state,
 *       sampleRt, nowRt }  (sampleRt/nowRt are SystemClock.elapsedRealtime, so the page can
 * extrapolate: position at push = positionMs + (nowRt - sampleRt) * speed).
 */
object NowPlaying {
    private const val TAG = "NowPlaying"
    private val main = Handler(Looper.getMainLooper())
    private val sinks = mutableListOf<(String) -> Unit>()
    private var app: Context? = null
    private var msm: MediaSessionManager? = null
    private var listening = false
    private val controllers = mutableMapOf<MediaSession_Token, Pair<MediaController, MediaController.Callback>>()
    private var lastJson: String? = null
    private var tickOn = false

    fun granted(ctx: Context): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName)

    fun openSettings(c: Context) {
        val ctx = c.applicationContext
        val cn = ComponentName(ctx, MediaListener::class.java).flattenToString()
        val detail = Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS")
            .putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", cn)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val list = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(detail) }.onFailure {
            runCatching { ctx.startActivity(list) }.onFailure { e -> Log.w(TAG, "open settings failed", e) }
        }
    }

    fun addSink(ctx: Context, s: (String) -> Unit) = main.post {
        app = ctx.applicationContext
        sinks.add(s)
        ensureListening()
        s(current())
        ensureTick()
    }

    fun removeSink(s: (String) -> Unit) = main.post {
        sinks.remove(s)
        if (sinks.isEmpty()) stopListening()
    }

    /** Called when the listener connects or the page asks again (e.g. after returning from settings). */
    fun refresh() = main.post { ensureListening(); scan(); push(force = true) }

    /** Safe from any thread (JS bridge): last computed state. */
    fun currentJson(): String = latest
    @Volatile private var latest: String = "{\"perm\":false,\"active\":false}"

    fun transport(cmd: String) = main.post {
        val c = pick() ?: return@post
        val t = c.transportControls
        when (cmd) {
            "play" -> t.play(); "pause" -> t.pause()
            "toggle" -> if (c.playbackState?.state == PlaybackState.STATE_PLAYING) t.pause() else t.play()
            "next" -> t.skipToNext(); "prev" -> t.skipToPrevious()
        }
    }

    private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list ->
        main.post { sync(list ?: emptyList()); push(force = true) }
    }

    private fun ensureListening() {
        val ctx = app ?: return
        if (listening || sinks.isEmpty()) return
        if (!granted(ctx)) return
        try {
            val m = ctx.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
            val cn = ComponentName(ctx, MediaListener::class.java)
            m.addOnActiveSessionsChangedListener(sessionsListener, cn, main)
            msm = m; listening = true
            sync(m.getActiveSessions(cn))
        } catch (e: SecurityException) {
            Log.w(TAG, "no session access yet", e)
        } catch (e: Throwable) {
            Log.w(TAG, "listen failed", e)
        }
    }

    private fun stopListening() {
        runCatching { msm?.removeOnActiveSessionsChangedListener(sessionsListener) }
        controllers.values.forEach { (c, cb) -> runCatching { c.unregisterCallback(cb) } }
        controllers.clear(); listening = false; msm = null
    }

    private fun scan() {
        val ctx = app ?: return
        val m = msm ?: return
        runCatching { sync(m.getActiveSessions(ComponentName(ctx, MediaListener::class.java))) }
    }

    private fun sync(list: List<MediaController>) {
        val keep = list.map { it.sessionToken }.toSet()
        controllers.keys.filter { it !in keep }.forEach { k ->
            controllers.remove(k)?.let { (c, cb) -> runCatching { c.unregisterCallback(cb) } }
        }
        for (c in list) {
            if (controllers.containsKey(c.sessionToken)) continue
            val cb = object : MediaController.Callback() {
                override fun onMetadataChanged(metadata: MediaMetadata?) { push(force = true) }
                override fun onPlaybackStateChanged(state: PlaybackState?) { push(force = true); ensureTick() }
                override fun onSessionDestroyed() { scan(); push(force = true) }
            }
            runCatching { c.registerCallback(cb, main) }
            controllers[c.sessionToken] = c to cb
        }
    }

    /** Prefer a playing session; then buffering; then the first (most recent) one with metadata. */
    private fun pick(): MediaController? {
        val all = controllers.values.map { it.first }
        return all.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
            ?: all.firstOrNull { it.playbackState?.state == PlaybackState.STATE_BUFFERING }
            ?: all.firstOrNull { it.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) != null }
            ?: all.firstOrNull()
    }

    private fun current(): String {
        val j = build(); latest = j; return j
    }

    private fun build(): String {
        val o = JSONObject()
        val ctx = app
        val perm = ctx != null && granted(ctx)
        o.put("perm", perm)
        val c = if (perm) pick() else null
        o.put("nowRt", SystemClock.elapsedRealtime())
        if (c == null) { o.put("active", false); return o.toString() }
        val md = c.metadata
        val ps = c.playbackState
        o.put("active", md != null)
        o.put("pkg", c.packageName)
        md?.let {
            o.put("title", it.getString(MediaMetadata.METADATA_KEY_TITLE) ?: it.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE) ?: "")
            o.put("artist", it.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: it.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: "")
            o.put("album", it.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: "")
            o.put("durationMs", it.getLong(MediaMetadata.METADATA_KEY_DURATION))
        }
        val st = when (ps?.state) {
            PlaybackState.STATE_PLAYING -> "playing"
            PlaybackState.STATE_PAUSED -> "paused"
            PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING -> "buffering"
            PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING -> "seeking"
            null -> "none"
            else -> "stopped"
        }
        o.put("state", st)
        if (ps != null) {
            o.put("positionMs", ps.position)
            o.put("speed", if (ps.state == PlaybackState.STATE_PLAYING) ps.playbackSpeed.toDouble() else 0.0)
            o.put("sampleRt", ps.lastPositionUpdateTime)
        }
        return o.toString()
    }

    private fun push(force: Boolean) {
        if (sinks.isEmpty()) return
        val j = current()
        // Strip nowRt for the change check so an idle paused state isn't re-sent every second.
        val key = j.replace(Regex("\"nowRt\":\\d+"), "")
        if (!force && key == lastJson) return
        lastJson = key
        sinks.toList().forEach { runCatching { it(j) } }
    }

    private fun ensureTick() {
        if (tickOn || sinks.isEmpty()) return
        tickOn = true
        main.postDelayed(tick, 1000)
    }

    private var idleTicks = 0
    private val tick = object : Runnable {
        override fun run() {
            if (sinks.isEmpty()) { tickOn = false; return }
            val ctx = app
            if (!listening && ctx != null && granted(ctx)) { ensureListening(); push(force = true) }
            val playing = pick()?.playbackState?.state == PlaybackState.STATE_PLAYING
            if (playing) push(force = true)
            else if (++idleTicks % 3 == 0) push(force = false)  // permission / session changes
            main.postDelayed(this, 1000)
        }
    }

    fun js(j: String): String =
        "(function(f){window.__nowPlaying=f;if(window.__aaNowPlaying)window.__aaNowPlaying(f);" +
            "try{window.dispatchEvent(new CustomEvent('nowplaying',{detail:f}))}catch(e){}})($j)"

    /** Enabled by the user in "Notification access"; only used to unlock getActiveSessions. */
    class MediaListener : NotificationListenerService() {
        override fun onListenerConnected() { refresh() }
        override fun onListenerDisconnected() { main.post { stopListening(); push(force = true) } }
    }
}

private typealias MediaSession_Token = android.media.session.MediaSession.Token
