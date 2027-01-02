package com.shaymark.aawebview

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/** Phone launcher used for testing: the same single URL, fullscreen and immersive. */
class PhoneActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var chrome: MediaSupport.ChromeClient
    private var detachCar: (() -> Unit)? = null

    companion object {
        @Volatile var visible = false
        @Volatile var current: PhoneActivity? = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = this
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        webView = WebView(this)
        chrome = MediaSupport.ChromeClient(this, inCar = false) { askPermissions() }
        WebSetup.configure(webView, null, chrome)
        detachCar = CarJsBridge.attach(this, webView)
        if (intent?.getBooleanExtra(MediaLibrary.EXTRA_ASK, false) == true) MediaLibrary.ask(this)
        else if (intent?.getBooleanExtra(MicClip.EXTRA_ASK, false) == true) MicClip.ask(this)
        else if (intent?.getBooleanExtra(PhoneCall.EXTRA_ASK, false) == true) PhoneCall.ask(this)
        else askPermissions()
        setContentView(webView)
        Parking.init(this)
        val open = openPath(intent)
        if (open != null) webView.loadUrl(open)
        else if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        else webView.loadUrl(WebSetup.START_URL)
        hideSystemBars()
    }

    private fun hideSystemBars() {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    /** Mic/camera/Bluetooth/notifications for in-game chat; asked here because the car cannot show the dialog. */
    private fun askPermissions() {
        val m = MediaSupport.missing(this)
        if (m.isNotEmpty()) requestPermissions(m.toTypedArray(), 7)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        MicClip.onResult(this)
        if (requestCode == MediaLibrary.REQ) { MediaLibrary.onResult(this); return }
        if (requestCode == PhoneCall.REQ) { PhoneCall.onResult(this); return }
        armCarChat()
        DistanceTimer.kick(this)
        Parking.init(this)
    }

    /** «מהטלפון» tile asked for music/video access while this screen was already open. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getBooleanExtra(MediaLibrary.EXTRA_ASK, false)) MediaLibrary.ask(this)
        if (intent.getBooleanExtra(MicClip.EXTRA_ASK, false)) MicClip.ask(this)
        if (intent.getBooleanExtra(PhoneCall.EXTRA_ASK, false)) PhoneCall.ask(this)
        if (intent.getBooleanExtra(DistanceTimer.EXTRA_ASK, false)) askPermissions()
        openPath(intent)?.let { webView.loadUrl(it) }
    }

    /** 2.33: the parking notification opens /parking/ (only that path is accepted). */
    private fun openPath(i: Intent?): String? {
        val p = i?.getStringExtra(Parking.EXTRA_OPEN) ?: return null
        i.removeExtra(Parking.EXTRA_OPEN)
        if (!Regex("^/parking/(\\?pick=1)?$").matches(p)) return null
        return WebSetup.START_URL.trimEnd('/') + p
    }

    /** Started while this screen is visible, the service keeps mic/camera usable from the car afterwards. */
    private fun armCarChat() {
        Geo.start(this)
        if (MediaSupport.carActive) {
            MediaSupport.CaptureService.start(this)
            Geo.LocationService.start(this)
        }
    }

    override fun onResume() { super.onResume(); visible = true; OrefAlerts.kick(); webView.onResume(); armCarChat(); DistanceTimer.kick(this); Analytics.sessionStart(this, "phone") }
    override fun onPause() {
        Analytics.sessionEnd(this, "phone")
        visible = false
        webView.onPause()
        WebSetup.flushCookies()
        if (!MediaSupport.carActive) { Geo.stop(); Speech.stop() }
        super.onPause()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // 2.37: same Back rules as the car's «חזרה» button (external site -> history back -> /browser/;
        // hub page whose previous entry is an external site -> hub home, never back into the external site).
        if (BackNav.apply(webView, WebSetup.START_URL, carScreen = false) == BackNav.Step.NONE) super.onBackPressed()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (!chrome.onFileResult(requestCode, resultCode, data)) {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
        }
    }

    override fun onDestroy() {
        chrome.cancelFileChooser()
        detachCar?.invoke()
        if (current === this) current = null
        webView.destroy()
        super.onDestroy()
    }
}
