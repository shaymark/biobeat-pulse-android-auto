package com.shaymark.aawebview

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.core.app.ServiceCompat

/**
 * In-game voice/video chat support (City Pulse uses WebRTC getUserMedia).
 *
 * - Only our own sites may use the mic/camera (onPermissionRequest checks the origin).
 * - Android permissions are asked on the phone (the car screen cannot show the dialog).
 * - A car app is "background" for Android, so a microphone|camera foreground service keeps
 *   mic/camera access while the app is only on the car screen.
 * - While the page captures audio, the call is routed to the car's Bluetooth hands-free link
 *   (SCO): car microphone in, car speakers out. Without it Android would use the phone.
 */
object MediaSupport {
    private const val TAG = "MediaSupport"
    val TRUSTED_HOSTS = setOf("car-hub-il.vercel.app", "biobeat-car-hub.vercel.app", "biobeat-pulse-city.vercel.app")

    fun isTrusted(url: String?): Boolean =
        url?.let { runCatching { Uri.parse(it).host }.getOrNull() } in TRUSTED_HOSTS

    fun runtimePermissions(): List<String> = buildList {
        add(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 31) add(Manifest.permission.BLUETOOTH_CONNECT)
        if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
        addAll(Geo.permissions())
        // Direct calling is on demand (PhoneCall), never here: a missing grant must not block startup.
    }

    fun has(ctx: Context, p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    fun missing(ctx: Context) = runtimePermissions().filter { !has(ctx, it) }

    /** True while an Android Auto session is showing the site. */
    @Volatile var carActive = false

    // ---- WebView permission prompt (getUserMedia) ----

    open class ChromeClient(
        private val ctx: Context,
        private val inCar: Boolean,
        private val onMissing: (String) -> Unit,
    ) : WebChromeClient() {
        private val main = Handler(Looper.getMainLooper())

        /** navigator.geolocation for our own pages only (the app also pushes fixes itself). */
        override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: android.webkit.GeolocationPermissions.Callback?) {
            callback?.invoke(origin, isTrusted(origin) && Geo.granted(ctx), false)
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            main.post {
                val origin = request.origin?.toString()
                if (!isTrusted(origin)) { Log.w(TAG, "deny media for $origin"); request.deny(); return@post }
                val want = request.resources.toList()
                val grant = want.filter {
                    when (it) {
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> has(ctx, Manifest.permission.RECORD_AUDIO)
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> false   // no camera permission since 2.19 (unused)
                        else -> false
                    }
                }
                val needed = want.filter {
                    it == PermissionRequest.RESOURCE_AUDIO_CAPTURE || it == PermissionRequest.RESOURCE_VIDEO_CAPTURE
                }
                if (grant.size < needed.size) {
                    onMissing(if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in needed &&
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE !in grant) "mic" else "camera")
                }
                // Chromium rejects a partial grant, so the game falls back to sound-only by itself.
                if (grant.isEmpty() || grant.size < needed.size) { request.deny(); return@post }
                if (!inCar) { request.grant(grant.toTypedArray()); return@post }
                // In the car: make sure the mic/camera foreground service is up before capture starts,
                // otherwise Android hands the page a silent microphone / no camera.
                if (CaptureService.running) { request.grant(grant.toTypedArray()); return@post }
                if (!CaptureService.start(ctx)) {
                    onMissing("background"); request.deny(); return@post
                }
                var done = false
                val go = Runnable { if (!done) { done = true; request.grant(grant.toTypedArray()) } }
                CaptureService.onStarted = { main.post(go) }
                main.postDelayed(go, 1500)
            }
        }

        // File picker for <input type=file> on the phone WebView (needed for the sushi tablecloth).
        // Without this, tapping "בחר תמונה" in the app does nothing. The car screen has no file UI.
        private var fileCallback: ValueCallback<Array<android.net.Uri>>? = null
        private var cameraUri: android.net.Uri? = null

        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<android.net.Uri>>?,
            fileChooserParams: FileChooserParams?,
        ): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = filePathCallback
            if (inCar) {
                Log.w(TAG, "file chooser is not available on the car screen")
                fileCallback = null
                filePathCallback?.onReceiveValue(null)
                return true
            }
            val activity = ctx as? Activity
            if (activity == null) {
                fileCallback = null
                filePathCallback?.onReceiveValue(null)
                return false
            }
            // 2.33 «תזכורת חנייה»: <input type=file accept="image/*" capture> opens the camera directly (photo of the parking spot).
            val wantsCamera = fileChooserParams?.isCaptureEnabled == true &&
                fileChooserParams.acceptTypes.orEmpty().any { it.isBlank() || it.startsWith("image") }
            if (wantsCamera) {
                val cam = cameraIntent(activity)
                if (cam != null) {
                    cameraUri = cam.second
                    try {
                        @Suppress("DEPRECATION")
                        activity.startActivityForResult(cam.first, FILE_REQ)
                        return true
                    } catch (e: Exception) { cameraUri = null; Log.w(TAG, "camera not available, file picker instead", e) }
                }
            }
            val intent = try {
                fileChooserParams?.createIntent() ?: imageIntent()
            } catch (e: Exception) {
                imageIntent()
            }
            return try {
                @Suppress("DEPRECATION")
                activity.startActivityForResult(intent, FILE_REQ)
                true
            } catch (e: Exception) {
                Log.w(TAG, "file chooser failed", e)
                fileCallback = null
                filePathCallback?.onReceiveValue(null)
                false
            }
        }

        fun onFileResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
            if (requestCode != FILE_REQ) return false
            val cam = cameraUri; cameraUri = null
            val cb = fileCallback ?: return true
            fileCallback = null
            if (cam != null) { cb.onReceiveValue(if (resultCode == Activity.RESULT_OK) arrayOf(cam) else null); return true }
            cb.onReceiveValue(FileChooserParams.parseResult(resultCode, data))
            return true
        }

        fun cancelFileChooser() {
            cameraUri = null
            fileCallback?.onReceiveValue(null)
            fileCallback = null
        }

        /**
         * 2.36: Handle target="_blank" & user-initiated window.open() in the same WebView,
         * while blocking automatic script popups (and ad-host popups when AdBlocker is enabled).
         */
        override fun onCreateWindow(
            view: WebView?,
            isDialog: Boolean,
            isUserGesture: Boolean,
            resultMsg: android.os.Message?,
        ): Boolean {
            if (!isUserGesture) {
                if (AdBlocker.isEnabled(ctx)) AdBlocker.noteBlocked()
                return false
            }
            val parent = view ?: return false
            val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
            val tmp = WebView(parent.context)
            var handled = false
            val cleanup = Runnable { runCatching { tmp.destroy() } }
            fun routeUrl(u: String?) {
                if (handled || u.isNullOrBlank()) return
                val sch = runCatching { Uri.parse(u).scheme }.getOrNull()
                if (sch != "http" && sch != "https") return
                handled = true
                if (AdBlocker.isAdPopup(u)) {
                    AdBlocker.noteBlocked()
                } else {
                    parent.loadUrl(u)
                }
                main.removeCallbacks(cleanup)
                main.post(cleanup)
            }
            tmp.webViewClient = object : android.webkit.WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: android.webkit.WebResourceRequest): Boolean {
                    routeUrl(request.url?.toString())
                    return true
                }
                override fun onPageStarted(v: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                    routeUrl(url)
                }
            }
            main.postDelayed(cleanup, 5000)
            transport.webView = tmp
            resultMsg.sendToTarget()
            return true
        }
    }

    /** Camera app writing into our FileProvider (cache/camera/); no CAMERA permission needed for ACTION_IMAGE_CAPTURE. */
    private fun cameraIntent(ctx: Context): Pair<Intent, android.net.Uri>? = runCatching {
        val dir = java.io.File(ctx.cacheDir, "camera").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val f = java.io.File(dir, "shot-" + System.currentTimeMillis() + ".jpg")
        val uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
        val i = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        i.clipData = android.content.ClipData.newRawUri("", uri)
        i to uri
    }.onFailure { Log.w(TAG, "camera intent failed", it) }.getOrNull()

    private fun imageIntent(): Intent =
        Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                "image/*", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"
            ))
        }

    private const val FILE_REQ = 92

    // ---- JS hook: tells the app when the page is capturing audio ----

    class JsBridge(private val webView: WebView, private val onCapture: (Boolean) -> Unit) {
        private val main = Handler(Looper.getMainLooper())
        @JavascriptInterface
        fun capture(active: Boolean) {
            main.post { if (isTrusted(webView.url)) onCapture(active) }
        }
    }

    const val JS_NAME = "AAMedia"
    const val JS = """(function(){
if (window.__aamedia) return 'ok';
var md=navigator.mediaDevices; if(!md||!md.getUserMedia||!window.AAMedia) return 'none';
window.__aamedia=1;
var live=new Set(), last=false;
function upd(){ var a=0; live.forEach(function(t){ if(t.readyState==='live') a++; else live.delete(t); });
  var on=a>0; if(on!==last){ last=on; try{AAMedia.capture(on);}catch(e){} } }
var orig=md.getUserMedia.bind(md);
md.getUserMedia=function(c){ return orig(c).then(function(s){
  s.getAudioTracks().forEach(function(t){ live.add(t); t.addEventListener('ended',upd); }); upd(); return s; }); };
var stop=MediaStreamTrack.prototype.stop;
MediaStreamTrack.prototype.stop=function(){ stop.call(this); if(live.has(this)) setTimeout(upd,0); };
setInterval(upd,3000);
return 'ok';
})()"""

    // ---- Audio route: car hands-free (Bluetooth SCO) while capturing ----

    object Route {
        private val main = Handler(Looper.getMainLooper())
        var toCar = false; private set

        /** Returns true if the car's hands-free link was selected. */
        fun start(ctx: Context): Boolean {
            val am = ctx.getSystemService(AudioManager::class.java) ?: return false
            toCar = try {
                am.mode = AudioManager.MODE_IN_COMMUNICATION
                if (Build.VERSION.SDK_INT >= 31) {
                    val dev = am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
                        ?: am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLE_HEADSET }
                    dev != null && am.setCommunicationDevice(dev)
                } else {
                    @Suppress("DEPRECATION")
                    if (am.isBluetoothScoAvailableOffCall) { am.startBluetoothSco(); am.isBluetoothScoOn = true; true } else false
                }
            } catch (e: Exception) { Log.w(TAG, "route to car failed", e); false }
            Log.i(TAG, "call audio -> ${if (toCar) "car hands-free" else "phone default"}")
            return toCar
        }

        /** WebView may reset the route right after it opens the mic; apply it again a moment later. */
        fun startWithRetry(ctx: Context, onResult: (Boolean) -> Unit) {
            onResult(start(ctx))
            main.postDelayed({ if (active) start(ctx) }, 800)
            main.postDelayed({ if (active) onResult(start(ctx)) }, 2500)
        }
        var active = false

        fun stop(ctx: Context) {
            active = false
            val am = ctx.getSystemService(AudioManager::class.java) ?: return
            try {
                if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice()
                else @Suppress("DEPRECATION") { am.isBluetoothScoOn = false; am.stopBluetoothSco() }
                am.mode = AudioManager.MODE_NORMAL
            } catch (e: Exception) { Log.w(TAG, "route reset failed", e) }
            toCar = false
        }
    }

    // ---- Phone notification shown when something needs the phone ----

    private const val CH = "media"
    fun channel(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 26) ctx.getSystemService(NotificationManager::class.java)
            ?.createNotificationChannel(NotificationChannel(CH, "In-game chat", NotificationManager.IMPORTANCE_LOW))
    }

    private fun openPhoneApp(ctx: Context): PendingIntent = PendingIntent.getActivity(
        ctx, 0, Intent(ctx, PhoneActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun notifyOpenPhone(ctx: Context, text: String) {
        if (Build.VERSION.SDK_INT >= 33 && !has(ctx, Manifest.permission.POST_NOTIFICATIONS)) return
        channel(ctx)
        val n = builder(ctx).setContentTitle("Car Hub").setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(openPhoneApp(ctx)).setAutoCancel(true).build()
        ctx.getSystemService(NotificationManager::class.java)?.notify(2, n)
    }

    @Suppress("DEPRECATION")
    fun builder(ctx: Context): Notification.Builder =
        (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CH) else Notification.Builder(ctx))
            .setSmallIcon(R.drawable.ic_stat_carhub)

    // ---- Foreground service that keeps mic/camera usable from the car ----

    class CaptureService : Service() {
        override fun onBind(intent: Intent?): IBinder? = null

        override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
            if (intent?.action == ACTION_STOP) { stopNow(); return START_NOT_STICKY }
            var types = 0
            if (Build.VERSION.SDK_INT >= 30) {
                if (has(this, Manifest.permission.RECORD_AUDIO)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                if (types == 0) { stopSelf(); return START_NOT_STICKY }
            }
            channel(this)
            val n = builder(this).setContentTitle("Car Hub")
                .setContentText("Microphone ready for in-game chat in the car")
                .setContentIntent(openPhoneApp(this)).setOngoing(true).build()
            try {
                ServiceCompat.startForeground(this, 1, n, types)
                running = true
                onStarted?.invoke(); onStarted = null
            } catch (e: Exception) {
                Log.w(TAG, "foreground start refused", e); running = false; stopSelf()
            }
            return START_NOT_STICKY
        }

        private fun stopNow() {
            running = false
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
        }

        override fun onDestroy() { running = false; super.onDestroy() }

        companion object {
            private const val ACTION_STOP = "stop"
            @Volatile var running = false
            var onStarted: (() -> Unit)? = null

            /** Returns false if Android refused to start it (app in background). */
            fun start(ctx: Context): Boolean {
                if (running) return true
                if (!has(ctx, Manifest.permission.RECORD_AUDIO)) return false
                return try {
                    val i = Intent(ctx, CaptureService::class.java)
                    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
                    true
                } catch (e: Exception) { Log.w(TAG, "startForegroundService refused", e); false }
            }

            fun stop(ctx: Context) {
                if (!running) return
                try { ctx.startService(Intent(ctx, CaptureService::class.java).setAction(ACTION_STOP)) }
                catch (e: Exception) { ctx.stopService(Intent(ctx, CaptureService::class.java)) }
                running = false
            }
        }
    }
}
