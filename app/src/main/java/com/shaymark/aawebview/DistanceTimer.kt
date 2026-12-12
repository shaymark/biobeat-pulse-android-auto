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
 * 2.31 «טיימר מרחק»: set a distance, it counts down by GPS while driving and alerts at 0.
 * Runs natively in a location foreground service (keeps going on other tiles, with the screen off or the
 * app in the background), with an ongoing notification showing the km left. State lives in
 * SharedPreferences "dtimer" so it survives an app / page restart. Pages read it with AACar.dtState().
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

    @Volatile var targetM = 0.0; private set
    @Volatile var traveledM = 0.0; private set
    @Volatile var running = false; private set
    @Volatile var done = false; private set
    @Volatile var doneAt = 0L; private set
    @Volatile var lastFixAt = 0L; private set
    @Volatile var gpsAcc = -1.0; private set
    val remainingM get() = maxOf(0.0, targetM - traveledM)
    val active get() = targetM > 0

    private fun prefs() = app.getSharedPreferences("dtimer", Context.MODE_PRIVATE)

    /** Loads the saved state once and, if it was counting, restarts the service. */
    fun init(ctx: Context) {
        if (loaded) return
        app = ctx.applicationContext; loaded = true
        val p = prefs()
        targetM = p.getFloat("target", 0f).toDouble()
        traveledM = p.getFloat("traveled", 0f).toDouble()
        running = p.getBoolean("running", false)
        done = p.getBoolean("done", false)
        doneAt = p.getLong("doneAt", 0L)
        if (running && !done && targetM > 0) Svc.start(app)
    }

    private fun save() = prefs().edit().putFloat("target", targetM.toFloat()).putFloat("traveled", traveledM.toFloat())
        .putBoolean("running", running).putBoolean("done", done).putLong("doneAt", doneAt).apply()

    fun permsOk(ctx: Context) = Geo.granted(ctx)
    fun notifOk(ctx: Context) = Build.VERSION.SDK_INT < 33 || MediaSupport.has(ctx, Manifest.permission.POST_NOTIFICATIONS)

    /** Called when the phone screen comes back (e.g. after the permission dialog): start counting if it was waiting. */
    fun kick(ctx: Context) { init(ctx); if (running && !done && targetM > 0 && permsOk(app)) Svc.start(app) }

    /** km > 0: new countdown from km. km <= 0: resume the paused one. */
    fun start(ctx: Context, km: Double): String {
        init(ctx)
        if (km > 0) { targetM = minOf(km, 2000.0) * 1000.0; traveledM = 0.0; done = false; doneAt = 0L; cancel(N_DONE) }
        if (targetM <= 0 || done) return stateJson()
        if (!permsOk(app) || !notifOk(app)) askPermissions()
        running = true; save()
        if (permsOk(app)) Svc.start(app)
        return stateJson()
    }

    fun pause(): String {
        if (!loaded) return "{}"
        running = false; save(); Svc.stop(app); return stateJson()
    }

    fun reset(): String {
        if (!loaded) return "{}"
        running = false; done = false; targetM = 0.0; traveledM = 0.0; doneAt = 0L; save()
        Svc.stop(app); cancel(N_DONE); cancel(N_RUN); return stateJson()
    }

    fun stateJson(): String {
        if (!loaded) return "{}"
        val o = JSONObject()
        o.put("active", active); o.put("running", running && !done); o.put("done", done)
        o.put("targetKm", targetM / 1000.0); o.put("remainingKm", remainingM / 1000.0); o.put("traveledKm", traveledM / 1000.0)
        o.put("remainingTxt", DistanceMeter.km1(remainingM)); o.put("doneAt", doneAt)
        o.put("svc", Svc.running); o.put("perm", permsOk(app)); o.put("notif", notifOk(app))
        o.put("fixAgo", if (lastFixAt == 0L) -1 else (System.currentTimeMillis() - lastFixAt) / 1000)
        o.put("acc", gpsAcc)
        return o.toString()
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

    private var lastShownTenths = -1L
    private fun onMeters(ctx: Context, add: Double) {
        if (!running || done) return
        traveledM += add
        if (remainingM <= 0.0) { finish(ctx); return }
        save()
        val t = Math.ceil(remainingM / 100.0).toLong()
        if (t != lastShownTenths) {
            lastShownTenths = t
            if (notifOk(ctx)) runCatching { ctx.getSystemService(NotificationManager::class.java)?.notify(N_RUN, runNotification(ctx)) }
        }
    }

    private fun finish(ctx: Context) {
        traveledM = targetM; done = true; running = false; doneAt = System.currentTimeMillis(); save()
        Log.i(TAG, "distance reached")
        alert(ctx)
        Svc.stop(ctx)
    }

    private fun alert(ctx: Context) {
        val msg = "הגעת! סיימת את המרחק שהגדרת (${DistanceMeter.km1(targetM)} ק\"מ)"
        if (notifOk(ctx)) runCatching {
            channels(ctx)
            @Suppress("DEPRECATION")
            val n = nb(ctx, CH_ALERT).setContentTitle("🏁 הגעת!").setContentText(msg)
                .setStyle(Notification.BigTextStyle().bigText(msg)).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM).setPriority(Notification.PRIORITY_HIGH)
                .setDefaults(Notification.DEFAULT_ALL).build()
            ctx.getSystemService(NotificationManager::class.java)?.notify(N_DONE, n)
        }
        // Sound through the car speakers too (navigation-guidance stream, like the read-aloud), then a spoken line.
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

    /** Location foreground service that does the counting. */
    class Svc : Service() {
        private val meter = DistanceMeter()
        private var lm: LocationManager? = null
        private val listener = object : LocationListener {
            override fun onLocationChanged(loc: Location) {
                lastFixAt = System.currentTimeMillis()
                gpsAcc = if (loc.hasAccuracy()) loc.accuracy.toDouble() else -1.0
                val add = meter.feed(loc.latitude, loc.longitude, gpsAcc, loc.time.takeIf { it > 0 } ?: lastFixAt)
                if (add > 0) onMeters(this@Svc, add)
            }
            @Deprecated("Deprecated in Java")
            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
        }

        override fun onBind(intent: Intent?): IBinder? = null

        @SuppressLint("MissingPermission")
        override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
            init(this)
            if (!permsOk(this) || !DistanceTimer.running || done) { stopSelf(); return START_NOT_STICKY }
            try {
                ServiceCompat.startForeground(this, N_RUN, runNotification(this),
                    if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
            } catch (e: Exception) { Log.w(TAG, "FGS refused", e); running = false; stopSelf(); return START_NOT_STICKY }
            running = true
            if (lm == null) {
                val m = getSystemService(LocationManager::class.java)
                if (m != null) {
                    val ps = buildList {
                        if (Build.VERSION.SDK_INT >= 31 && m.allProviders.contains(LocationManager.FUSED_PROVIDER)) add(LocationManager.FUSED_PROVIDER)
                        else if (m.allProviders.contains(LocationManager.GPS_PROVIDER)) add(LocationManager.GPS_PROVIDER)
                    }
                    for (p in ps) runCatching { m.requestLocationUpdates(p, 1000L, 0f, listener, Looper.getMainLooper()) }
                        .onFailure { Log.w(TAG, "provider $p failed", it) }
                    lm = m
                }
            }
            return START_STICKY
        }

        override fun onDestroy() {
            runCatching { lm?.removeUpdates(listener) }; lm = null; running = false
            super.onDestroy()
        }

        companion object {
            @Volatile var running = false
            fun start(ctx: Context) {
                if (running) return
                try {
                    val i = Intent(ctx, Svc::class.java)
                    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
                } catch (e: Exception) { Log.w(TAG, "startForegroundService(dtimer) refused", e) }
            }
            fun stop(ctx: Context) { runCatching { ctx.stopService(Intent(ctx, Svc::class.java)) }; running = false }
        }
    }
}
