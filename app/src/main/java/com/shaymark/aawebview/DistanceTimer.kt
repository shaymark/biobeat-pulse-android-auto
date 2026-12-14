package com.shaymark.aawebview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.ServiceCompat
import org.json.JSONObject

/**
 * 2.31/2.32 «טיימר מרחק»: set a distance, it counts down by GPS while driving and alerts at 0.
 * State machine: [DistanceTimerCore] (tested). Fixes arrive from TWO sources into the same core:
 *  - the shared Geo pipeline (phone GPS + car GPS; works on the car screen, which is where 2.31 froze), and
 *  - [Svc], a location foreground service (keeps counting with the screen off / app in the background).
 * 2.32 fix: every start re-arms both sources and clears the anchor; a watchdog in dtState() re-arms them if the
 * service was refused or died; reset / pause stop cleanly. State is persisted in SharedPreferences "dtimer".
 */
object DistanceTimer {
    private const val TAG = "DistTimer"
    private const val CH_RUN = "dist_run"
    private const val CH_ALERT = "dist_alert2"
    private const val N_RUN = 31
    private const val N_DONE = 32
    const val EXTRA_ASK = "askLoc"
    private val main = Handler(Looper.getMainLooper())
    private lateinit var app: Context
    private var loaded = false
    private val core = DistanceTimerCore()
    private val lock = Any()

    @Volatile var lastFixAt = 0L; private set
    @Volatile var gpsAcc = -1.0; private set
    @Volatile private var lastEnsure = 0L
    private var lastShownTenths = -1L

    val targetM get() = core.targetM
    val traveledM get() = core.traveledM
    val running get() = core.running
    val done get() = core.done
    val remainingM get() = core.remainingM
    val active get() = core.active
    @Volatile var doneAt = 0L; private set

    private fun prefs() = app.getSharedPreferences("dtimer", Context.MODE_PRIVATE)

    // 2.32: state is PUSHED into every attached WebView (phone screen and car screen) as window.__aaDt(state), on every change
    // and once a second while a timer is active, so a page whose own timers are throttled / was started on the other screen still updates.
    private val listeners = mutableSetOf<(String) -> Unit>()
    private var ticking = false
    private val tick: Runnable = object : Runnable {
        override fun run() {
            if (listeners.isEmpty() || !loaded) { ticking = false; return }
            notifyState()
            if (core.active) main.postDelayed(this, 1000) else ticking = false
        }
    }
    fun addListener(l: (String) -> Unit) = main.post {
        listeners.add(l)
        if (loaded) { runCatching { l(stateJson()) }; if (core.active && !ticking) { ticking = true; main.postDelayed(tick, 1000) } }
    }
    fun removeListener(l: (String) -> Unit) = main.post { listeners.remove(l) }
    private fun notifyState() = main.post {
        if (listeners.isEmpty() || !loaded) return@post
        val j = stateJson()
        listeners.toList().forEach { runCatching { it(j) } }
        if (core.active && !ticking) { ticking = true; main.postDelayed(tick, 1000) }
    }

    private val geoSink: (Location, String) -> Unit = { loc, _ -> if (core.running) onFix(app, loc) }

    /** Loads the saved state once and, if it was counting, re-arms the location sources. */
    fun init(ctx: Context) {
        if (loaded) return
        app = ctx.applicationContext; loaded = true
        val p = prefs()
        synchronized(lock) {
            core.restore(p.getFloat("target", 0f).toDouble(), p.getFloat("traveled", 0f).toDouble(),
                p.getBoolean("running", false), p.getBoolean("done", false))
            doneAt = p.getLong("doneAt", 0L)
        }
        if (core.running) arm()
    }

    private fun save() = prefs().edit().putFloat("target", core.targetM.toFloat()).putFloat("traveled", core.traveledM.toFloat())
        .putBoolean("running", core.running).putBoolean("done", core.done).putLong("doneAt", doneAt).apply()

    fun permsOk(ctx: Context) = Geo.granted(ctx)
    fun notifOk(ctx: Context) = Build.VERSION.SDK_INT < 33 || MediaSupport.has(ctx, Manifest.permission.POST_NOTIFICATIONS)

    /** (Re)registers every location source. Safe to call any number of times. */
    private fun arm() {
        if (!permsOk(app)) return
        lastEnsure = System.currentTimeMillis()
        Geo.start(app)
        Geo.addSink(geoSink)
        Svc.start(app)
    }

    private fun disarm() {
        Geo.removeSink(geoSink)
        Svc.stop(app)
    }

    /** Called when the phone screen comes back (e.g. after the permission dialog). */
    fun kick(ctx: Context) { init(ctx); if (core.running) arm() }

    /** km > 0: new countdown from km. km <= 0: resume the paused one (or restart a finished one). */
    fun start(ctx: Context, km: Double): String {
        init(ctx)
        synchronized(lock) {
            val ok = core.start(km)
            if (km > 0 || ok) { doneAt = 0L; lastShownTenths = -1L; cancel(N_DONE) }
            save()
        }
        if (core.running) {
            if (!permsOk(app) || !notifOk(app)) askPermissions()
            arm()
        }
        notifyState()
        return stateJson()
    }

    fun pause(): String {
        if (!loaded) return "{}"
        synchronized(lock) { core.pause(); save() }
        disarm(); notifyState(); return stateJson()
    }

    fun reset(): String {
        if (!loaded) return "{}"
        synchronized(lock) { core.reset(); doneAt = 0L; lastShownTenths = -1L; save() }
        disarm(); cancel(N_DONE); cancel(N_RUN); notifyState(); return stateJson()
    }

    fun stateJson(): String {
        if (!loaded) return "{}"
        ensure()
        val o = JSONObject()
        o.put("active", active); o.put("running", running && !done); o.put("done", done)
        o.put("targetKm", targetM / 1000.0); o.put("remainingKm", remainingM / 1000.0); o.put("traveledKm", traveledM / 1000.0)
        o.put("remainingTxt", DistanceMeter.km1(remainingM)); o.put("doneAt", doneAt)
        o.put("svc", Svc.running); o.put("perm", permsOk(app)); o.put("notif", notifOk(app))
        o.put("fixAgo", if (lastFixAt == 0L) -1 else (System.currentTimeMillis() - lastFixAt) / 1000)
        o.put("acc", gpsAcc)
        return o.toString()
    }

    /** Watchdog (the page polls dtState every second): a running timer whose sources died or were refused is re-armed. */
    private fun ensure() {
        if (!core.running || core.done) return
        val now = System.currentTimeMillis()
        if (now - lastEnsure < 5000) return
        lastEnsure = now
        main.post { if (core.running) arm() }
    }

    private fun cancel(id: Int) { runCatching { app.getSystemService(NotificationManager::class.java)?.cancel(id) } }

    /** Location / notification permission: asked on the phone screen (the car cannot show the dialog). */
    private fun askPermissions() {
        runCatching {
            app.startActivity(Intent(app, PhoneActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA_ASK, true))
        }.onFailure { Log.w(TAG, "open phone screen failed", it) }
        if (!PhoneActivity.visible) MediaSupport.notifyOpenPhone(app, "טיימר מרחק: פתחו את Car Hub בטלפון ואשרו גישה למיקום ולהתראות")
    }

    private fun channels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel(CH_RUN, "טיימר מרחק", NotificationManager.IMPORTANCE_LOW))
        val a = NotificationChannel(CH_ALERT, "טיימר מרחק – הגעת", NotificationManager.IMPORTANCE_HIGH)
        a.enableVibration(true); a.vibrationPattern = longArrayOf(0, 600, 250, 600, 250, 900)
        a.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        nm.createNotificationChannel(a)
    }

    private fun openApp(ctx: Context): PendingIntent = PendingIntent.getActivity(ctx, 31,
        Intent(ctx, PhoneActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    @Suppress("DEPRECATION")
    private fun nb(ctx: Context, ch: String): Notification.Builder =
        (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, ch) else Notification.Builder(ctx))
            .setSmallIcon(R.drawable.ic_stat_carhub).setContentIntent(openApp(ctx))

    private fun runNotification(ctx: Context): Notification {
        channels(ctx)
        return nb(ctx, CH_RUN).setContentTitle("טיימר מרחק: נשארו ${DistanceMeter.km1(remainingM)} ק\"מ")
            .setContentText("מתוך ${DistanceMeter.km1(targetM)} ק\"מ · נספר לפי GPS").setOngoing(true).setOnlyAlertOnce(true).build()
    }

    /** One location fix from any source. */
    fun onFix(ctx: Context, loc: Location) {
        val now = System.currentTimeMillis()
        val acc = if (loc.hasAccuracy()) loc.accuracy.toDouble() else -1.0
        Parking.feed(loc)   // 2.33: the location service is one more fix source for the parking spot
        val res: DistanceTimerCore.Result
        synchronized(lock) {
            lastFixAt = now; gpsAcc = acc
            res = core.onFix(loc.latitude, loc.longitude, acc, loc.time, now)
            when (res) {
                DistanceTimerCore.Result.IGNORED -> return
                DistanceTimerCore.Result.COUNTED -> save()
                DistanceTimerCore.Result.FINISHED -> { doneAt = now; save() }
            }
        }
        main.post {
            if (res == DistanceTimerCore.Result.FINISHED) { disarm(); alert(ctx); notifyState() }
            else {
                val t = Math.ceil(remainingM / 100.0).toLong()
                if (t != lastShownTenths) {
                    lastShownTenths = t
                    if (notifOk(ctx)) runCatching { ctx.getSystemService(NotificationManager::class.java)?.notify(N_RUN, runNotification(ctx)) }
                }
            }
        }
    }

    private fun alert(ctx: Context) {
        Log.i(TAG, "distance reached")
        val msg = "הגעת! סיימת את המרחק שהגדרת (${DistanceMeter.km1(targetM)} ק\"מ)"
        cancel(N_RUN)
        if (notifOk(ctx)) runCatching {
            channels(ctx)
            @Suppress("DEPRECATION")
            val n = nb(ctx, CH_ALERT).setContentTitle("🏁 הגעת!").setContentText(msg)
                .setStyle(Notification.BigTextStyle().bigText(msg)).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM).setPriority(Notification.PRIORITY_HIGH)
                .setDefaults(Notification.DEFAULT_ALL).build()
            ctx.getSystemService(NotificationManager::class.java)?.notify(N_DONE, n)
        }
        runCatching {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val r = RingtoneManager.getRingtone(ctx, uri)
            r.audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            r.play()
            main.postDelayed({ runCatching { r.stop() }; Speech.init(ctx); Speech.speak("הגעת! סיימת את המרחק שהגדרת", "dtimer") }, 3500)
        }.onFailure { Log.w(TAG, "alert sound failed", it) }
        runCatching {
            val pattern = longArrayOf(0, 600, 250, 600, 250, 900)
            val v: Vibrator? = if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator
                else @Suppress("DEPRECATION") ctx.getSystemService(Vibrator::class.java)
            if (Build.VERSION.SDK_INT >= 26) v?.vibrate(VibrationEffect.createWaveform(pattern, -1))
            else @Suppress("DEPRECATION") v?.vibrate(pattern, -1)
        }.onFailure { Log.w(TAG, "vibrate failed", it) }
    }

    /** Location foreground service: keeps counting with the screen off / app in the background. */
    class Svc : Service() {
        private var lm: LocationManager? = null
        private val listener = object : LocationListener {
            override fun onLocationChanged(loc: Location) { onFix(this@Svc, loc) }
            @Deprecated("Deprecated in Java")
            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
        }

        override fun onBind(intent: Intent?): IBinder? = null

        @SuppressLint("MissingPermission")
        override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
            init(this)
            // Always satisfy startForegroundService() first (otherwise the system kills the app), then decide.
            try {
                ServiceCompat.startForeground(this, N_RUN, runNotification(this),
                    if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
            } catch (e: Exception) { Log.w(TAG, "FGS refused (Geo source keeps counting)", e); alive = false; stopSelf(); return START_NOT_STICKY }
            if (!permsOk(this) || !core.running) {
                alive = false; ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY
            }
            alive = true
            // Re-register on EVERY start command (a repeated start used to leave a dead / stale listener).
            val m = lm ?: getSystemService(LocationManager::class.java)
            if (m != null) {
                runCatching { m.removeUpdates(listener) }
                val ps = buildList {
                    if (Build.VERSION.SDK_INT >= 31 && m.allProviders.contains(LocationManager.FUSED_PROVIDER)) add(LocationManager.FUSED_PROVIDER)
                    else if (m.allProviders.contains(LocationManager.GPS_PROVIDER)) add(LocationManager.GPS_PROVIDER)
                }
                for (p in ps) runCatching { m.requestLocationUpdates(p, 1000L, 0f, listener, Looper.getMainLooper()) }
                    .onFailure { Log.w(TAG, "provider $p failed", it) }
                lm = m
            }
            return START_STICKY
        }

        override fun onDestroy() {
            runCatching { lm?.removeUpdates(listener) }; lm = null; alive = false
            super.onDestroy()
        }

        companion object {
            @Volatile var alive = false
            val running get() = alive
            fun start(ctx: Context) {
                try {
                    val i = Intent(ctx, Svc::class.java)
                    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
                } catch (e: Exception) { Log.w(TAG, "startForegroundService(dtimer) refused", e) }
            }
            fun stop(ctx: Context) { runCatching { ctx.stopService(Intent(ctx, Svc::class.java)) } }
        }
    }
}
