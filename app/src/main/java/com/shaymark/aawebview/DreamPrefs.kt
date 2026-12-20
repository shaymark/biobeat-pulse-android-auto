package com.shaymark.aawebview

import android.content.Context

/**
 * Persisted preferences and URL builder for the Android TV Virtual Window screensaver (CarHubDreamService).
 * Shared between CarJsBridge (in-app /virtual-window/ page), DreamSettingsActivity (Android TV Settings),
 * and CarHubDreamService itself.
 */
object DreamPrefs {
    private const val PREF_FILE = "carhub_dream_prefs"
    private const val KEY_SCENE = "scene"
    private const val KEY_CLOCK = "show_clock"
    private const val KEY_CYCLE = "auto_cycle"

    const val DEFAULT_SCENE = "aquarium"

    val SCENES: List<String> = listOf("aquarium", "stars", "sky", "lake", "rain", "fireplace")

    val SCENE_OPTIONS: List<Pair<String, String>> = listOf(
        "aquarium" to "🐠 אקווריום עם דגים",
        "stars" to "✨ כוכבים וזוהר צפוני",
        "sky" to "☁️ שמיים ועננים",
        "lake" to "🏞️ אגם בשקיעה",
        "rain" to "🌧️ גשם בחלון",
        "fireplace" to "🔥 אח בוערת",
    )

    data class Config(
        val scene: String = DEFAULT_SCENE,
        val showClock: Boolean = true,
        val autoCycle: Boolean = false,
    )

    fun sanitizeScene(raw: String?): String {
        val norm = raw?.trim()?.lowercase() ?: return DEFAULT_SCENE
        return if (norm in SCENES) norm else DEFAULT_SCENE
    }

    fun load(ctx: Context): Config {
        val sp = ctx.applicationContext.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE)
        return Config(
            scene = sanitizeScene(sp.getString(KEY_SCENE, DEFAULT_SCENE)),
            showClock = sp.getBoolean(KEY_CLOCK, true),
            autoCycle = sp.getBoolean(KEY_CYCLE, false),
        )
    }

    fun save(ctx: Context, scene: String, showClock: Boolean, autoCycle: Boolean) {
        val clean = sanitizeScene(scene)
        ctx.applicationContext.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SCENE, clean)
            .putBoolean(KEY_CLOCK, showClock)
            .putBoolean(KEY_CYCLE, autoCycle)
            .apply()
    }

    fun toJson(cfg: Config): String {
        val clean = sanitizeScene(cfg.scene)
        return "{\"scene\":\"$clean\",\"showClock\":${cfg.showClock},\"autoCycle\":${cfg.autoCycle}}"
    }

    fun buildDreamUrl(baseUrl: String, cfg: Config): String {
        val base = baseUrl.trimEnd('/')
        val clean = sanitizeScene(cfg.scene)
        val clock = if (cfg.showClock) 1 else 0
        val cycle = if (cfg.autoCycle) 1 else 0
        return "$base/virtual-window/?dream=1&scene=$clean&clock=$clock&cycle=$cycle"
    }
}
