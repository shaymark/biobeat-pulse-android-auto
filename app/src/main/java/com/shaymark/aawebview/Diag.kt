package com.shaymark.aawebview

import android.content.Context
import android.util.Log
import org.json.JSONArray
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Small diagnostics log for the «מהטלפון» video paths (native + page). Kept in memory (last 200 lines) and
 * appended to cacheDir/media-diag.log (trimmed at ~256 KB). The page shows the last lines in its ℹ️ panel so the
 * user can screenshot it. No secrets are logged (only codec facts, states and error codes).
 */
object Diag {
    private const val MAX_LINES = 200
    private val ring = ArrayDeque<String>()
    @Volatile private var file: File? = null
    private val fmt = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)

    fun init(ctx: Context) {
        if (file == null) file = File(ctx.applicationContext.cacheDir, "media-diag.log")
    }

    fun log(tag: String, msg: String) {
        val line = "${synchronized(fmt) { fmt.format(Date()) }} $tag ${msg.replace('\n', ' ').take(400)}"
        Log.i("MediaDiag", line)
        synchronized(ring) {
            ring.addLast(line); while (ring.size > MAX_LINES) ring.removeFirst()
        }
        file?.let { f ->
            runCatching {
                if (f.length() > 256 * 1024) {
                    val keep = f.readLines().takeLast(400)
                    f.writeText(keep.joinToString("\n", postfix = "\n"))
                }
                f.appendText(line + "\n")
            }
        }
    }

    fun last(n: Int): String {
        val lines = synchronized(ring) { ring.toList() }.takeLast(n.coerceIn(1, MAX_LINES))
        return JSONArray(lines).toString()
    }
}
