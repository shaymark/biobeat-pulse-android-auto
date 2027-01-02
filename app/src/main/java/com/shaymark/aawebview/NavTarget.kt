package com.shaymark.aawebview

import android.app.ActivityOptions
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import android.view.Display
import androidx.car.app.CarToast
import androidx.core.app.NotificationCompat

/**
 * 2.43 / 2.44 / 2.45: «נווט» – hand a destination to a real navigation app (Waze, Google Maps, any other), NEVER to CarHub.
 *
 * Why NOT the car host's ACTION_NAVIGATE hand-off (CarContext startCarApp):
 * 1) that call throws SecurityException when .setPackage()/.setComponent() targets another app (v2.43 swallowed it).
 * 2) Without a package, ACTION_NAVIGATE goes to the active NAVIGATION car app – CarHub itself.
 *
 * 2.45 root cause of v2.44's «לא נמצאה אפליקציית ניווט אחרת» although Waze / Maps are installed:
 * v2.44 called startActivity() on the CarContext. The CarContext is backed by a display context of the Android Auto
 * (car) display, so the launch targets the car display; on Android 14+ (documented at
 * developer.android.com/training/cars/platforms/releases, Android 14) this throws
 * SecurityException "Permission Denial: starting Intent ... launchDisplayId=<car display>". Every attempt threw, the
 * exception was swallowed, and the null result was reported as "not found". Discovery was fine (com.waze / Maps are in
 * <queries> and installed() found them).
 * Fix (official requirement): start on the PHONE display – launch from the Application context and pass
 * ActivityOptions.setLaunchDisplayId(Display.DEFAULT_DISPLAY). Failures are logged with their real exception and an
 * installed-but-failed launch is no longer reported as "not found".
 */
object NavTarget {
    const val WAZE = "com.waze"
    const val MAPS = "com.google.android.apps.maps"
    private val PREFERRED = listOf(WAZE, MAPS)

    enum class Status { STARTED, NONE_INSTALLED, LAUNCH_FAILED }
    data class Result(val status: Status, val pkg: String? = null, val error: String? = null)

    /** Pure ordering: Waze, then Google Maps, then other resolved apps (sorted), never [self], no duplicates. */
    fun order(resolved: Collection<String>, self: String): List<String> {
        val others = resolved.filter { it.isNotBlank() && it != self }.toSet()
        val out = LinkedHashMap<String, Boolean>()
        PREFERRED.forEach { if (it in others) out[it] = true }
        others.sorted().forEach { out[it] = true }
        return out.keys.toList()
    }

    /**
     * Pure discovery merge: ACTION_VIEW geo: handlers + car NAVIGATION services + preferred apps seen as installed
     * (getPackageInfo / getLaunchIntentForPackage), never [self]. Works even when queryIntentActivities returns nothing.
     */
    fun mergeTargets(geoHandlers: Collection<String>, carNavServices: Collection<String>, installedPreferred: Collection<String>, self: String): List<String> =
        order(geoHandlers + carNavServices + installedPreferred, self)

    /** Pure URI candidates for [pkg] so unit tests can verify deep-link selection without Android Uri. */
    fun urisFor(pkg: String, lat: Double, lon: Double, label: String, viewUri: String? = null): List<String> {
        if (!viewUri.isNullOrBlank()) return listOf(viewUri, geoUriString(lat, lon, label)).distinct()
        val geo = geoUriString(lat, lon, label)
        return when (pkg) {
            WAZE -> listOf(
                "https://waze.com/ul?ll=$lat,$lon&navigate=yes",
                "waze://?ll=$lat,$lon&navigate=yes",
                geo,
            )
            MAPS -> listOf(
                "google.navigation:q=$lat,$lon",
                geo,
            )
            else -> listOf(geo)
        }
    }

    /** Pure toast text: installed-but-failed is NOT reported as "not found". */
    fun toastFor(r: Result, label: (String) -> String): String = when (r.status) {
        Status.STARTED -> if (r.pkg == "chooser") "בחר אפליקציית ניווט" else "מפעיל ניווט ב־" + label(r.pkg ?: "")
        Status.NONE_INSTALLED -> "לא נמצאה אפליקציית ניווט אחרת (Waze / Google Maps)"
        Status.LAUNCH_FAILED -> "אפליקציית הניווט מותקנת אך הפתיחה נכשלה" + (r.error?.let { " ($it)" } ?: "")
    }

    fun geoUriString(lat: Double, lon: Double, label: String): String {
        val enc = java.net.URLEncoder.encode(label, "UTF-8").replace("+", "%20")
        return "geo:$lat,$lon?q=$lat,$lon($enc)"
    }

    fun geoUri(lat: Double, lon: Double, label: String): Uri =
        Uri.parse("geo:$lat,$lon?q=$lat,$lon(" + Uri.encode(label) + ")")

    /** Packages of apps that can handle [intent] (ACTION_VIEW), excluding [self]. */
    fun resolve(ctx: Context, intent: Intent, self: String): List<String> = runCatching {
        ctx.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            .mapNotNull { it.activityInfo?.packageName }
    }.getOrDefault(emptyList()).let { order(it, self) }

    /** Installed (package visible via <queries><package>). */
    private fun installed(ctx: Context, pkg: String): Boolean =
        runCatching { ctx.packageManager.getPackageInfo(pkg, 0); true }.getOrDefault(false) ||
            runCatching { ctx.packageManager.getLaunchIntentForPackage(pkg) != null }.getOrDefault(false)

    private fun appLabel(ctx: Context, pkg: String): String = when (pkg) {
        WAZE -> "Waze"
        MAPS -> "Google Maps"
        "chooser" -> "chooser"
        else -> runCatching {
            val ai = ctx.packageManager.getApplicationInfo(pkg, 0)
            ctx.packageManager.getApplicationLabel(ai).toString().ifBlank { pkg }
        }.getOrDefault(pkg)
    }

    /** All installed navigation targets (ACTION_VIEW geo: handlers, car NAVIGATION services, Waze, Maps) excluding CarHub. */
    fun targets(ctx: Context, uri: Uri): List<String> {
        val self = ctx.packageName
        val geoApps = resolve(ctx, Intent(Intent.ACTION_VIEW, uri), self)
        val carSvc = Intent("androidx.car.app.CarAppService").addCategory("androidx.car.app.category.NAVIGATION")
        val svcApps = runCatching {
            ctx.packageManager.queryIntentServices(carSvc, 0).mapNotNull { it.serviceInfo?.packageName }
        }.getOrDefault(emptyList())
        return mergeTargets(geoApps, svcApps, PREFERRED.filter { installed(ctx, it) }, self)
    }

    /**
     * Start [intent] on the PHONE display. The Application context is not the car display context, and on Android 8+
     * the launch display is explicitly set to DEFAULT_DISPLAY (required by Android Auto on Android 14+).
     */
    private fun startOnPhoneDisplay(ctx: Context, intent: Intent) {
        val app = ctx.applicationContext ?: ctx
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 26) {
            val opts = ActivityOptions.makeBasic().setLaunchDisplayId(Display.DEFAULT_DISPLAY)
            app.startActivity(intent, opts.toBundle())
        } else {
            app.startActivity(intent)
        }
    }

    private fun errText(t: Throwable): String =
        t.javaClass.simpleName + (t.message?.let { ": " + it.take(120) } ?: "")

    /** Launch a destination in Waze / Google Maps / another installed navigation app, never CarHub. */
    fun launch(ctx: Context, lat: Double, lon: Double, label: String, viewUri: Uri? = null, allowChooser: Boolean = true): Result {
        val self = ctx.packageName
        val baseUri = viewUri ?: geoUri(lat, lon, label)
        val list = targets(ctx, baseUri)
        Diag.log("Nav", "targets=" + list.joinToString(",").ifEmpty { "(none)" })
        var lastErr: String? = null
        for (pkg in list) {
            val uris = urisFor(pkg, lat, lon, label, viewUri?.toString())
            for (u in uris) {
                val i = Intent(Intent.ACTION_VIEW, Uri.parse(u)).setPackage(pkg)
                val e = runCatching { startOnPhoneDisplay(ctx, i) }.exceptionOrNull()
                if (e == null) {
                    Diag.log("Nav", "navigate -> $pkg ($u)")
                    return Result(Status.STARTED, pkg)
                }
                lastErr = errText(e)
                Diag.log("Nav", "launch failed $pkg ($u): $lastErr")
            }
            // Last try for this installed app: open it plainly rather than give up.
            val li = runCatching { ctx.packageManager.getLaunchIntentForPackage(pkg) }.getOrNull()
            if (li != null && pkg != self) {
                val e = runCatching { startOnPhoneDisplay(ctx, li) }.exceptionOrNull()
                if (e == null) { Diag.log("Nav", "navigate -> $pkg (launch intent)"); return Result(Status.STARTED, pkg) }
                lastErr = errText(e)
                Diag.log("Nav", "launch intent failed $pkg: $lastErr")
            }
        }
        if (list.isEmpty()) {
            // 2.54: never show a chooser; the hub screens offer separate Waze and Google Maps buttons.
            Log.w("Nav", "navigate: no navigation app found")
            return Result(Status.NONE_INSTALLED)
        }
        Log.w("Nav", "navigate: installed nav apps but launch failed: $lastErr")
        return Result(Status.LAUNCH_FAILED, list.first(), lastErr)
    }

    /** 2.52: public Google Maps driving directions, used when the Google Maps app can't be opened. */
    fun googleMapsWebUri(lat: Double, lon: Double): String =
        "https://www.google.com/maps/dir/?api=1&destination=$lat,$lon&travelmode=driving"

    fun googleMapsUris(lat: Double, lon: Double): List<String> =
        listOf("google.navigation:q=$lat,$lon&mode=d", googleMapsWebUri(lat, lon))

    /** Explicit Google Maps only – never Waze or another geo: handler. */
    fun startGoogleMaps(ctx: Context, lat: Double, lon: Double, loadInWebView: (String) -> Unit): Result {
        var lastErr: String? = null
        val enabled = runCatching { ctx.packageManager.getApplicationInfo(MAPS, 0).enabled }.getOrDefault(false)
        if (enabled) {
            for (u in googleMapsUris(lat, lon)) {
                val i = Intent(Intent.ACTION_VIEW, Uri.parse(u)).setPackage(MAPS)
                val e = runCatching { startOnPhoneDisplay(ctx, i) }.exceptionOrNull()
                if (e == null) {
                    Diag.log("Nav", "google maps -> $MAPS ($u)")
                    return Result(Status.STARTED, MAPS)
                }
                lastErr = errText(e)
                Diag.log("Nav", "google maps failed ($u): $lastErr")
            }
        }
        val web = googleMapsWebUri(lat, lon)
        // Prefer a real browser, so the fallback can't be picked up by another navigation app.
        val browsers = runCatching {
            val probe = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER)
            val pm = ctx.packageManager
            val found = pm.queryIntentActivities(probe, 0).mapNotNull { it.activityInfo?.packageName }
            val https = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).addCategory(Intent.CATEGORY_BROWSABLE)
            val def = pm.resolveActivity(https, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
            (listOfNotNull(def) + found).distinct().filter { it in found && it != WAZE && it != ctx.packageName && it != MAPS }
        }.getOrDefault(emptyList())
        for (b in browsers) {
            val i = Intent(Intent.ACTION_VIEW, Uri.parse(web)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(b)
            val e = runCatching { startOnPhoneDisplay(ctx, i) }.exceptionOrNull()
            if (e == null) {
                Diag.log("Nav", "google maps fallback -> browser $b")
                return Result(Status.STARTED, b)
            }
            lastErr = errText(e)
        }
        val e = runCatching { loadInWebView(web) }.exceptionOrNull()
        if (e == null) return Result(Status.STARTED, "webview")
        return Result(Status.LAUNCH_FAILED, MAPS, lastErr ?: errText(e))
    }

    data class CarMapsIntent(val uri: String, val pkg: String)

    /** 2.54: car Google Maps intents – explicit Google Maps package only, never CarHub. */
    fun carGoogleMapsIntents(lat: Double, lon: Double): List<CarMapsIntent> {
        require(lat.isFinite() && lon.isFinite() && lat in -90.0..90.0 && lon in -180.0..180.0)
        return listOf(
            "google.navigation:q=$lat,$lon",
            googleMapsWebUri(lat, lon),
        ).map { CarMapsIntent(it, MAPS) }
    }

    /** Uses the default food-tile route only when Google Maps is not installed. */
    fun resolveCarGoogleMaps(
        lat: Double,
        lon: Double,
        self: String,
        mapsInstalled: Boolean,
        start: (CarMapsIntent) -> Unit,
        fallback: () -> String?,
        onError: (CarMapsIntent, Throwable) -> Unit = { _, _ -> },
    ): Result {
        val intents = carGoogleMapsIntents(lat, lon).filter { it.pkg != self }
        if (!mapsInstalled) {
            val pkg = fallback()
            return if (pkg != null) Result(Status.STARTED, pkg) else Result(Status.NONE_INSTALLED)
        }
        var lastErr: String? = null
        for (i in intents) {
            val e = runCatching { start(i) }.exceptionOrNull()
            if (e == null) return Result(Status.STARTED, i.pkg)
            lastErr = errText(e)
            onError(i, e)
        }
        return Result(Status.LAUNCH_FAILED, MAPS, lastErr)
    }

    /** 2.54: Android Auto navigation from the phone display works only while the phone is unlocked. */
    fun carToastFor(r: Result, phoneLocked: Boolean, label: (String) -> String): String =
        if (phoneLocked && r.status != Status.NONE_INSTALLED) AppStrings.LOCKED_NAV_HE else toastFor(r, label)

    private fun isPhoneLocked(ctx: Context): Boolean = runCatching {
        (ctx.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked == true
    }.getOrDefault(false)

    /** Destination and explicit app for the notification sent while locked. Never Car Hub. */
    fun lockedNavTarget(
        google: Boolean, lat: Double, lon: Double, label: String,
        self: String, mapsInstalled: Boolean, available: List<String>,
    ): CarMapsIntent? {
        if (google && mapsInstalled && MAPS != self) return carGoogleMapsIntents(lat, lon).first()
        val pkg = available.firstOrNull { it.isNotBlank() && it != self } ?: return null
        return CarMapsIntent(urisFor(pkg, lat, lon, label).first(), pkg)
    }

    private const val NAV_CHANNEL_ID = "carhub_nav"
    private const val NAV_NOTIF_ID = 6501

    /** Phone notification when locked: tap to navigate to the same destination after unlocking. */
    private fun postLockedNavNotification(ctx: Context, target: CarMapsIntent): Boolean =
        runCatching {
            val app = ctx.applicationContext ?: ctx
            val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(
                    NotificationChannel(NAV_CHANNEL_ID, "ניווט מהרכב", NotificationManager.IMPORTANCE_HIGH)
                )
            }
            val nav = Intent(Intent.ACTION_VIEW, Uri.parse(target.uri)).setPackage(target.pkg)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val navPi = if (Build.VERSION.SDK_INT >= 26) {
                val opts = ActivityOptions.makeBasic().setLaunchDisplayId(Display.DEFAULT_DISPLAY)
                PendingIntent.getActivity(app, NAV_NOTIF_ID, nav,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT, opts.toBundle())
            } else {
                PendingIntent.getActivity(app, NAV_NOTIF_ID, nav,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            }
            val notif = NotificationCompat.Builder(app, NAV_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("ניווט ב־" + appLabel(app, target.pkg))
                .setContentText(AppStrings.LOCKED_NAV_HE)
                .setStyle(NotificationCompat.BigTextStyle().bigText(AppStrings.LOCKED_NAV_HE))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(navPi)
                .addAction(0, "נווט עם " + appLabel(app, target.pkg), navPi)
                .build()
            nm.notify(NAV_NOTIF_ID, notif)
            true
        }.onFailure { Diag.log("Nav", "locked nav notification failed: ${errText(it)}") }.getOrDefault(false)

    private fun notifyLockedNav(car: androidx.car.app.CarContext, google: Boolean, lat: Double, lon: Double, label: String): String? {
        val maps = google && installed(car, MAPS)
        val available = if (maps) emptyList() else targets(car, geoUri(lat, lon, label))
        val target = lockedNavTarget(google, lat, lon, label, car.packageName, maps, available)
        val posted = target != null && postLockedNavNotification(car, target)
        val r = if (target != null) Result(Status.STARTED, target.pkg) else Result(Status.NONE_INSTALLED)
        val text = if (target != null) AppStrings.LOCKED_NAV_HE else toastFor(r) { appLabel(car, it) }
        runCatching { CarToast.makeText(car, text, CarToast.LENGTH_LONG).show() }
        Diag.log("Nav", "car navigate locked -> ${target?.pkg ?: "(none)"} notification=$posted")
        return null
    }

    /** 2.54 car screen: same phone-display launch as the food tile, but explicitly Google Maps. No startCarApp, no chooser. */
    fun startGoogleMapsOnCar(car: androidx.car.app.CarContext, lat: Double, lon: Double, label: String): String? {
        if (isPhoneLocked(car)) return notifyLockedNav(car, true, lat, lon, label)
        val r = resolveCarGoogleMaps(
            lat, lon, car.packageName, installed(car, MAPS),
            start = { spec ->
                val i = Intent(Intent.ACTION_VIEW, Uri.parse(spec.uri)).setPackage(spec.pkg)
                startOnPhoneDisplay(car, i)
            },
            fallback = {
                val f = launch(car, lat, lon, label, allowChooser = false)
                if (f.status == Status.STARTED) f.pkg else null
            },
            onError = { spec, e -> Diag.log("Nav", "car google maps failed (${spec.uri}): ${errText(e)}") },
        )
        runCatching { CarToast.makeText(car, carToastFor(r, false) { appLabel(car, it) }, CarToast.LENGTH_LONG).show() }
        Diag.log("Nav", "car google maps -> ${r.status} ${r.pkg ?: ""} ${r.error ?: ""}")
        return if (r.status == Status.STARTED) r.pkg else null
    }

    /** Car screen: launch on the phone display (Waze / Maps show the route on Android Auto) and toast the real outcome. */
    fun startOnCar(car: androidx.car.app.CarContext, lat: Double, lon: Double, label: String): String? {
        if (isPhoneLocked(car)) return notifyLockedNav(car, false, lat, lon, label)
        val r = launch(car, lat, lon, label)
        runCatching { CarToast.makeText(car, carToastFor(r, false) { appLabel(car, it) }, CarToast.LENGTH_LONG).show() }
        Diag.log("Nav", "car navigate -> ${r.status} ${r.pkg ?: ""} ${r.error ?: ""}")
        return if (r.status == Status.STARTED) r.pkg else null
    }

    enum class Route { CAR_WAZE, PHONE_WAZE, CAR_GOOGLE, PHONE_GOOGLE, INVALID }

    /** 2.54: one routing decision for every navigation button in Car Hub. */
    fun route(app: String, car: Boolean): Route = when (app) {
        "waze" -> if (car) Route.CAR_WAZE else Route.PHONE_WAZE
        "google" -> if (car) Route.CAR_GOOGLE else Route.PHONE_GOOGLE
        else -> Route.INVALID
    }

    fun validDestination(lat: Double, lon: Double): Boolean =
        lat.isFinite() && lon.isFinite() && lat in -90.0..90.0 && lon in -180.0..180.0

    /** Shared launcher for shelters, food, parking and points of interest. */
    fun startSelected(
        app: String, ctx: Context, car: androidx.car.app.CarContext?,
        lat: Double, lon: Double, label: String, loadInWebView: (String) -> Unit,
    ) {
        if (!validDestination(lat, lon)) return
        val name = label.take(80)
        when (route(app, car != null)) {
            Route.CAR_WAZE -> startOnCar(car!!, lat, lon, name)
            Route.PHONE_WAZE -> startOnPhone(ctx, lat, lon, name)
            Route.CAR_GOOGLE -> startGoogleMapsOnCar(car!!, lat, lon, name)
            Route.PHONE_GOOGLE -> {
                val r = startGoogleMaps(ctx, lat, lon, loadInWebView)
                Diag.log("Nav", "navigateGoogleMaps -> " + r.status + " " + (r.pkg ?: ""))
            }
            Route.INVALID -> Log.w("Nav", "navigate: unknown navigation app")
        }
    }

    /** Phone: explicit Waze / Google Maps / other geo: handler, never CarHub. [viewUri] overrides the geo: URI. */
    fun startOnPhone(ctx: Context, lat: Double, lon: Double, label: String, viewUri: Uri? = null): String? {
        val r = launch(ctx, lat, lon, label, viewUri)
        return if (r.status == Status.STARTED) r.pkg else null
    }
}
