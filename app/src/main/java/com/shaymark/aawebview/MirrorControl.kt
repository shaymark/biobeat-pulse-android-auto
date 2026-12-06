package com.shaymark.aawebview

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.media.AudioManager
import android.net.Uri
import android.os.SystemClock
import android.provider.Settings
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * «שליטה מהרכב» for the screen-mirror tile (2.19): taps / drags on the mirrored picture in the car become touches on
 * the phone, plus Back / Home / Recents / Notifications buttons.
 *
 * Android only lets an app touch other apps through an AccessibilityService the user turns on by hand
 * (Settings > Accessibility > Car Hub – שליטה מהרכב). The service is deliberately minimal:
 *  - canRetrieveWindowContent=false and no event types: it never reads what is on the screen;
 *  - it only performs gestures handed to it by [ScreenMirror] while a mirror is live, not paused (speed lock) and
 *    requested by our own hub page in the car.
 *
 * Sound: while Android Auto is connected the phone's own audio (YouTube, Spotify, any app) already plays through the
 * car speakers, so nothing is re-captured (that would only double the audio). [audio] gives the car screen volume /
 * mute / play-pause buttons for the phone's media stream.
 */
object MirrorControl {
    private const val TAG = "mirrorctl"

    /** The connected service, or null when the user has not enabled it (or Android unbound it). */
    @Volatile var service: Svc? = null
        private set

    fun enabled(): Boolean = service != null

    /** Opens the phone's accessibility settings (the system dialog cannot be shown on the car screen). */
    fun openSettings(c: Context) {
        val ctx = c.applicationContext
        val cn = ComponentName(ctx, Svc::class.java).flattenToString()
        // Android 13+ detail page for our service, else the accessibility list.
        val detail = Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS")
            .putExtra(Intent.EXTRA_COMPONENT_NAME, cn)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val list = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(detail) }.onFailure {
            runCatching { ctx.startActivity(list) }.onFailure { e -> Diag.log(TAG, "open settings failed: ${e.message}") }
        }
    }

    /** App info page: on Android 13+ a sideloaded app needs ⋮ > «Allow restricted settings» before the switch works. */
    fun openAppInfo(c: Context) {
        val ctx = c.applicationContext
        runCatching {
            ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { Diag.log(TAG, "open app info failed: ${it.message}") }
    }

    /** One finger stroke along [pts] (screen px pairs) for [ms]. Returns false when the service is off or refused. */
    fun stroke(pts: FloatArray, ms: Long): Boolean {
        val s = service ?: return false
        if (pts.size < 2) return false
        val p = Path().apply {
            moveTo(pts[0], pts[1])
            var i = 2
            while (i + 1 < pts.size) { lineTo(pts[i], pts[i + 1]); i += 2 }
        }
        return runCatching {
            val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0, ms.coerceIn(1, 3000))).build()
            s.dispatchGesture(g, null, null)
        }.getOrElse { Diag.log(TAG, "gesture failed: ${it.message}"); false }
    }

    /** back | home | recents | notifications */
    fun key(k: String): Boolean {
        val s = service ?: return false
        val a = when (k) {
            "back" -> AccessibilityService.GLOBAL_ACTION_BACK
            "home" -> AccessibilityService.GLOBAL_ACTION_HOME
            "recents" -> AccessibilityService.GLOBAL_ACTION_RECENTS
            "notifications" -> AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS
            else -> return false
        }
        return runCatching { s.performGlobalAction(a) }.getOrDefault(false)
    }

    // ---------------- sound (phone media stream) ----------------

    /** up | down | mute | playpause. Works without the accessibility service. */
    fun audio(c: Context, cmd: String) {
        val am = c.applicationContext.getSystemService(AudioManager::class.java) ?: return
        runCatching {
            when (cmd) {
                "up" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, 0)
                "down" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, 0)
                "mute" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, 0)
                "playpause" -> {
                    val t = SystemClock.uptimeMillis()
                    am.dispatchMediaKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0))
                    am.dispatchMediaKeyEvent(KeyEvent(t, t + 20, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0))
                }
            }
        }.onFailure { Diag.log(TAG, "audio $cmd failed: ${it.message}") }
    }

    /** ,"vol":n,"volMax":n,"muted":b for the state JSON. */
    fun audioJson(c: Context?): String {
        val am = c?.getSystemService(AudioManager::class.java) ?: return ""
        return runCatching {
            val v = am.getStreamVolume(AudioManager.STREAM_MUSIC); val m = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val muted = am.isStreamMute(AudioManager.STREAM_MUSIC)
            ",\"vol\":$v,\"volMax\":$m,\"muted\":$muted"
        }.getOrDefault("")
    }

    /** The accessibility service itself: holds no state, reads nothing, only performs gestures for [MirrorControl]. */
    class Svc : AccessibilityService() {
        override fun onServiceConnected() { super.onServiceConnected(); service = this; Diag.init(applicationContext); Diag.log(TAG, "control service on") }
        override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
        override fun onInterrupt() {}
        override fun onUnbind(intent: Intent?): Boolean { if (service === this) service = null; Diag.log(TAG, "control service off"); return super.onUnbind(intent) }
        override fun onDestroy() { if (service === this) service = null; super.onDestroy() }
    }
}
