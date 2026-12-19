package com.shaymark.aawebview

import android.content.Context

/**
 * 2.39 / 2.44: Settings toggle «⬅️ כפתור «חזרה» במסך מלא» – show the «חזרה» Back button in the Android Auto map action
 * strip also while in fullscreen. Stored in SharedPreferences, default ON (since 2.44; can be turned off in Settings).
 */
object FsBackPref {
    private const val PREFS = "fsback"
    private const val KEY = "enabled"

    fun isEnabled(ctx: Context): Boolean =
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, true)

    fun setEnabled(ctx: Context, on: Boolean) {
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply()
        Diag.log("fsback", "setEnabled=$on")
    }
}
