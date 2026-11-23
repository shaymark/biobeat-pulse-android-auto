package com.shaymark.aawebview

import androidx.car.app.AppManager
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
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

    init {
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
