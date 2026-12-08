package com.shaymark.aawebview

import android.content.Intent
import androidx.car.app.CarAppService
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator

/** Android Auto entry point. Sideload only, so any host is accepted. */
class WebCarAppService : CarAppService() {
    override fun createHostValidator(): HostValidator = HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    override fun onCreate() {
        super.onCreate()
        MirrorRotation.recover(this)   // 2.27: undo a forced landscape left by a killed process
    }

    override fun onCreateSession(): Session = object : Session() {
        override fun onCreateScreen(intent: Intent): Screen = WebScreen(carContext)
    }
}
