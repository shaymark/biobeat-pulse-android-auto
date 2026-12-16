package com.shaymark.aawebview

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import org.json.JSONObject

/**
 * 2.34 «יש גרסה חדשה»: the hub's update notice (/common/update.js) asks to open the site's download page ON THE PHONE
 * (AACar.openOnPhone). Android Auto cannot open a browser on the car display, so:
 *  - request from the phone screen of the app (PhoneActivity visible): open the phone's browser directly;
 *  - request from the car screen: post a phone notification «Car Hub – יש גרסה חדשה» whose tap opens the download page
 *    in the phone's browser (a background activity start is blocked on Android 10+, so the notification is the reliable path).
 * Only the Car Hub site (https://car-hub-il.vercel.app/..., legacy host too) may be opened; anything else -> the download page.
 */
object UpdateNotice {
    const val PAGE = "https://car-hub-il.vercel.app/download/"
    private const val CH = "updates"
    private const val N_ID = 34

    /** The URL to open: the requested one if it is on the Car Hub site, else the download page. */
    fun safeUrl(url: String?): String {
        val u = url?.trim().orEmpty()
        if (u.length > 300) return PAGE
        val p = runCatching { Uri.parse(u) }.getOrNull() ?: return PAGE
        val host = p.host?.lowercase() ?: return PAGE
        return if (p.scheme == "https" && host in HubRules.HOSTS) u else PAGE
    }

    private fun browser(url: String) = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        .addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    private fun notifOk(ctx: Context) = Build.VERSION.SDK_INT < 33 || MediaSupport.has(ctx, android.Manifest.permission.POST_NOTIFICATIONS)

    /** Returns {ok, how: browser|notification|none, notif: bool}. Call on the main thread. */
    fun open(ctx: Context, url: String?): String {
        val app = ctx.applicationContext
        val target = safeUrl(url)
        val out = JSONObject().put("url", target)
        if (PhoneActivity.visible) {
            val ok = runCatching { (PhoneActivity.current ?: app).startActivity(browser(target)) }.isSuccess
            if (ok) return out.put("ok", true).put("how", "browser").put("notif", false).toString()
        }
        var posted = false
        if (notifOk(app)) posted = runCatching {
            if (Build.VERSION.SDK_INT >= 26) app.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
                NotificationChannel(CH, "עדכון גרסה", NotificationManager.IMPORTANCE_HIGH))
            val pi = PendingIntent.getActivity(app, N_ID, browser(target), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val text = "לחצו כאן כדי לפתוח את דף ההורדה של Car Hub בדפדפן ולהוריד את הגרסה החדשה."
            @Suppress("DEPRECATION")
            val b = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(app, CH) else Notification.Builder(app))
                .setSmallIcon(R.drawable.ic_stat_carhub)
                .setContentTitle("🆕 Car Hub – יש גרסה חדשה")
                .setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi).setAutoCancel(true)
                .addAction(Notification.Action.Builder(null, "פתח את דף ההורדה", pi).build())
            app.getSystemService(NotificationManager::class.java)?.notify(N_ID, b.build())
            true
        }.getOrDefault(false)
        return out.put("ok", posted).put("how", if (posted) "notification" else "none").put("notif", posted).toString()
    }
}
