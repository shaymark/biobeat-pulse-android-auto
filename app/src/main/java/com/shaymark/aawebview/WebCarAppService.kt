package com.shaymark.aawebview

import android.content.Intent
import androidx.car.app.CarAppService
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator

/** Android Auto entry point. Sideload only, so any host is accepted. */
class WebCarAppService : CarAppService() {
    /** 2.33: start observing CarConnection as soon as Android Auto binds (parking reminder). */
    override fun onCreate() { super.onCreate(); Parking.init(this) }

    override fun createHostValidator(): HostValidator = HostValidator.ALLOW_ALL_HOSTS_VALIDATOR

    override fun onCreateSession(): Session = object : Session() {
        override fun onCreateScreen(intent: Intent): Screen {
            val screen = WebScreen(carContext)
            CarNavigation.onIncoming(carContext, intent)
            return screen
        }

        override fun onNewIntent(intent: Intent) {
            super.onNewIntent(intent)
            CarNavigation.onIncoming(carContext, intent)
        }
    }
}
