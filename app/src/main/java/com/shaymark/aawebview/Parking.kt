package com.shaymark.aawebview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.util.Log
import androidx.car.app.connection.CarConnection
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 2.33 «תזכורת חנייה».
 *  - Manual: the /parking/ tile saves the spot («חניתי»): GPS fix, time, floor, note, optional photo.
 *  - Automatic: when Android Auto disconnects (androidx.car.app CarConnection, with the car screen's lifecycle as a
 *    fallback; both feed [carStarted] / [carEnded], de-duplicated), the best GPS fix of the last minutes before the
 *    disconnect is saved ([ParkingCore.bestFix]) and a phone notification asks «באיזו קומה חנית?» (2 floors + «אחר»).
 *    Settings mode: off / every parking / only my lots (default; ask only within 80 m of a saved lot).
 *  - When the car connects again the previous spot and its notification are cleared.
 * No persistent "you parked" notification and no geofence: the reminder lives in the tile (and the home tile subtitle).
 * Everything is stored on the device (SharedPreferences "parking" + filesDir/parking/spot.jpg). Log tag: Parking.
 */
object Parking {
    private const val TAG = "Parking"
    private const val CH_ASK = "parking_ask"
    private const val CH_INFO = "parking_info"
    private const val N_ASK = 41
    private const val ACT_FLOOR = "com.shaymark.aawebview.PK_FLOOR"
    private const val ACT_SAVELOT = "com.shaymark.aawebview.PK_SAVELOT"
    private const val EXTRA_FLOOR = "floor"
    /** PhoneActivity extra: a hub path to open (only /parking/...). */
    const val EXTRA_OPEN = "openPath"
    private const val ASK_DELAY_MS = 8000L
    private const val MAX_PHOTO = 4 * 1024 * 1024

    private val main = Handler(Looper.getMainLooper())
    private lateinit var app: Context
    @Volatile private var loaded = false
    private val lock = Any()

    private var mode = ParkingCore.Mode.DEFAULT
    private var spot: JSONObject? = null
    private val lots = mutableListOf<ParkingCore.Lot>()
    private val buffer = ParkingCore.FixBuffer()

    @Volatile var carOn = false; private set
    private var carSince = 0L
    private var pendingEnd: Runnable? = null
    private var observing = false

    private fun prefs() = app.getSharedPreferences("parking", Context.MODE_PRIVATE)
    private fun photoFile() = File(File(app.filesDir, "parking").apply { mkdirs() }, "spot.jpg")

    fun init(ctx: Context) {
        if (!loaded) synchronized(lock) {
            if (!loaded) {
                app = ctx.applicationContext
                val p = prefs()
                mode = ParkingCore.Mode.of(p.getString("mode", null))
                spot = p.getString("spot", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
                lots.clear()
                runCatching {
                    val a = JSONArray(p.getString("lots", "[]"))
                    for (i in 0 until a.length()) {
                        val o = a.getJSONObject(i)
                        lots.add(ParkingCore.Lot(o.getString("id"), o.optString("name", "חניון"), o.getDouble("lat"), o.getDouble("lon"), o.optString("lastFloor", "")))
                    }
                }.onFailure { Log.w(TAG, "lots unreadable", it) }
                loaded = true
            }
        }
        main.post { observeCar() }
    }

    private fun save() {
        val a = JSONArray()
        lots.forEach { a.put(JSONObject().put("id", it.id).put("name", it.name).put("lat", it.lat).put("lon", it.lon).put("lastFloor", it.lastFloor)) }
        prefs().edit().putString("mode", mode.key).putString("spot", spot?.toString()).putString("lots", a.toString()).apply()
    }

    // ---- car connection ----

    /** androidx.car.app CarConnection: works whether or not the car screen (WebScreen) was created. */
    private fun observeCar() {
        if (observing) return
        observing = true
        runCatching {
            CarConnection(app).type.observeForever { t ->
                Log.i(TAG, "CarConnection type=$t")
                if (t == CarConnection.CONNECTION_TYPE_PROJECTION || t == CarConnection.CONNECTION_TYPE_NATIVE) carStarted("CarConnection")
                else carEnded("CarConnection")
            }
        }.onFailure { observing = false; Log.w(TAG, "CarConnection not available – car screen lifecycle only", it) }
    }

    private val geoSink: (Location, String) -> Unit = { loc, _ -> feed(loc) }

    /** A fix while the car is connected (Geo pipeline: car GPS / phone GPS; DistanceTimer service). */
    fun feed(loc: Location) {
        if (!carOn) return
        val now = System.currentTimeMillis()
        val t = if (loc.time > 0 && Math.abs(now - loc.time) < 86_400_000L) loc.time else now
        synchronized(lock) { buffer.add(ParkingCore.Fix(loc.latitude, loc.longitude, if (loc.hasAccuracy()) loc.accuracy.toDouble() else -1.0, t)) }
    }

    /** Android Auto connected (CarConnection or the car screen). Idempotent. */
    fun carStarted(src: String) = main.post {
        if (!loaded) return@post
        pendingEnd?.let { main.removeCallbacks(it); pendingEnd = null; Log.i(TAG, "car back within ${ASK_DELAY_MS / 1000} s ($src) – not a parking") }
        Geo.addSink(geoSink)
        if (carOn) return@post
        carOn = true; carSince = System.currentTimeMillis()
        Log.i(TAG, "car connected ($src)")
        cancel(N_ASK)
        if (spot != null) { synchronized(lock) { clearSpotLocked() }; Log.i(TAG, "previous parking spot cleared (car connected)"); notifyState() }
    }

    /** Android Auto disconnected. Idempotent; the decision is taken [ASK_DELAY_MS] later (a short drop is not a parking). */
    fun carEnded(src: String) = main.post {
        if (!loaded || !carOn) return@post
        carOn = false
        val endAt = System.currentTimeMillis()
        Log.i(TAG, "car disconnected ($src)")
        val r = Runnable { pendingEnd = null; onParked(endAt) }
        pendingEnd = r
        main.postDelayed(r, ASK_DELAY_MS)
    }

    private fun onParked(endAt: Long) {
        Geo.removeSink(geoSink)
        val fixes = synchronized(lock) { buffer.snapshot().also { buffer.clear() } }
        val s = spot
        if (s != null && s.optLong("at") >= carSince) { Log.i(TAG, "spot saved by hand during the drive – kept, no question"); return }
        val fix = ParkingCore.bestFix(fixes, endAt) ?: fallbackFix(endAt)
        val d = ParkingCore.decide(mode, fix, lots)
        Log.i(TAG, "parked: ${d.reason}; fixes=${fixes.size}, fix=" + (fix?.let { "acc ${it.acc.toInt()} m, ${(endAt - it.atMs) / 1000} s before" } ?: "none"))
        if (!d.ask) return
        synchronized(lock) {
            spot = newSpot(fix, endAt, auto = true, lot = d.lot)
            runCatching { photoFile().delete() }
            save()
        }
        notifyState()
        askFloor(d.lot)
    }

    @SuppressLint("MissingPermission")
    private fun fallbackFix(endAt: Long): ParkingCore.Fix? {
        val c = mutableListOf<ParkingCore.Fix>()
        Geo.last?.let { c.add(fixOf(it)) }
        if (Geo.granted(app)) runCatching {
            val m = app.getSystemService(LocationManager::class.java)
            for (p in m.allProviders) runCatching { m.getLastKnownLocation(p)?.let { c.add(fixOf(it)) } }
        }
        return ParkingCore.bestFix(c, endAt, 10 * 60_000L)
    }

    private fun fixOf(l: Location) = ParkingCore.Fix(l.latitude, l.longitude, if (l.hasAccuracy()) l.accuracy.toDouble() else -1.0,
        if (l.time > 0) l.time else System.currentTimeMillis())

    private fun newSpot(fix: ParkingCore.Fix?, at: Long, auto: Boolean, lot: ParkingCore.Lot?, floor: String = "", note: String = ""): JSONObject {
        val o = JSONObject().put("at", at).put("auto", auto).put("floor", floor).put("note", note).put("photo", false)
            .put("askFloor", floor.isEmpty())
        if (fix != null) o.put("lat", fix.lat).put("lon", fix.lon).put("acc", fix.acc).put("fixAgeS", maxOf(0L, (at - fix.atMs) / 1000))
        if (lot != null) o.put("lotId", lot.id).put("lotName", lot.name)
        return o
    }

    // ---- manual tile actions ----

    /** «חניתי»: saves the spot here and now. Without a recent fix the spot is saved and the next good fix (2 min) fills it in. */
    fun park(ctx: Context, floor: String, note: String): String {
        init(ctx)
        val now = System.currentTimeMillis()
        val fix = currentFix(now)
        synchronized(lock) {
            val lot = fix?.let { ParkingCore.matchLot(lots, it.lat, it.lon) }
            spot = newSpot(fix, now, auto = false, lot = lot, floor = ParkingCore.cleanFloor(floor), note = ParkingCore.cleanText(note, 120))
            runCatching { photoFile().delete() }
            if (lot != null && floor.isNotBlank()) setLastFloorLocked(lot.id, ParkingCore.cleanFloor(floor))
            save()
        }
        cancel(N_ASK)
        Log.i(TAG, "parked by hand, fix=" + (fix?.let { "acc ${it.acc.toInt()} m" } ?: "none (waiting)"))
        if (fix == null) waitForFix(now)
        notifyState(); return stateJson()
    }

    private fun currentFix(now: Long): ParkingCore.Fix? {
        val c = mutableListOf<ParkingCore.Fix>()
        Geo.last?.let { c.add(fixOf(it)) }
        synchronized(lock) { c.addAll(buffer.snapshot()) }
        return ParkingCore.bestFix(c, now, 2 * 60_000L)
    }

    private var fillSink: ((Location, String) -> Unit)? = null
    private fun waitForFix(at: Long) = main.post {
        fillSink?.let { Geo.removeSink(it) }
        Geo.start(app)
        val s: (Location, String) -> Unit = { loc, _ ->
            val f = fixOf(loc)
            val cur = spot
            if (cur == null || cur.optLong("at") != at || cur.has("lat") || System.currentTimeMillis() - at > 120_000) {
                fillSink?.let { Geo.removeSink(it) }; fillSink = null
            } else if (f.acc < 0 || f.acc <= 50) {
                synchronized(lock) {
                    cur.put("lat", f.lat).put("lon", f.lon).put("acc", f.acc).put("fixAgeS", 0)
                    ParkingCore.matchLot(lots, f.lat, f.lon)?.let { cur.put("lotId", it.id).put("lotName", it.name) }
                    save()
                }
                Log.i(TAG, "spot location filled in (acc ${f.acc.toInt()} m)")
                fillSink?.let { Geo.removeSink(it) }; fillSink = null
                notifyState()
            }
        }
        fillSink = s
        Geo.addSink(s)
    }

    fun setFloor(floor: String): String {
        if (!loaded) return "{}"
        val f = ParkingCore.cleanFloor(floor)
        synchronized(lock) {
            val s = spot ?: return stateJson()
            s.put("floor", f).put("askFloor", f.isEmpty())
            s.optString("lotId").takeIf { it.isNotEmpty() && f.isNotEmpty() }?.let { setLastFloorLocked(it, f) }
            save()
        }
        if (f.isNotEmpty()) cancel(N_ASK)
        notifyState(); return stateJson()
    }

    fun setNote(note: String): String {
        if (!loaded) return "{}"
        synchronized(lock) { spot?.put("note", ParkingCore.cleanText(note, 120)); save() }
        notifyState(); return stateJson()
    }

    fun setPhoto(b64: String): String {
        if (!loaded) return "{}"
        val bytes = runCatching { Base64.decode(b64.substringAfter(","), Base64.DEFAULT) }.getOrNull()
        if (bytes == null || bytes.isEmpty() || bytes.size > MAX_PHOTO) { Log.w(TAG, "photo rejected (${bytes?.size ?: -1} bytes)"); return stateJson() }
        synchronized(lock) {
            val s = spot ?: return stateJson()
            runCatching { photoFile().writeBytes(bytes); s.put("photo", true); s.put("photoAt", System.currentTimeMillis()); save() }
                .onFailure { Log.w(TAG, "photo save failed", it) }
        }
        notifyState(); return stateJson()
    }

    fun clearPhoto(): String {
        if (!loaded) return "{}"
        synchronized(lock) { runCatching { photoFile().delete() }; spot?.put("photo", false); save() }
        notifyState(); return stateJson()
    }

    fun photoDataUrl(): String {
        if (!loaded || spot?.optBoolean("photo") != true) return ""
        return runCatching { "data:image/jpeg;base64," + Base64.encodeToString(photoFile().readBytes(), Base64.NO_WRAP) }.getOrDefault("")
    }

    /** «נמצא / מחק». */
    fun clear(): String {
        if (!loaded) return "{}"
        synchronized(lock) { clearSpotLocked() }
        cancel(N_ASK); Log.i(TAG, "spot cleared by hand"); notifyState(); return stateJson()
    }

    private fun clearSpotLocked() { spot = null; runCatching { photoFile().delete() }; save() }

    private fun setLastFloorLocked(id: String, f: String) {
        val i = lots.indexOfFirst { it.id == id }
        if (i >= 0) lots[i] = lots[i].copy(lastFloor = f)
    }

    /** «שמור את המקום הזה כחניון שלי»: from the saved spot's location, else the current fix. An existing lot within 80 m is reused. */
    fun saveLot(name: String): String {
        if (!loaded) return "{}"
        synchronized(lock) {
            val s = spot
            val lat: Double; val lon: Double
            if (s != null && s.has("lat")) { lat = s.getDouble("lat"); lon = s.getDouble("lon") }
            else { val f = currentFix(System.currentTimeMillis()) ?: return errJson("אין מיקום GPS כרגע – נסו שוב כשיש קליטה"); lat = f.lat; lon = f.lon }
            val near = ParkingCore.matchLot(lots, lat, lon)
            val lot = near ?: ParkingCore.Lot(System.currentTimeMillis().toString(36),
                ParkingCore.cleanText(name, 40).ifEmpty { ParkingCore.nextLotName(lots) }, lat, lon,
                s?.optString("floor").orEmpty()).also { lots.add(it) }
            if (s != null && s.has("lat")) s.put("lotId", lot.id).put("lotName", lot.name)
            save()
            Log.i(TAG, if (near != null) "lot already saved (${lot.id})" else "lot saved (${lot.id}), ${lots.size} lots")
        }
        notifyState(); return stateJson()
    }

    fun renameLot(id: String, name: String): String {
        if (!loaded) return "{}"
        val n = ParkingCore.cleanText(name, 40)
        if (n.isEmpty()) return stateJson()
        synchronized(lock) {
            val i = lots.indexOfFirst { it.id == id }
            if (i >= 0) { lots[i] = lots[i].copy(name = n); spot?.takeIf { it.optString("lotId") == id }?.put("lotName", n); save() }
        }
        notifyState(); return stateJson()
    }

    fun deleteLot(id: String): String {
        if (!loaded) return "{}"
        synchronized(lock) { lots.removeAll { it.id == id }; save() }
        notifyState(); return stateJson()
    }

    fun setMode(m: String): String {
        if (!loaded) return "{}"
        synchronized(lock) { mode = ParkingCore.Mode.of(m); save() }
        Log.i(TAG, "mode=${mode.key}")
        notifyState(); return stateJson()
    }

    /** «נווט»: walking directions to the car. Phone: Google Maps walking (or any geo: app); car screen: the navigation app. */
    fun walk(ctx: Context, car: androidx.car.app.CarContext?) {
        val s = spot ?: return
        if (!s.has("lat")) return
        val lat = s.getDouble("lat"); val lon = s.getDouble("lon")
        main.post {
            runCatching {
                if (car != null && !PhoneActivity.visible) {
                    NavTarget.startOnCar(car, lat, lon, "הרכב שלי")
                } else {
                    val maps = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/dir/?api=1&destination=$lat,$lon&travelmode=walking"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).setPackage("com.google.android.apps.maps")
                    // 2.43: explicit Google Maps walking directions, else another geo: app – never CarHub itself.
                    val ok = runCatching { ctx.packageManager.getApplicationInfo("com.google.android.apps.maps", 0).enabled }.getOrDefault(false) &&
                        runCatching { ctx.startActivity(maps) }.isSuccess
                    if (!ok) NavTarget.startOnPhone(ctx, lat, lon, "הרכב שלי")
                }
            }.onFailure { Log.w(TAG, "walk navigation failed", it) }
        }
    }

    fun notifOk(ctx: Context) = Build.VERSION.SDK_INT < 33 || MediaSupport.has(ctx, Manifest.permission.POST_NOTIFICATIONS)

    /** Asks for the notification permission on the phone screen (the car cannot show the dialog). */
    fun askNotif(ctx: Context) = main.post {
        if (notifOk(ctx)) return@post
        val a = PhoneActivity.current
        if (a != null && PhoneActivity.visible) { if (Build.VERSION.SDK_INT >= 33) a.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 8) }
        else runCatching {
            ctx.startActivity(Intent(ctx, PhoneActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(DistanceTimer.EXTRA_ASK, true))
        }
    }

    fun openNotifSettings(ctx: Context) = main.post {
        runCatching {
            val i = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
                else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
            ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { Log.w(TAG, "notification settings failed", it) }
    }

    private fun errJson(msg: String): String = JSONObject(stateJson()).put("error", msg).toString()

    fun stateJson(): String {
        if (!loaded) return "{}"
        val o = JSONObject()
        synchronized(lock) {
            o.put("mode", mode.key)
            spot?.let { s ->
                val c = JSONObject(s.toString())
                c.put("floorLabel", ParkingCore.floorLabel(s.optString("floor")))
                c.put("agoS", maxOf(0L, (System.currentTimeMillis() - s.optLong("at")) / 1000))
                o.put("spot", c)
            }
            val a = JSONArray()
            lots.forEach { a.put(JSONObject().put("id", it.id).put("name", it.name).put("lat", it.lat).put("lon", it.lon).put("lastFloor", it.lastFloor)) }
            o.put("lots", a)
        }
        o.put("car", carOn); o.put("perm", Geo.granted(app)); o.put("notif", notifOk(app))
        o.put("radiusM", ParkingCore.LOT_RADIUS_M.toInt())
        Geo.last?.let { l ->
            val f = fixOf(l)
            o.put("fix", JSONObject().put("acc", f.acc).put("ageS", maxOf(0L, (System.currentTimeMillis() - f.atMs) / 1000)))
            ParkingCore.matchLot(lots, f.lat, f.lon)?.let { o.put("hereLot", it.id) }
        }
        return o.toString()
    }

    // ---- state push to the pages (window.__aaPk), like the distance timer ----
    private val listeners = mutableSetOf<(String) -> Unit>()
    fun addListener(l: (String) -> Unit) = main.post { listeners.add(l); if (loaded) runCatching { l(stateJson()) } }
    fun removeListener(l: (String) -> Unit) = main.post { listeners.remove(l) }
    private fun notifyState() = main.post {
        if (listeners.isEmpty() || !loaded) return@post
        val j = stateJson()
        listeners.toList().forEach { runCatching { it(j) } }
    }

    // ---- notification: «באיזו קומה חנית?» ----

    private fun channels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel(CH_ASK, "תזכורת חנייה – באיזו קומה?", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_INFO, "תזכורת חנייה – אישור", NotificationManager.IMPORTANCE_LOW))
    }

    private fun openTile(ctx: Context, pick: Boolean): PendingIntent = PendingIntent.getActivity(ctx, if (pick) 411 else 412,
        Intent(ctx, PhoneActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_OPEN, if (pick) "/parking/?pick=1" else "/parking/"),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun broadcast(ctx: Context, code: Int, action: String, floor: String? = null): PendingIntent =
        PendingIntent.getBroadcast(ctx, code, Intent(ctx, Rx::class.java).setAction(action).setPackage(ctx.packageName)
            .apply { if (floor != null) putExtra(EXTRA_FLOOR, floor) },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    @Suppress("DEPRECATION")
    private fun nb(ctx: Context, ch: String): Notification.Builder =
        (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, ch) else Notification.Builder(ctx)).setSmallIcon(R.drawable.ic_stat_carhub)

    @Suppress("DEPRECATION")
    private fun askFloor(lot: ParkingCore.Lot?) {
        if (!notifOk(app)) { Log.i(TAG, "no notification permission – the question waits in the tile"); return }
        runCatching {
            channels(app)
            val text = if (lot != null) "חנית ב«${lot.name}». בחרו קומה, ובריבוע «תזכורת חנייה» אזכיר לך איפה הרכב."
                else "שמרתי את מיקום הרכב. בחרו קומה, ובריבוע «תזכורת חנייה» אזכיר לך איפה הרכב."
            val b = nb(app, CH_ASK).setContentTitle("🅿️ באיזו קומה חנית?").setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(openTile(app, true)).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER).setPriority(Notification.PRIORITY_HIGH)
            if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(3 * 3600_000L)
            ParkingCore.quickFloors(lot?.lastFloor).forEachIndexed { i, f ->
                b.addAction(Notification.Action.Builder(null, "קומה " + ParkingCore.floorLabel(f), broadcast(app, 420 + i, ACT_FLOOR, f)).build())
            }
            b.addAction(Notification.Action.Builder(null, "אחר…", openTile(app, true)).build())
            app.getSystemService(NotificationManager::class.java)?.notify(N_ASK, b.build())
            Log.i(TAG, "floor question posted")
        }.onFailure { Log.w(TAG, "floor question failed", it) }
    }

    /** After a floor button: short confirmation; at a place that is not a saved lot it offers «שמור כחניון שלי». */
    private fun afterFloorButton(ctx: Context) {
        val s = spot
        if (s == null || !notifOk(ctx) || s.has("lotId") || !s.has("lat")) { cancel(N_ASK); return }
        runCatching {
            channels(ctx)
            val b = nb(ctx, CH_INFO).setContentTitle("✔ נשמר: קומה " + ParkingCore.floorLabel(s.optString("floor")))
                .setContentText("לשמור את המקום הזה כחניון שלך? בפעם הבאה אשאל רק כאן.").setContentIntent(openTile(ctx, false))
                .setAutoCancel(true).setOnlyAlertOnce(true)
                .addAction(Notification.Action.Builder(null, "שמור כחניון שלי", broadcast(ctx, 430, ACT_SAVELOT)).build())
            if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(120_000L)
            ctx.getSystemService(NotificationManager::class.java)?.notify(N_ASK, b.build())
        }.onFailure { cancel(N_ASK) }
    }

    private fun cancel(id: Int) { if (loaded) runCatching { app.getSystemService(NotificationManager::class.java)?.cancel(id) } }

    /** Notification buttons (explicit, not exported). */
    class Rx : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            init(context)
            when (intent.action) {
                ACT_FLOOR -> {
                    val f = ParkingCore.cleanFloor(intent.getStringExtra(EXTRA_FLOOR))
                    Log.i(TAG, "floor from notification: $f")
                    if (f.isNotEmpty()) { setFloor(f); afterFloorButton(context) }
                }
                ACT_SAVELOT -> { saveLot(""); cancel(N_ASK) }
            }
        }
    }
}
