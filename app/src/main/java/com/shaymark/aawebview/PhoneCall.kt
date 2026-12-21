package com.shaymark.aawebview

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityOptions
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.view.Display
import android.widget.Toast
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import org.json.JSONObject

/**
 * 2.49 «טלפון» speed-dial: one tap places a call from the car screen.
 *
 * Bridge (window.AACar): callNumber(phone), callAccess(), requestCallAccess().
 * - The number is sanitized (digits, a leading '+', '*' and '#'; spaces, dashes and parentheses stripped).
 * - CALL_PHONE granted: ACTION_CALL on the phone display (same DEFAULT_DISPLAY launch as [NavTarget], so Android 14+
 *   Android Auto does not throw SecurityException) and a short «מחייג...» toast.
 * - CALL_PHONE not granted: ACTION_DIAL on the phone display, and the permission is requested on the phone
 *   ([requestAccess], same shape as [MicClip.requestAccess]). It is never part of startup permissions.
 */
object PhoneCall {
    private const val TAG = "PhoneCall"
    const val REQ = 43
    const val EXTRA_ASK = "askCall"
    private const val TOAST = "מחייג..."
    private const val MAX_LEN = 40

    data class Plan(
        val ok: Boolean,
        val how: String? = null,
        val perm: String? = null,
        val error: String? = null,
        val number: String? = null,
    ) {
        fun json(): String = outcomeJson(ok, how, perm, error)
    }

    /**
     * JSON used by the bridge. Built by hand so the key order is stable
     * ({"ok":true,"how":"call","perm":"granted"} / {"ok":true,"how":"dial","perm":"denied"}).
     * [how], [perm] and [error] are short tokens this object chooses itself.
     */
    fun outcomeJson(ok: Boolean, how: String?, perm: String?, error: String?): String {
        val b = StringBuilder()
        b.append("{\"ok\":").append(if (ok) "true" else "false")
        if (how != null) b.append(",\"how\":\"").append(how).append('"')
        if (perm != null) b.append(",\"perm\":\"").append(perm).append('"')
        if (error != null) b.append(",\"error\":\"").append(error).append('"')
        b.append('}')
        return b.toString()
    }

    /**
     * Digits, one leading '+', and '*'/'#' anywhere. Spaces, dashes and parentheses are removed.
     * A `tel:` prefix and percent-encoding (`%23` -> `#`, `%2B` -> `+`) are accepted.
     * Empty, letter-containing, or otherwise invalid input returns null.
     */
    fun sanitize(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        var s = raw.trim()
        if (s.length >= 4 && s.regionMatches(0, "tel:", 0, 4, ignoreCase = true)) s = s.substring(4).trim()
        if (s.isEmpty()) return null
        s = percentDecode(s)
        val sb = StringBuilder(s.length)
        for (ch in s) {
            when {
                ch in '0'..'9' -> sb.append(ch)
                ch == '+' && sb.isEmpty() -> sb.append(ch)
                ch == '*' || ch == '#' -> sb.append(ch)
                isSeparator(ch) -> {}
                else -> return null
            }
        }
        val out = sb.toString()
        if (out.isEmpty() || out.length > MAX_LEN) return null
        if (out.none { it in '0'..'9' }) return null
        return out
    }

    /** Rebuild a tel: URI that [Uri.parse] will not split on '#'. */
    fun telUriString(number: String): String {
        val b = StringBuilder("tel:")
        for (ch in number) {
            when (ch) {
                in '0'..'9', '+', '*' -> b.append(ch)
                '#' -> b.append("%23")
                else -> b.append('%').append(ch.code.toString(16).uppercase().padStart(2, '0'))
            }
        }
        return b.toString()
    }

    /**
     * Scheme-specific part of a tel: URI, putting a '#' fragment back (Uri.parse treats '#' as a fragment)
     * and dropping `;phone-context` / query parameters.
     */
    fun rawFromTelParts(schemeSpecific: String?, fragment: String?): String {
        val ssp = schemeSpecific ?: return ""
        val withHash = if (!fragment.isNullOrEmpty()) "$ssp#$fragment" else ssp
        return withHash.substringBefore(';').substringBefore('?').trim()
    }

    /** What [place] will do for this number and permission, before any Intent is fired. */
    fun plan(raw: String?, granted: Boolean): Plan {
        val n = sanitize(raw) ?: return Plan(ok = false, error = "bad-number")
        return if (granted) Plan(true, how = "call", perm = "granted", number = n)
        else Plan(true, how = "dial", perm = "denied", number = n)
    }

    fun granted(ctx: Context) = MediaSupport.has(ctx, Manifest.permission.CALL_PHONE)

    fun accessJson(ctx: Context): String {
        val ok = granted(ctx)
        return JSONObject()
            .put("call", ok)
            .put("perm", if (ok) "granted" else "denied")
            .put("asked", prefs(ctx).getBoolean("asked", false))
            .put("ver", BuildConfig.VERSION_NAME)
            .put("sdk", Build.VERSION.SDK_INT)
            .toString()
    }

    /**
     * Place the call (or open the dialer). Must run on the main thread.
     * Success: {"ok":true,"how":"call","perm":"granted"} or {"ok":true,"how":"dial","perm":"denied"}.
     * Invalid number: {"ok":false,"error":"bad-number"}. Launch failure adds "error":"launch".
     */
    fun place(ctx: Context, raw: String?, car: CarContext?): String {
        val p = plan(raw, granted(ctx))
        val number = p.number ?: return p.json()
        val action = if (p.how == "call") Intent.ACTION_CALL else Intent.ACTION_DIAL
        // Intent(ACTION_CALL, Uri.parse("tel:$sanitized")) on the phone display. '#' is encoded first.
        val intent = Intent(action, Uri.parse(telUriString(number)))
        val launched = startOnPhoneDisplay(ctx, intent)
        if (!launched) return outcomeJson(false, p.how, p.perm, "launch")
        if (p.how == "call") showCalling(ctx, car)
        else requestAccess(ctx)
        Diag.init(ctx)
        Diag.log("Call", "how=${p.how} perm=${p.perm}")
        return p.json()
    }

    /** Ask for CALL_PHONE on the phone. A dialog needs an Activity; from the car a notification is posted too. */
    fun requestAccess(ctx: Context, why: String = "כדי לחייג בלחיצה אחת: פתחו את Car Hub בטלפון ואשרו חיוג") {
        val app = ctx.applicationContext
        if (granted(app)) return
        val act = PhoneActivity.current
        if (act != null && PhoneActivity.visible) { ask(act); return }
        runCatching {
            app.startActivity(Intent(app, PhoneActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_ASK, true))
        }.onFailure { Log.w(TAG, "open phone screen failed", it) }
        MediaSupport.notifyOpenPhone(app, why)
    }

    fun ask(act: Activity) {
        if (granted(act)) return
        val p = prefs(act)
        val asked = p.getBoolean("asked", false)
        val blocked = asked && !act.shouldShowRequestPermissionRationale(Manifest.permission.CALL_PHONE) && p.getInt("denied", 0) >= 1
        if (blocked) { openAppSettings(act); return }
        p.edit().putBoolean("asked", true).apply()
        act.requestPermissions(arrayOf(Manifest.permission.CALL_PHONE), REQ)
    }

    /** Remember a refusal so the next ask opens the app's settings page instead of a dialog Android will not show. */
    fun onResult(act: Activity) {
        val p = prefs(act)
        if (!granted(act)) p.edit().putInt("denied", p.getInt("denied", 0) + 1).apply()
        else p.edit().putInt("denied", 0).apply()
    }

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("call", Context.MODE_PRIVATE)

    private fun openAppSettings(ctx: Context) = runCatching {
        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }.onFailure { Log.w(TAG, "open app settings failed", it) }

    /**
     * Start [intent] on the phone display. Application context is not the car display context, and on API 26+
     * the launch display is DEFAULT_DISPLAY (required by Android Auto on Android 14+; see [NavTarget]).
     */
    @SuppressLint("MissingPermission")
    private fun startOnPhoneDisplay(ctx: Context, intent: Intent): Boolean {
        val app = ctx.applicationContext ?: ctx
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            if (Build.VERSION.SDK_INT >= 26) {
                val opts = ActivityOptions.makeBasic().setLaunchDisplayId(Display.DEFAULT_DISPLAY)
                app.startActivity(intent, opts.toBundle())
            } else {
                app.startActivity(intent)
            }
            true
        }.getOrElse {
            Log.w(TAG, "launch failed ${intent.action}", it)
            Diag.init(ctx)
            Diag.log("Call", "launch failed ${intent.action}: ${it.javaClass.simpleName}")
            false
        }
    }

    private fun showCalling(ctx: Context, car: CarContext?) {
        if (car != null) {
            val shown = runCatching { CarToast.makeText(car, TOAST, CarToast.LENGTH_SHORT).show(); true }.getOrDefault(false)
            if (shown) return
        }
        runCatching { Toast.makeText(ctx.applicationContext, TOAST, Toast.LENGTH_SHORT).show() }
    }

    private fun isSeparator(ch: Char): Boolean =
        ch.isWhitespace() || ch == '-' || ch == '(' || ch == ')' ||
            ch == '\u2010' || ch == '\u2011' || ch == '\u2012' || ch == '\u2013' || ch == '\u2014' || ch == '\u2212' ||
            ch == '\u200E' || ch == '\u200F' || ch in '\u202A'..'\u202E'

    /** Percent-decode without turning a leading '+' into a space (URLDecoder would). */
    private fun percentDecode(s: String): String {
        if ('%' !in s) return s
        val out = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '%' && i + 2 < s.length) {
                val v = s.substring(i + 1, i + 3).toIntOrNull(16)
                if (v != null) { out.append(v.toChar()); i += 3; continue }
            }
            out.append(c)
            i++
        }
        return out.toString()
    }
}
