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
import androidx.core.graphics.drawable.IconCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

/**
 * A NavigationTemplate whose map surface is entirely the website.
 * The template requires an action strip, so it holds Home (back to the hub) and Reload;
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
            }
            override fun onDestroy(owner: LifecycleOwner) {
                renderer.release()
            }
        })
    }

    override fun onGetTemplate(): Template {
        backExitsFs.isEnabled = renderer.isFullscreen()
        if (renderer.isFullscreen()) {
            // Mirror fullscreen: the page covers the whole surface; one action only (the strip is mandatory).
            val exit = Action.Builder()
                .setIcon(CarIcon.Builder(IconCompat.createWithResource(carContext, R.drawable.ic_fullscreen_exit)).build())
                .setTitle(CarText.create("יציאה"))
                .setOnClickListener { renderer.exitFullscreen() }
                .build()
            return NavigationTemplate.Builder()
                .setActionStrip(ActionStrip.Builder().addAction(exit).build())
                .setMapActionStrip(ActionStrip.Builder().addAction(Action.PAN).build())
                .setPanModeListener { }
                .setBackgroundColor(CarColor.createCustom(0xFF000000.toInt(), 0xFF000000.toInt()))
                .build()
        }
        val reload = Action.Builder()
            .setIcon(CarIcon.Builder(IconCompat.createWithResource(carContext, R.drawable.ic_refresh)).build())
            .setOnClickListener { renderer.reload() }
            .build()
        val home = Action.Builder()
            .setIcon(CarIcon.Builder(IconCompat.createWithResource(carContext, R.drawable.ic_home)).build())
            .setOnClickListener { renderer.goHome() }
            .build()
        // Drag mode toggle: gamepad = drags drive the left joystick (walk), eye = drags look/scroll.
        val walk = renderer.currentMode() == CarWebRenderer.DragMode.WALK
        val mode = Action.Builder()
            .setIcon(CarIcon.Builder(IconCompat.createWithResource(carContext,
                if (walk) R.drawable.ic_walk else R.drawable.ic_look)).build())
            .setOnClickListener { renderer.toggleMode() }
            .build()
        return NavigationTemplate.Builder()
            .setActionStrip(ActionStrip.Builder().addAction(home).addAction(mode).addAction(reload).build())
            .setMapActionStrip(ActionStrip.Builder().addAction(Action.PAN).build())
            .setPanModeListener { }
            .setBackgroundColor(CarColor.createCustom(0xFF000000.toInt(), 0xFF000000.toInt()))
            .build()
    }
}
