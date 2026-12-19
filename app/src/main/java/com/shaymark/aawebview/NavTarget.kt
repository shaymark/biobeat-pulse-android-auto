package com.shaymark.aawebview

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.util.Log
import androidx.car.app.CarToast

/**
 * 2.43 / 2.44: «נווט» – hand a destination to a real navigation app (Waze, Google Maps, any other), NEVER to CarHub itself.
 *
 * Why NOT CarContext.startCarApp(ACTION_NAVIGATE):
 * 1) CarContext.startCarApp throws SecurityException whenever .setPackage() or .setComponent() targets another app
 *    (official AndroidX CarContext docs), so v2.43's setPackage() calls were all rejected and silently swallowed.
 * 2) Calling CarContext.startCarApp WITHOUT a package routes ACTION_NAVIGATE to the currently active NAVIGATION car app –
 *    which is CarHub itself (WebCarAppService must declare androidx.car.app.category.NAVIGATION for NavigationTemplate).
 *
 * Therefore we launch the target navigation app directly with an explicit package and its native navigation deep link
 * (Waze: waze://?ll=lat,lon&navigate=yes, Google Maps: google.navigation:q=lat,lon, others: geo:...), which hands
 * turn-by-turn navigation straight to Waze / Google Maps on Android Auto and never opens CarHub.
 */
object NavTarget {
    const val WAZE = "com.waze"
    const val MAPS = "com.google.android.apps.maps"
    private val PREFERRED = listOf(WAZE, MAPS)

    /** Pure ordering: Waze, then Google Maps, then other resolved apps (sorted), never [self], no duplicates. */
    fun order(resolved: Collection<String>, self: String): List<String> {
        val others = resolved.filter { it.isNotBlank() && it != self }.toSet()
        val out = LinkedHashMap<String, Boolean>()
        PREFERRED.forEach { if (it in others) out[it] = true }
        others.sorted().forEach { out[it] = true }
        return out.keys.toList()
    }

    /** Pure URI candidates for [pkg] so unit tests can verify deep-link selection without Android Uri. */
    fun urisFor(pkg: String, lat: Double, lon: Double, label: String, viewUri: String? = null): List<String> {
        if (!viewUri.isNullOrBlank()) return listOf(viewUri)
        val geo = geoUriString(lat, lon, label)
        return when (pkg) {
            WAZE -> listOf(
                "waze://?ll=$lat,$lon&navigate=yes",
                "https://waze.com/ul?ll=$lat,$lon&navigate=yes",
                geo,
            )
            MAPS -> listOf(
                "google.navigation:q=$lat,$lon",
                geo,
            )
            else -> listOf(geo)
        }
    }

    fun geoUriString(lat: Double, lon: Double, label: String): String {
        val enc = java.net.URLEncoder.encode(label, "UTF-8").replace("+", "%20")
        return "geo:$lat,$lon?q=$lat,$lon($enc)"
    }

    fun geoUri(lat: Double, lon: Double, label: String): Uri =
        Uri.parse("geo:$lat,$lon?q=$lat,$lon(" + Uri.encode(label) + ")")

    /** Packages of apps that can handle [intent], excluding [self]. */
    fun resolve(ctx: Context, intent: Intent, self: String): List<String> = runCatching {
        ctx.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            .mapNotNull { it.activityInfo?.packageName }
    }.getOrDefault(emptyList()).let { order(it, self) }

    private fun installed(ctx: Context, pkg: String): Boolean = runCatching {
        ctx.packageManager.getApplicationInfo(pkg, 0).enabled
    }.getOrDefault(false)

    private fun appLabel(ctx: Context, pkg: String): String = when (pkg) {
        WAZE -> "Waze"
        MAPS -> "Google Maps"
        else -> runCatching {
            val ai = ctx.packageManager.getApplicationInfo(pkg, 0)
            ctx.packageManager.getApplicationLabel(ai).toString().ifBlank { pkg }
        }.getOrDefault(pkg)
    }

    /** All installed navigation targets (geo: handlers, car NAVIGATION services, Waze, Maps) excluding CarHub itself. */
    fun targets(ctx: Context, uri: Uri): List<String> {
        val self = ctx.packageName
        val geoApps = resolve(ctx, Intent(Intent.ACTION_VIEW, uri), self)
        val carSvc = Intent("androidx.car.app.CarAppService").addCategory("androidx.car.app.category.NAVIGATION")
        val svcApps = runCatching {
            ctx.packageManager.queryIntentServices(carSvc, 0).mapNotNull { it.serviceInfo?.packageName }
        }.getOrDefault(emptyList())
        return order(geoApps + svcApps + PREFERRED.filter { installed(ctx, it) }, self)
    }

    /**
     * Car screen: launch Waze / Google Maps / another installed navigation app directly via its deep link (NEVER
     * CarContext.startCarApp with setPackage, which throws SecurityException, and NEVER unqualified ACTION_NAVIGATE,
     * which loops back to CarHub). Shows a CarToast with the result.
     */
    fun startOnCar(car: androidx.car.app.CarContext, lat: Double, lon: Double, label: String): String? {
        val pkg = startOnPhone(car, lat, lon, label)
        val msg = if (pkg != null && pkg != "chooser") "מפעיל ניווט ב־${appLabel(car, pkg)}"
                  else if (pkg == "chooser") "בחר אפליקציית ניווט"
                  else "לא נמצאה אפליקציית ניווט אחרת (Waze / Google Maps)"
        runCatching { CarToast.makeText(car, msg, CarToast.LENGTH_SHORT).show() }
        Diag.log("Nav", "car navigate -> ${pkg ?: "none"}")
        return pkg
    }

    /** Phone & car deep-link launcher: explicit Waze / Google Maps / other geo: handler, never CarHub. */
    fun startOnPhone(ctx: Context, lat: Double, lon: Double, label: String, viewUri: Uri? = null): String? {
        val self = ctx.packageName
        val baseUri = viewUri ?: geoUri(lat, lon, label)
        val list = targets(ctx, baseUri)
        for (pkg in list) {
            for (u in urisFor(pkg, lat, lon, label, viewUri?.toString())) {
                val i = Intent(Intent.ACTION_VIEW, Uri.parse(u))
                    .setPackage(pkg)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (runCatching { ctx.startActivity(i) }.isSuccess) {
                    Diag.log("Nav", "navigate -> $pkg ($u)")
                    return pkg
                }
            }
        }
        // Last resort: a chooser that excludes CarHub (never an unqualified intent, which could land on us).
        if (list.isEmpty()) {
            val base = Intent(Intent.ACTION_VIEW, geoUri(lat, lon, label))
            val chooser = Intent.createChooser(base, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (android.os.Build.VERSION.SDK_INT >= 24) {
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(android.content.ComponentName(self, "$self.PhoneActivity")))
            }
            if (runCatching { ctx.startActivity(chooser) }.isSuccess) return "chooser"
        }
        Log.w("Nav", "navigate: no navigation app found")
        return null
    }
}
