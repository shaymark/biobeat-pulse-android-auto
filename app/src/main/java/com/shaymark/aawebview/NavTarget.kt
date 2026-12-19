package com.shaymark.aawebview

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.util.Log

/**
 * 2.43: «נווט» – hand a destination to a real navigation app (Waze, Google Maps, any other), NEVER to CarHub itself.
 *
 * CarHub's car service declares androidx.car.app.category.NAVIGATION, so an unqualified ACTION_NAVIGATE / geo: intent sent
 * through CarContext.startCarApp can be resolved by Android Auto back to CarHub. Every intent built here names an explicit
 * target package, and CarHub's own package is always excluded.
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

    /** Packages of apps that can handle [intent], excluding [self]. */
    fun resolve(ctx: Context, intent: Intent, self: String): List<String> = runCatching {
        ctx.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            .mapNotNull { it.activityInfo?.packageName }
    }.getOrDefault(emptyList()).let { order(it, self) }

    private fun installed(ctx: Context, pkg: String): Boolean = runCatching {
        ctx.packageManager.getApplicationInfo(pkg, 0).enabled
    }.getOrDefault(false)

    fun geoUri(lat: Double, lon: Double, label: String): Uri =
        Uri.parse("geo:$lat,$lon?q=$lat,$lon(" + Uri.encode(label) + ")")

    /**
     * Target packages in preference order for the car screen: resolved car navigation apps (androidx.car.app.CarAppService +
     * NAVIGATION category, and ACTION_NAVIGATE geo:), plus Waze / Google Maps when installed, minus CarHub itself.
     */
    fun carTargets(ctx: Context, uri: Uri): List<String> {
        val self = ctx.packageName
        val nav = Intent(Intent.ACTION_VIEW, uri).addCategory("androidx.car.app.category.NAVIGATION")
        val carSvc = Intent("androidx.car.app.CarAppService").addCategory("androidx.car.app.category.NAVIGATION")
        val svc = runCatching {
            ctx.packageManager.queryIntentServices(carSvc, 0).mapNotNull { it.serviceInfo?.packageName }
        }.getOrDefault(emptyList())
        val found = (resolve(ctx, nav, self) + svc + PREFERRED.filter { installed(ctx, it) })
        return order(found, self)
    }

    /** Car screen: start the first target that accepts the navigation intent. Returns the package started, or null. */
    fun startOnCar(car: androidx.car.app.CarContext, lat: Double, lon: Double, label: String): String? {
        val uri = geoUri(lat, lon, label)
        for (pkg in carTargets(car, uri)) {
            val i = Intent(androidx.car.app.CarContext.ACTION_NAVIGATE, uri).setPackage(pkg)
            if (runCatching { car.startCarApp(i) }.isSuccess) { Diag.log("Nav", "car navigate -> $pkg"); return pkg }
        }
        Diag.log("Nav", "car navigate: no other navigation app found")
        return null
    }

    /** Phone: explicit Waze / Google Maps / other geo: handler, never CarHub. [viewUri] overrides the geo: URI (e.g. walking directions). */
    fun startOnPhone(ctx: Context, lat: Double, lon: Double, label: String, viewUri: Uri? = null): String? {
        val self = ctx.packageName
        val uri = viewUri ?: geoUri(lat, lon, label)
        val targets = order(resolve(ctx, Intent(Intent.ACTION_VIEW, uri), self) + PREFERRED.filter { installed(ctx, it) }, self)
        for (pkg in targets) {
            val i = Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (runCatching { ctx.startActivity(i) }.isSuccess) return pkg
        }
        // Last resort: a chooser that excludes CarHub (never an unqualified intent, which could land on us).
        if (targets.isEmpty()) {
            val base = Intent(Intent.ACTION_VIEW, geoUri(lat, lon, label))
            val chooser = Intent.createChooser(base, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (android.os.Build.VERSION.SDK_INT >= 24) {
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(android.content.ComponentName(self, "$self.PhoneActivity")))
            }
            if (runCatching { ctx.startActivity(chooser) }.isSuccess) return "chooser"
        }
        Log.w("Nav", "phone navigate: no navigation app")
        return null
    }
}
