package com.shaymark.aawebview

import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.ScreenManager
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template

/** 2.52: shelter navigation inside Android Auto. The car path never starts a phone activity. */
object CarNavigation {
    data class Spec(val action: String, val uri: String, val pkg: String?)

    fun carGeoUri(lat: Double, lon: Double): String {
        require(lat.isFinite() && lon.isFinite() && lat in -90.0..90.0 && lon in -180.0..180.0)
        return "geo:0,0?q=$lat,$lon"
    }

    fun carSpec(lat: Double, lon: Double, pkg: String?, self: String = "com.shaymark.aawebview"): Spec {
        require(pkg == null || (pkg.isNotBlank() && pkg != self)) { "Car Hub must not be the navigation target" }
        return Spec(CarContext.ACTION_NAVIGATE, carGeoUri(lat, lon), pkg)
    }

    fun phoneSpec(lat: Double, lon: Double, pkg: String): Spec {
        carGeoUri(lat, lon) // validate
        require(pkg == NavTarget.WAZE || pkg == NavTarget.MAPS)
        val uri = if (pkg == NavTarget.WAZE) NavTarget.urisFor(pkg, lat, lon, "").first()
            else NavTarget.googleMapsUris(lat, lon).first()
        return Spec(Intent.ACTION_VIEW, uri, pkg)
    }

    /** Explicit app first, then the host's default navigation (no package). */
    fun carAttempts(lat: Double, lon: Double, pkg: String, self: String = "com.shaymark.aawebview"): List<Spec> =
        listOf(carSpec(lat, lon, pkg, self), carSpec(lat, lon, null, self))

    fun <T> build(spec: Spec, create: (String, String) -> T, setPackage: (T, String) -> Unit): T {
        val intent = create(spec.action, spec.uri)
        spec.pkg?.let { setPackage(intent, it) }
        return intent
    }

    fun intent(spec: Spec): Intent = build(spec, { a, u -> Intent(a, Uri.parse(u)) }, { i, p -> i.setPackage(p) })

    fun dispatch(attempts: List<Spec>, self: String, send: (Spec) -> Unit, onError: (Spec, Throwable) -> Unit = { _, _ -> }): Spec? {
        for (s in attempts) {
            if (s.pkg == self) continue
            try {
                send(s)
                return s
            } catch (e: Exception) {
                onError(s, e)
            }
        }
        return null
    }

    fun isShelterPage(url: String?): Boolean {
        val path = runCatching { java.net.URI(url ?: return false).path }.getOrNull() ?: return false
        return path == "/shelter" || path == "/shelter/" || path == "/shelter/index.html" ||
            path.endsWith("/assets/hub/shelter/index.html")
    }

    fun parseDestination(action: String?, data: String?): Pair<Double, Double>? {
        if (action != CarContext.ACTION_NAVIGATE || data == null || !data.startsWith("geo:")) return null
        val rest = data.removePrefix("geo:")
        val base = rest.substringBefore('?')
        val query = rest.substringAfter('?', "")
        val q = query.split('&').firstOrNull { it.startsWith("q=") }?.removePrefix("q=")
            ?.replace("%2C", ",", ignoreCase = true)
        for (candidate in listOfNotNull(q, base)) {
            val parts = candidate.split(',')
            if (parts.size != 2) continue
            val lat = parts[0].trim().toDoubleOrNull() ?: continue
            val lon = parts[1].trim().toDoubleOrNull() ?: continue
            if (lat.isFinite() && lon.isFinite() && lat in -90.0..90.0 && lon in -180.0..180.0) return lat to lon
        }
        return null
    }

    fun choices(installed: List<String>, self: String): List<String> =
        installed.distinct().filter { (it == NavTarget.WAZE || it == NavTarget.MAPS) && it != self }

    fun start(car: CarContext, lat: Double, lon: Double, pkg: String) {
        val sent = dispatch(
            carAttempts(lat, lon, pkg, car.packageName), car.packageName,
            send = { car.startCarApp(intent(it)) },
            onError = { s, e -> Diag.log("Nav", "car startCarApp failed (${s.pkg ?: "default"}): ${e.javaClass.simpleName}: ${e.message?.take(120)}") },
        )
        if (sent != null) {
            Diag.log("Nav", "car startCarApp -> ${sent.pkg ?: "default"} (${sent.uri})")
            return
        }
        showChooser(car, lat, lon, "לא ניתן היה לפתוח את הניווט. בחרו אפשרות.")
    }

    /** If Android Auto hands a navigation request back to Car Hub, show choices instead of silently absorbing it or looping. */
    fun onIncoming(car: CarContext, intent: Intent?) {
        val dest = runCatching { parseDestination(intent?.action, intent?.dataString) }.getOrNull() ?: return
        Diag.log("Nav", "car navigation returned to Car Hub; showing chooser")
        Handler(Looper.getMainLooper()).post {
            showChooser(car, dest.first, dest.second, "הניווט חזר ל־Car Hub. בחרו אפליקציית ניווט.")
        }
    }

    private fun showChooser(car: CarContext, lat: Double, lon: Double, titleText: String) {
        runCatching {
            val sm = car.getCarService(ScreenManager::class.java)
            if (sm.top is ChooserScreen) return
            sm.push(ChooserScreen(car, lat, lon, titleText))
        }.onFailure {
            Diag.log("Nav", "car chooser failed: ${it.javaClass.simpleName}")
            runCatching { CarToast.makeText(car, "לא ניתן היה לפתוח את הניווט ברכב", CarToast.LENGTH_LONG).show() }
        }
    }

    private class ChooserScreen(
        car: CarContext,
        private val lat: Double,
        private val lon: Double,
        private val heading: String,
    ) : Screen(car) {
        override fun onGetTemplate(): Template {
            val car = carContext
            val installed = listOf(NavTarget.WAZE, NavTarget.MAPS).filter { p ->
                runCatching { car.packageManager.getApplicationInfo(p, 0).enabled }.getOrDefault(false)
            }
            val list = ItemList.Builder()
            fun row(title: String, text: String, pkg: String?) {
                list.addItem(Row.Builder().setTitle(title).addText(text).setOnClickListener {
                    val ok = dispatch(listOf(carSpec(lat, lon, pkg, car.packageName)), car.packageName,
                        send = { car.startCarApp(intent(it)) },
                        onError = { _, e -> Diag.log("Nav", "car chooser (${pkg ?: "default"}) failed: ${e.javaClass.simpleName}") })
                    if (ok != null) finish()
                    else runCatching {
                        CarToast.makeText(car, "לא ניתן לפתוח את האפשרות הזו ברכב. אפשר לפתוח את אפליקציית הניווט מתפריט Android Auto.", CarToast.LENGTH_LONG).show()
                    }
                }.build())
            }
            // Rows are built above; the default host navigation is always offered last.
            for (p in choices(installed, car.packageName)) {
                row(if (p == NavTarget.WAZE) "Waze" else "Google Maps", "פתיחה מתוך Android Auto", p)
            }
            row("אפליקציית הניווט של Android Auto", "העברת היעד לאפליקציית ברירת המחדל ברכב", null)
            return ListTemplate.Builder().setTitle(heading).setHeaderAction(Action.BACK).setSingleList(list.build()).build()
        }
    }
}
