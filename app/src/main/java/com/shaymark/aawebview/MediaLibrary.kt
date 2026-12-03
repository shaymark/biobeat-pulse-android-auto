package com.shaymark.aawebview

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import android.util.Log
import android.util.LruCache
import android.util.Size
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileInputStream
import java.io.FilterInputStream
import java.io.File
import java.io.InputStream
import java.security.SecureRandom

/**
 * "From the phone" tile (/media/): music and videos stored on the phone, read through MediaStore.
 *
 * - Bridge (window.AACar): mediaAccess(), requestMediaAccess(), listMedia(type, offset, limit),
 *   listFolders(type), listAlbums(), mediaBase(), mediaPlaying(bool).
 * - File bytes and thumbnails are served to the WebView by shouldInterceptRequest on
 *   https://appassets.androidplatform.net/m/<token>/f/<a|v>/<id> (HTTP Range -> 206, so seeking works)
 *   and .../t/<a|v>/<id> (JPEG thumbnail / album art). The token is random per process and only handed to
 *   trusted hub pages, so other sites shown in the same WebView cannot read the phone's files.
 * - Audio focus: while the page plays, the app holds media audio focus (Spotify etc. pause);
 *   on loss the page is told (window.__aaMediaFocus('loss'|'pause'|'gain')).
 */
object MediaLibrary {
    private const val TAG = "MediaLibrary"
    const val HOST = "appassets.androidplatform.net"
    private val main = Handler(Looper.getMainLooper())
    val token: String = ByteArray(12).also { SecureRandom().nextBytes(it) }
        .joinToString("") { "%02x".format(it) }
    val base: String get() = "https://$HOST/m/$token/"

    // ---------- permissions ----------
    fun permissions(): List<String> =
        if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.READ_MEDIA_AUDIO, Manifest.permission.READ_MEDIA_VIDEO)
        else listOf(Manifest.permission.READ_EXTERNAL_STORAGE)

    fun audioOk(ctx: Context) = MediaSupport.has(ctx,
        if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE)
    fun videoOk(ctx: Context) = MediaSupport.has(ctx,
        if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO else Manifest.permission.READ_EXTERNAL_STORAGE) ||
        (Build.VERSION.SDK_INT >= 34 && MediaSupport.has(ctx, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"))
    fun missing(ctx: Context) = permissions().filter { !MediaSupport.has(ctx, it) }

    fun accessJson(ctx: Context): String = JSONObject()
        .put("audio", audioOk(ctx)).put("video", videoOk(ctx))
        .put("asked", prefs(ctx).getBoolean("asked", false))
        .put("ver", BuildConfig.VERSION_NAME).put("sdk", Build.VERSION.SDK_INT).toString()

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("media", Context.MODE_PRIVATE)

    /** Ask for the permissions on the phone. A dialog needs an Activity, so the phone screen is brought up
     *  (from the car this also posts a notification in case Android blocks the background start). If the
     *  user already refused twice, Android no longer shows the dialog, so the app's settings page is opened. */
    fun requestAccess(ctx: Context) {
        val app = ctx.applicationContext
        val act = PhoneActivity.current
        if (act != null && PhoneActivity.visible) { ask(act); return }
        runCatching {
            app.startActivity(Intent(app, PhoneActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_ASK, true))
        }.onFailure { Log.w(TAG, "open phone screen failed", it) }
        MediaSupport.notifyOpenPhone(app, "כדי לנגן שירים וסרטונים מהטלפון: פתחו את BioBeat Pulse בטלפון ואשרו גישה למוזיקה ולסרטונים")
    }

    const val EXTRA_ASK = "askMedia"
    const val REQ = 41

    fun ask(act: Activity) {
        val m = missing(act)
        if (m.isEmpty()) return
        val p = prefs(act)
        val asked = p.getBoolean("asked", false)
        val blocked = asked && m.none { act.shouldShowRequestPermissionRationale(it) } && p.getInt("denied", 0) >= 1
        if (blocked) { openAppSettings(act); return }
        p.edit().putBoolean("asked", true).apply()
        act.requestPermissions(m.toTypedArray(), REQ)
    }

    fun onResult(act: Activity) {
        val p = prefs(act)
        if (missing(act).isNotEmpty()) p.edit().putInt("denied", p.getInt("denied", 0) + 1).apply()
        else p.edit().putInt("denied", 0).apply()
    }

    private fun openAppSettings(ctx: Context) = runCatching {
        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }.onFailure { Log.w(TAG, "open app settings failed", it) }

    // ---------- listing ----------
    private fun collection(video: Boolean): Uri =
        if (Build.VERSION.SDK_INT >= 29)
            (if (video) MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) else MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL))
        else (if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Audio.Media.EXTERNAL_CONTENT_URI)

    private fun itemUri(video: Boolean, id: Long) = ContentUris.withAppendedId(collection(video), id)

    @Suppress("DEPRECATION")
    private fun projection(video: Boolean): Array<String> = buildList {
        add(MediaStore.MediaColumns._ID); add(MediaStore.MediaColumns.TITLE); add(MediaStore.MediaColumns.DISPLAY_NAME)
        add(MediaStore.MediaColumns.SIZE); add(MediaStore.MediaColumns.MIME_TYPE); add(MediaStore.MediaColumns.DATE_ADDED)
        add(if (video) MediaStore.Video.VideoColumns.DURATION else MediaStore.Audio.AudioColumns.DURATION)
        if (video) { add(MediaStore.MediaColumns.WIDTH); add(MediaStore.MediaColumns.HEIGHT) }
        else { add(MediaStore.Audio.AudioColumns.ARTIST); add(MediaStore.Audio.AudioColumns.ALBUM); add(MediaStore.Audio.AudioColumns.ALBUM_ID) }
        if (Build.VERSION.SDK_INT >= 29) { add(MediaStore.MediaColumns.BUCKET_ID); add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME); add(MediaStore.MediaColumns.RELATIVE_PATH) }
        else add(MediaStore.MediaColumns.DATA)
    }.toTypedArray()

    private fun selection(video: Boolean): String? = if (video) null else
        "(${MediaStore.Audio.AudioColumns.IS_MUSIC} != 0 OR ${MediaStore.Audio.AudioColumns.IS_PODCAST} != 0" +
            (if (Build.VERSION.SDK_INT >= 29) " OR ${MediaStore.Audio.AudioColumns.IS_AUDIOBOOK} != 0" else "") +
            ") AND ${MediaStore.Audio.AudioColumns.DURATION} >= 5000"

    private fun Cursor.str(c: String): String? = getColumnIndex(c).let { if (it >= 0 && !isNull(it)) getString(it) else null }
    private fun Cursor.lng(c: String): Long = getColumnIndex(c).let { if (it >= 0 && !isNull(it)) getLong(it) else 0L }

    @Suppress("DEPRECATION")
    private fun row(c: Cursor, video: Boolean): JSONObject {
        val o = JSONObject()
        val id = c.lng(MediaStore.MediaColumns._ID)
        val name = c.str(MediaStore.MediaColumns.DISPLAY_NAME) ?: ""
        o.put("id", id).put("type", if (video) "video" else "audio")
        o.put("title", c.str(MediaStore.MediaColumns.TITLE)?.takeIf { it.isNotBlank() } ?: name.substringBeforeLast('.'))
        o.put("name", name)
        o.put("size", c.lng(MediaStore.MediaColumns.SIZE)).put("mime", c.str(MediaStore.MediaColumns.MIME_TYPE) ?: "")
        o.put("added", c.lng(MediaStore.MediaColumns.DATE_ADDED) * 1000)
        o.put("duration", c.lng(if (video) MediaStore.Video.VideoColumns.DURATION else MediaStore.Audio.AudioColumns.DURATION))
        if (video) { o.put("width", c.lng(MediaStore.MediaColumns.WIDTH)).put("height", c.lng(MediaStore.MediaColumns.HEIGHT)) }
        else {
            o.put("artist", c.str(MediaStore.Audio.AudioColumns.ARTIST)?.takeIf { it != "<unknown>" } ?: "")
            o.put("album", c.str(MediaStore.Audio.AudioColumns.ALBUM) ?: "")
            o.put("albumId", c.lng(MediaStore.Audio.AudioColumns.ALBUM_ID))
        }
        if (Build.VERSION.SDK_INT >= 29) {
            o.put("bucketId", c.lng(MediaStore.MediaColumns.BUCKET_ID).toString())
            o.put("folder", c.str(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME) ?: "")
            o.put("path", c.str(MediaStore.MediaColumns.RELATIVE_PATH) ?: "")
        } else {
            val dir = c.str(MediaStore.MediaColumns.DATA)?.let { File(it).parentFile }
            o.put("bucketId", (dir?.absolutePath?.lowercase()?.hashCode() ?: 0).toString())
            o.put("folder", dir?.name ?: "").put("path", dir?.absolutePath ?: "")
        }
        val t = if (video) "v" else "a"
        o.put("src", "${base}f/$t/$id").put("thumb", "${base}t/$t/$id")
        return o
    }

    /** type: "audio" | "video". Newest first. Returns {ok, type, total, offset, items:[...]} */
    fun list(ctx: Context, type: String, offset: Int, limit: Int): String {
        val video = type.startsWith("v")
        val out = JSONObject().put("type", if (video) "video" else "audio").put("offset", offset)
        if (if (video) !videoOk(ctx) else !audioOk(ctx)) return out.put("ok", false).put("error", "permission").toString()
        val arr = JSONArray()
        var total = 0
        try {
            ctx.contentResolver.query(collection(video), projection(video), selection(video), null,
                "${MediaStore.MediaColumns.DATE_ADDED} DESC")?.use { c ->
                total = c.count
                val lim = limit.coerceIn(1, 2000)
                if (offset >= 0 && c.moveToPosition(offset)) {
                    do { arr.put(row(c, video)) } while (arr.length() < lim && c.moveToNext())
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "list failed", e); return out.put("ok", false).put("error", e.javaClass.simpleName).toString()
        }
        return out.put("ok", true).put("total", total).put("items", arr).toString()
    }

    /** Folders (buckets) with item counts. type: "audio" | "video" | "all". */
    fun folders(ctx: Context, type: String): String {
        val map = LinkedHashMap<String, JSONObject>()
        for (video in listOf(false, true)) {
            if (type == "audio" && video || type == "video" && !video) continue
            if (if (video) !videoOk(ctx) else !audioOk(ctx)) continue
            runCatching {
                ctx.contentResolver.query(collection(video), projection(video), selection(video), null,
                    "${MediaStore.MediaColumns.DATE_ADDED} DESC")?.use { c ->
                    while (c.moveToNext()) {
                        val r = row(c, video)
                        val k = r.getString("bucketId")
                        val f = map.getOrPut(k) {
                            JSONObject().put("bucketId", k).put("name", r.optString("folder")).put("path", r.optString("path"))
                                .put("audio", 0).put("video", 0).put("latest", r.optLong("added"))
                                .put("thumb", r.optString("thumb"))
                        }
                        val key = if (video) "video" else "audio"
                        f.put(key, f.getInt(key) + 1)
                    }
                }
            }.onFailure { Log.w(TAG, "folders failed", it) }
        }
        return JSONObject().put("ok", true).put("items", JSONArray(map.values)).toString()
    }

    /** Music albums: {id, album, artist, songs, thumb}. */
    fun albums(ctx: Context): String {
        if (!audioOk(ctx)) return JSONObject().put("ok", false).put("error", "permission").toString()
        val arr = JSONArray()
        runCatching {
            ctx.contentResolver.query(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.Audio.Albums._ID, MediaStore.Audio.Albums.ALBUM, MediaStore.Audio.Albums.ARTIST, MediaStore.Audio.Albums.NUMBER_OF_SONGS),
                null, null, MediaStore.Audio.Albums.ALBUM)?.use { c ->
                while (c.moveToNext()) {
                    val id = c.lng(MediaStore.Audio.Albums._ID)
                    arr.put(JSONObject().put("id", id).put("album", c.str(MediaStore.Audio.Albums.ALBUM) ?: "")
                        .put("artist", c.str(MediaStore.Audio.Albums.ARTIST) ?: "")
                        .put("songs", c.lng(MediaStore.Audio.Albums.NUMBER_OF_SONGS)))
                }
            }
        }.onFailure { Log.w(TAG, "albums failed", it) }
        return JSONObject().put("ok", true).put("items", arr).toString()
    }

    // ---------- serving bytes to the WebView ----------
    private val thumbs = object : LruCache<String, ByteArray>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray) = value.size
    }
    private val NO_THUMB = ByteArray(0)

    private fun cors(h: MutableMap<String, String>) = h.apply {
        put("Access-Control-Allow-Origin", "*"); put("Cache-Control", "no-store")
    }

    private fun error(code: Int, msg: String) =
        WebResourceResponse("text/plain", "utf-8", code, msg, cors(mutableMapOf()), ByteArrayInputStream(msg.toByteArray()))

    /** Called from WebViewClient.shouldInterceptRequest (background thread). Null = not ours. */
    fun intercept(ctx: Context, req: WebResourceRequest): WebResourceResponse? {
        val u = req.url
        if (u.host != HOST) return null
        val seg = u.pathSegments
        // m/<token>/<f|t>/<a|v>/<id>
        if (seg.size != 5 || seg[0] != "m") return error(404, "Not Found")
        if (seg[1] != token) return error(403, "Forbidden")
        val video = seg[3] == "v"
        val id = seg[4].toLongOrNull() ?: return error(404, "Not Found")
        if (if (video) !videoOk(ctx) else !audioOk(ctx)) return error(403, "Forbidden")
        return try {
            when (seg[2]) {
                "f" -> file(ctx, video, id, req)
                "t" -> thumb(ctx, video, id)
                else -> error(404, "Not Found")
            }
        } catch (e: SecurityException) { error(403, "Forbidden") }
        catch (e: Exception) { Log.w(TAG, "serve failed", e); error(404, "Not Found") }
    }

    private fun file(ctx: Context, video: Boolean, id: Long, req: WebResourceRequest): WebResourceResponse {
        val uri = itemUri(video, id)
        val cr = ctx.contentResolver
        val mime = cr.getType(uri) ?: if (video) "video/mp4" else "audio/mpeg"
        val pfd = cr.openFileDescriptor(uri, "r") ?: return error(404, "Not Found")
        val size = pfd.statSize
        val fis = FileInputStream(pfd.fileDescriptor)
        val range = req.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value
        val h = cors(mutableMapOf("Accept-Ranges" to "bytes"))
        var start = 0L
        var end = size - 1
        var partial = false
        if (range != null && size > 0) {
            val m = Regex("""bytes=(\d*)-(\d*)""").find(range)
            if (m != null) {
                val a = m.groupValues[1]; val b = m.groupValues[2]
                if (a.isEmpty() && b.isNotEmpty()) { start = (size - b.toLong()).coerceAtLeast(0) }
                else { start = a.toLongOrNull() ?: 0; if (b.isNotEmpty()) end = minOf(b.toLong(), size - 1) }
                if (start >= size || start > end) {
                    pfd.close()
                    return WebResourceResponse(mime, null, 416, "Range Not Satisfiable",
                        h.apply { put("Content-Range", "bytes */$size") }, ByteArrayInputStream(ByteArray(0)))
                }
                partial = true
            }
        }
        if (start > 0) fis.channel.position(start)
        val len = if (size >= 0) end - start + 1 else -1
        val body = Bounded(fis, len) { runCatching { pfd.close() } }
        if (len >= 0) h["Content-Length"] = len.toString()
        return if (partial) {
            h["Content-Range"] = "bytes $start-$end/$size"
            WebResourceResponse(mime, null, 206, "Partial Content", h, body)
        } else WebResourceResponse(mime, null, 200, "OK", h, body)
    }

    private class Bounded(inp: InputStream, private var left: Long, private val onClose: () -> Unit) : FilterInputStream(inp) {
        override fun read(): Int { if (left == 0L) return -1; val r = super.read(); if (r >= 0 && left > 0) left--; return r }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left == 0L) return -1
            val n = if (left > 0) minOf(len.toLong(), left).toInt() else len
            val r = super.read(b, off, n); if (r > 0 && left > 0) left -= r; return r
        }
        override fun close() { try { super.close() } finally { onClose() } }
    }

    private fun thumb(ctx: Context, video: Boolean, id: Long): WebResourceResponse {
        val key = (if (video) "v" else "a") + id
        val bytes = thumbs.get(key) ?: (makeThumb(ctx, video, id) ?: NO_THUMB).also { thumbs.put(key, if (it.isEmpty()) ByteArray(1) else it) }
        if (bytes.size <= 1) return error(404, "No thumbnail")
        val h = mutableMapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "private, max-age=86400")
        return WebResourceResponse("image/jpeg", null, 200, "OK", h, ByteArrayInputStream(bytes))
    }

    @Suppress("DEPRECATION")
    private fun makeThumb(ctx: Context, video: Boolean, id: Long): ByteArray? {
        val uri = itemUri(video, id)
        var bmp: Bitmap? = null
        if (Build.VERSION.SDK_INT >= 29) bmp = runCatching { ctx.contentResolver.loadThumbnail(uri, Size(360, 360), null) }.getOrNull()
        if (bmp == null && video) bmp = runCatching {
            MediaStore.Video.Thumbnails.getThumbnail(ctx.contentResolver, id, MediaStore.Video.Thumbnails.MINI_KIND, null)
        }.getOrNull()
        if (bmp == null) bmp = runCatching {
            val r = MediaMetadataRetriever()
            try {
                r.setDataSource(ctx, uri)
                if (video) r.getFrameAtTime(2_000_000L)
                else r.embeddedPicture?.let { decodeScaled(it, 360) }
            } finally { r.release() }
        }.getOrNull()
        bmp ?: return null
        val s = 360f / maxOf(bmp.width, bmp.height)
        val b2 = if (s < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * s).toInt().coerceAtLeast(1), (bmp.height * s).toInt().coerceAtLeast(1), true) else bmp
        return ByteArrayOutputStream().also { b2.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
    }

    private fun decodeScaled(data: ByteArray, max: Int): Bitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, o)
        var ss = 1
        while (o.outWidth / (ss * 2) >= max && o.outHeight / (ss * 2) >= max) ss *= 2
        return BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = ss })
    }

    // ---------- audio focus while the page plays ----------
    private var focusReq: AudioFocusRequest? = null
    private var focusSinks = mutableSetOf<(String) -> Unit>()
    fun addFocusSink(s: (String) -> Unit) = main.post { focusSinks.add(s) }
    fun removeFocusSink(s: (String) -> Unit) = main.post { focusSinks.remove(s) }
    private fun emitFocus(ev: String) = main.post { focusSinks.toList().forEach { it(ev) } }

    fun playing(ctx: Context, on: Boolean) = main.post {
        val am = ctx.applicationContext.getSystemService(AudioManager::class.java) ?: return@post
        if (Build.VERSION.SDK_INT < 26) return@post
        if (on) {
            if (focusReq != null) return@post
            val r = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener { ch ->
                    when (ch) {
                        AudioManager.AUDIOFOCUS_LOSS -> { focusReq = null; emitFocus("loss") }
                        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> emitFocus("pause")
                        AudioManager.AUDIOFOCUS_GAIN -> emitFocus("gain")
                    }
                }.build()
            focusReq = r
            runCatching { am.requestAudioFocus(r) }
        } else {
            focusReq?.let { r -> runCatching { am.abandonAudioFocusRequest(r) } }
            focusReq = null
        }
    }

    fun focusJs(ev: String) =
        "(function(e){if(window.__aaMediaFocus)window.__aaMediaFocus(e);try{window.dispatchEvent(new CustomEvent('mediafocus',{detail:e}))}catch(x){}})('$ev')"
}
