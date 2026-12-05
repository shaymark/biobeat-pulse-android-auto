package com.shaymark.aawebview

import android.content.Context
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import org.json.JSONObject
import java.io.File

/**
 * Camera videos from the phone (Samsung: HEVC/H.265, often 10-bit HDR10+, 4K/8K, 60 fps) are not always playable by the
 * WebView's <video> (Chromium has a narrower decoder path than the platform). Fallback: transcode the one video to an
 * SDR H.264 MP4 (short side <= 720 px, AAC) with Media3 Transformer into the app cache, and serve it from
 * https://appassets.androidplatform.net/m/<token>/x/v/<id> (same Range-capable server as the originals).
 *
 * Bridge (see CarJsBridge): videoInfo(id), prepareVideo(id), prepareStatus(id), cancelPrepare().
 * Only started on demand by the page (after the native play attempt failed), never for videos that play fine.
 */
object VideoXcode {
    private const val TAG = "VideoXcode"
    private val main = Handler(Looper.getMainLooper())
    const val MAX_SHORT_SIDE = 720
    private const val KEEP_FILES = 4

    private class Job(val id: Long) {
        @Volatile var state = "running"      // running | done | error
        @Volatile var pct = 0
        @Volatile var error = ""
        @Volatile var out: File? = null
        var transformer: Transformer? = null
        var attempt = 0
    }
    private val jobs = HashMap<Long, Job>()
    @Volatile private var active: Job? = null

    private fun dir(ctx: Context) = File(ctx.applicationContext.cacheDir, "xcode").also { it.mkdirs() }
    private fun outFile(ctx: Context, id: Long, size: Long) = File(dir(ctx), "v$id-$size.mp4")

    /** Finished transcode for [id], if any (used by the file server). */
    fun cached(ctx: Context, id: Long): File? =
        dir(ctx).listFiles()?.firstOrNull { it.name.startsWith("v$id-") && it.name.endsWith(".mp4") && it.length() > 0 }

    // ---------- probing ----------
    /** Codec facts about a video (MediaExtractor on the MediaStore uri). Cheap; run on the bridge thread. */
    fun info(ctx: Context, id: Long): String {
        val o = JSONObject().put("ok", false)
        val ex = MediaExtractor()
        try {
            ex.setDataSource(ctx, MediaLibrary.videoUri(id), null)
            for (i in 0 until ex.trackCount) {
                val f = ex.getTrackFormat(i)
                val mime = f.getString(MediaFormat.KEY_MIME) ?: continue
                if (!mime.startsWith("video/")) continue
                o.put("ok", true).put("mime", mime)
                fun int(k: String) = if (f.containsKey(k)) f.getInteger(k) else -1
                o.put("w", int(MediaFormat.KEY_WIDTH)).put("h", int(MediaFormat.KEY_HEIGHT))
                o.put("fps", if (f.containsKey(MediaFormat.KEY_FRAME_RATE)) runCatching { f.getInteger(MediaFormat.KEY_FRAME_RATE) }.getOrDefault(-1) else -1)
                o.put("bitrate", int(MediaFormat.KEY_BIT_RATE))
                val ct = int(MediaFormat.KEY_COLOR_TRANSFER)           // 6 = PQ (HDR10/10+), 7 = HLG
                o.put("colorTransfer", ct).put("hdr", ct == MediaFormat.COLOR_TRANSFER_ST2084 || ct == MediaFormat.COLOR_TRANSFER_HLG)
                if (Build.VERSION.SDK_INT >= 29) o.put("profile", int(MediaFormat.KEY_PROFILE))
                o.put("platformDecoder", runCatching { MediaCodecList(MediaCodecList.REGULAR_CODECS).findDecoderForFormat(f) != null }.getOrDefault(false))
                break
            }
        } catch (e: Exception) { o.put("error", e.javaClass.simpleName) }
        finally { runCatching { ex.release() } }
        return o.toString()
    }

    // ---------- transcode ----------
    fun status(id: Long): String {
        val j = synchronized(jobs) { jobs[id] } ?: return JSONObject().put("state", "none").toString()
        val o = JSONObject().put("state", j.state).put("pct", j.pct)
        if (j.state == "done") o.put("src", "${MediaLibrary.base}x/v/$id")
        if (j.state == "error") o.put("error", j.error)
        return o.toString()
    }

    fun cancel() { main.post { active?.let { stopJob(it, "cancelled") } } }

    /** Start (or reuse) the transcode for [id]. Returns the same JSON as [status]. */
    fun prepare(ctx0: Context, id: Long): String {
        val ctx = ctx0.applicationContext
        synchronized(jobs) {
            val old = jobs[id]
            if (old != null && (old.state == "running" || old.state == "done" && old.out?.exists() == true)) return status(id)
            val have = cached(ctx, id)
            if (have != null) {
                jobs[id] = Job(id).also { it.state = "done"; it.pct = 100; it.out = have }
                return status(id)
            }
            jobs[id] = Job(id)
        }
        main.post { start(ctx, synchronized(jobs) { jobs[id]!! }) }
        return status(id)
    }

    private fun stopJob(j: Job, why: String) {
        runCatching { j.transformer?.cancel() }
        if (j.state == "running") { j.state = "error"; j.error = why }
        if (active === j) active = null
    }

    private fun start(ctx: Context, j: Job) {
        active?.takeIf { it !== j && it.state == "running" }?.let { stopJob(it, "replaced") }
        active = j
        val uri = MediaLibrary.videoUri(j.id)
        val size = MediaLibrary.sizeOfVideo(ctx, j.id)
        val target = outFile(ctx, j.id, size)
        val tmp = File(target.path + ".part").also { it.delete() }
        // Output size: keep the picture upright (Transformer applies rotation); scale down only.
        var w = 0; var h = 0; var rot = 0
        runCatching {
            val r = MediaMetadataRetriever()
            try {
                r.setDataSource(ctx, uri)
                w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
                h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
                rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            } finally { r.release() }
        }
        val effects = ArrayList<Effect>()
        if (XcodeRules.shouldDownscale(w, h, MAX_SHORT_SIDE)) {
            val upW = if (rot == 90 || rot == 270) h else w
            val upH = if (rot == 90 || rot == 270) w else h
            val (tw, th) = XcodeRules.targetSize(upW, upH, MAX_SHORT_SIDE)
            effects.add(Presentation.createForWidthAndHeight(tw, th, Presentation.LAYOUT_SCALE_TO_FIT))
        }
        Log.i(TAG, "transcode id=${j.id} ${w}x$h rot=$rot attempt=${j.attempt + 1} downscale=${effects.isNotEmpty()}")
        val item = EditedMediaItem.Builder(MediaItem.fromUri(uri))
            .setEffects(Effects(emptyList(), effects)).build()
        val hdrMode = if (j.attempt == 0) Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL
                      else Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_MEDIACODEC
        val comp = Composition.Builder(EditedMediaItemSequence.Builder(item).build()).setHdrMode(hdrMode).build()
        val t = Transformer.Builder(ctx)
            .setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
            .addListener(object : Transformer.Listener {
                override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                    if (j.transformer == null || active !== j) return
                    if (tmp.length() > 0 && tmp.renameTo(target)) {
                        j.out = target; j.pct = 100; j.state = "done"; trim(ctx, target)
                    } else { j.state = "error"; j.error = "empty output" }
                    if (active === j) active = null
                }
                override fun onError(composition: Composition, exportResult: ExportResult, e: ExportException) {
                    Log.w(TAG, "transcode failed (attempt ${j.attempt + 1}) code=${e.errorCodeName}", e)
                    tmp.delete()
                    if (j.attempt == 0 && active === j) { j.attempt++; j.pct = 0; start(ctx, j); return }
                    j.state = "error"; j.error = e.errorCodeName ?: "transcode failed"
                    if (active === j) active = null
                }
            }).build()
        j.transformer = t
        try { t.start(comp, tmp.absolutePath) }
        catch (e: Exception) { Log.w(TAG, "start failed", e); j.state = "error"; j.error = e.javaClass.simpleName; active = null; return }
        val ph = ProgressHolder()
        val poll = object : Runnable {
            override fun run() {
                if (active !== j || j.state != "running") return
                if (t.getProgress(ph) != Transformer.PROGRESS_STATE_NOT_STARTED) j.pct = ph.progress.coerceIn(0, 99)
                main.postDelayed(this, 500)
            }
        }
        main.postDelayed(poll, 500)
    }

    private fun trim(ctx: Context, keep: File) {
        val fs = dir(ctx).listFiles { f -> f.name.endsWith(".mp4") }?.sortedByDescending { it.lastModified() } ?: return
        fs.drop(KEEP_FILES).forEach { if (it != keep) it.delete() }
    }
}
