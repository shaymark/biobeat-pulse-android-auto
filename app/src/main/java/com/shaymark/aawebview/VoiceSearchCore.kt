package com.shaymark.aawebview

/**
 * 2.51 voice search – pure logic (JVM-tested), no Android types.
 * Hebrew (he-IL) first; English (en-US) is tried once when Hebrew is not supported or nothing was understood.
 */
object VoiceSearchCore {
    const val HE = "he-IL"
    const val EN = "en-US"
    const val MAX_LEN = 80

    // android.speech.SpeechRecognizer error codes
    const val ERROR_NETWORK_TIMEOUT = 1
    const val ERROR_NETWORK = 2
    const val ERROR_AUDIO = 3
    const val ERROR_SERVER = 4
    const val ERROR_CLIENT = 5
    const val ERROR_SPEECH_TIMEOUT = 6
    const val ERROR_NO_MATCH = 7
    const val ERROR_RECOGNIZER_BUSY = 8
    const val ERROR_INSUFFICIENT_PERMISSIONS = 9
    const val ERROR_TOO_MANY_REQUESTS = 10
    const val ERROR_SERVER_DISCONNECTED = 11
    const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    const val ERROR_LANGUAGE_UNAVAILABLE = 13
    const val ERROR_CANNOT_CHECK_SUPPORT = 14

    fun languages(): List<String> = listOf(HE, EN)

    /** Try the next language (English) after this failure of [lang]? */
    fun tryNextLanguage(lang: String, error: Int): Boolean = lang == HE && error in setOf(
        ERROR_NO_MATCH, ERROR_SPEECH_TIMEOUT, ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE
    )

    /** Page-facing error token. */
    fun errorCode(error: Int): String = when (error) {
        ERROR_NO_MATCH, ERROR_SPEECH_TIMEOUT -> "nomatch"
        ERROR_NETWORK, ERROR_NETWORK_TIMEOUT -> "network"
        ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
        ERROR_RECOGNIZER_BUSY -> "busy"
        ERROR_AUDIO -> "audio"
        else -> "failed"
    }

    /** Clean a recognized phrase for a search box: control chars out, spaces collapsed, length capped. */
    fun clean(raw: String?): String {
        if (raw == null) return ""
        val sb = StringBuilder()
        for (c in raw) sb.append(if (c.isISOControl() || c == '\u2028' || c == '\u2029') ' ' else c)
        val s = sb.toString().replace(Regex("\\s+"), " ").trim()
        return if (s.length > MAX_LEN) s.substring(0, MAX_LEN).trim() else s
    }

    fun q(s: String): String {
        val b = StringBuilder("\"")
        for (c in s) when {
            c == '"' -> b.append("\\\"")
            c == '\\' -> b.append("\\\\")
            c < ' ' || c == '\u2028' || c == '\u2029' -> b.append(String.format("\\u%04x", c.code))
            else -> b.append(c)
        }
        return b.append('"').toString()
    }

    fun event(state: String, fields: Map<String, Any?> = emptyMap()): String {
        val b = StringBuilder("{\"state\":").append(q(state))
        for ((k, v) in fields) {
            if (v == null) continue
            b.append(',').append(q(k)).append(':')
            when (v) {
                is Boolean, is Int, is Long -> b.append(v.toString())
                else -> b.append(q(v.toString()))
            }
        }
        return b.append('}').toString()
    }

    fun js(json: String) =
        "(function(r){try{if(window.__aaVoice)window.__aaVoice(r)}catch(e){}try{window.dispatchEvent(new CustomEvent('aavoice',{detail:r}))}catch(e){}})($json)"
}
