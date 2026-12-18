package com.shaymark.aawebview

import android.content.Context

/**
 * 2.39: Settings toggle «⬅️ כפתור «חזרה» במסך מלא» – show the «חזרה» Back button in the Android Auto map action strip
 * also while in fullscreen. Stored in SharedPreferences, default OFF (fullscreen keeps only the exit icon + PAN).
 */
object FsBackPref {
    private const val PREFS = "fsback"
    private const val KEY = "enabled"

    fun isEnabled(ctx: Context): Boolean =
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)

    fun setEnabled(ctx: Context, on: Boolean) {
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply()
        Diag.log("fsback", "setEnabled=$on")
    }
}
