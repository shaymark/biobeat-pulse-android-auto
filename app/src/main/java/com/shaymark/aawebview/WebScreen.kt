package com.shaymark.aawebview

import androidx.activity.OnBackPressedCallback
import androidx.car.app.AppManager
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
import androidx.car.app.model.CarText
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.NavigationTemplate
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

/**
 * A NavigationTemplate whose map surface is entirely the website.
 * The template requires an action strip: Home (back to the hub), drag mode, Reload and ⛶ fullscreen;
 * the map action strip holds only PAN, which is what makes the host forward drag gestures.
 */
class WebScreen(carContext: CarContext) : Screen(carContext) {
    private val renderer = CarWebRenderer(carContext) { invalidate() }

    /** Car Back leaves mirror fullscreen first (enabled only while fullscreen). */
    private val backExitsFs = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() { renderer.exitFullscreen() }
    }

    init {
        carContext.onBackPressedDispatcher.addCallback(this, backExitsFs)
        lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onCreate(owner: LifecycleOwner) {
                carContext.getCarService(AppManager::class.java).setSurfaceCallback(renderer)
                Analytics.sessionStart(carContext, "car")   // car connected (anonymous, only with consent + token)
                Parking.init(carContext); Parking.carStarted("screen")   // 2.33: fallback next to CarConnection
            }
            override fun onDestroy(owner: LifecycleOwner) {
                renderer.release()
                Parking.carEnded("screen")   // 2.33 «תזכורת חנייה»: fallback next to CarConnection
                Analytics.sessionEnd(carContext, "car")
            }
        })
    }

    /**
     * Action icons are sent as bitmaps, not resource ids: the Android Auto host caches resource icons by id across app
     * updates, so when 2.20 added a drawable (ids shifted by one) Home showed a stale square. Bitmaps carry no id.
     */
    private val icons = HashMap<Int, CarIcon>()
    private fun icon(res: Int): CarIcon = icons.getOrPut(res) {
        val px = 96
        val d = ContextCompat.getDrawable(carContext, res)
        if (d == null) CarIcon.Builder(IconCompat.createWithResource(carContext, res)).build() else {
            val bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
            d.setBounds(0, 0, px, px); d.draw(Canvas(bmp))
            CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build()
        }
    }

    override fun onGetTemplate(): Template {
        backExitsFs.isEnabled = renderer.isFullscreen()
        // 2.37: «חזרה» (Back) lives in the map action strip (the secondary strip): the main strip already holds its
        // 4 allowed actions (Home, drag mode, Reload, fullscreen). PAN stays, so the host keeps forwarding drags.
        val back = Action.Builder()
            .setIcon(icon(R.drawable.ic_back))
            .setOnClickListener { renderer.goBack() }
            .build()
        if (renderer.isFullscreen()) {
            // Mirror fullscreen: the page covers the whole surface; one action only (the strip is mandatory).
            // 2.26: icon only (no «יציאה» title) so the floating button is smaller in true fullscreen.
            val exit = Action.Builder()
                .setIcon(icon(R.drawable.ic_fullscreen_exit))
                .setOnClickListener { renderer.exitFullscreen() }
                .build()
            return NavigationTemplate.Builder()
                .setActionStrip(ActionStrip.Builder().addAction(exit).build())
                // 2.39: Settings «כפתור «חזרה» במסך מלא» (default off) adds «חזרה» next to PAN in fullscreen.
                .setMapActionStrip(
                    if (FsBackPref.isEnabled(carContext)) ActionStrip.Builder().addAction(back).addAction(Action.PAN).build()
                    else ActionStrip.Builder().addAction(Action.PAN).build()
                )
                .setPanModeListener { }
                .setBackgroundColor(CarColor.createCustom(0xFF000000.toInt(), 0xFF000000.toInt()))
                .build()
        }
        val reload = Action.Builder()
            .setIcon(icon(R.drawable.ic_refresh))
            .setOnClickListener { renderer.reload() }
            .build()
        val home = Action.Builder()
            .setIcon(icon(R.drawable.ic_home))
            .setOnClickListener { renderer.goHome() }
            .build()
        // 2.21: ⛶ = true fullscreen for whatever page is showing (4th and last slot: NavigationTemplate allows 4 actions).
        val full = Action.Builder()
            .setIcon(icon(R.drawable.ic_fullscreen))
            .setOnClickListener { renderer.enterFullscreen() }
            .build()
        // Drag mode toggle: gamepad = drags drive the left joystick (walk), eye = drags look/scroll.
        val walk = renderer.currentMode() == CarWebRenderer.DragMode.WALK
        val mode = Action.Builder()
            .setIcon(icon(if (walk) R.drawable.ic_walk else R.drawable.ic_look))
            .setOnClickListener { renderer.toggleMode() }
            .build()
        return NavigationTemplate.Builder()
            .setActionStrip(ActionStrip.Builder().addAction(home).addAction(mode).addAction(reload).addAction(full).build())
            .setMapActionStrip(ActionStrip.Builder().addAction(back).addAction(Action.PAN).build())
            .setPanModeListener { }
            .setBackgroundColor(CarColor.createCustom(0xFF000000.toInt(), 0xFF000000.toInt()))
            .build()
    }
}
