package com.shaymark.aawebview

import org.json.JSONObject
import java.security.MessageDigest

/** Pure rules for the offline hub (JVM unit-tested in HubCoreTest). */
object HubRules {
    const val HOST = "car-hub-il.vercel.app"
    const val HOST_LEGACY = "biobeat-car-hub.vercel.app"
    val HOSTS = setOf(HOST, HOST_LEGACY)
    fun isHubHost(host: String?) = host in HOSTS
    const val MANIFEST = "offline-manifest.json"

    data class Entry(val sha: String, val size: Long)
    data class Manifest(val version: String, val files: Map<String, Entry>)

    fun sha1(b: ByteArray): String = MessageDigest.getInstance("SHA-1").digest(b).joinToString("") { "%02x".format(it) }

    /** Decoded request path ("/youtube/"), or null when unsafe ("..", backslash, NUL, "//"). */
    fun normalize(encodedPath: String?): String? {
        var p = encodedPath ?: return null
        if (p.isEmpty()) p = "/"
        if (!p.startsWith("/")) return null
        val d = try { java.net.URLDecoder.decode(p.replace("+", "%2B"), "UTF-8") } catch (e: Exception) { return null }
        if (d.contains("..") || d.contains('\\') || d.contains('\u0000') || d.contains("//")) return null
        return d
    }

    fun isApi(path: String) = path == "/api" || path.startsWith("/api/")

    private val TTS_CLIP = Regex("^/tts/v[0-9]{1,3}/[0-9a-f]{40}\\.mp3$")
    /** 2.30: a pre-recorded prayer clip path the native player may load ("/tts/v1/<40 hex>.mp3"). */
    fun isTtsClip(path: String?) = path != null && TTS_CLIP.matches(path)

    /** Files to try for a request path, mimicking Vercel cleanUrls (/a/ -> a/index.html, /a/b -> a/b.html). */
    fun candidates(path: String): List<String> {
        if (path == "/") return listOf("index.html")
        val rel = path.trimStart('/')
        if (path.endsWith("/")) return listOf(rel + "index.html")
        val last = rel.substringAfterLast('/')
        return if (last.contains('.')) listOf(rel) else listOf(rel, "$rel.html", "$rel/index.html")
    }

    /** The clean URL path the server serves a manifest file at (no redirect): a/index.html -> /a/, a/b.html -> /a/b. */
    fun urlFor(rel: String): String = when {
        rel == "index.html" -> "/"
        rel.endsWith("/index.html") -> "/" + rel.removeSuffix("index.html")
        rel.endsWith(".html") -> "/" + rel.removeSuffix(".html")
        else -> "/$rel"
    }

    fun mime(rel: String): String = when (rel.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "mp3" -> "audio/mpeg"
        "mp4" -> "video/mp4"
        "woff2" -> "font/woff2"
        "woff" -> "font/woff"
        "txt" -> "text/plain"
        else -> "application/octet-stream"
    }

    fun isText(mime: String) = mime.startsWith("text/") || mime == "application/json" || mime == "image/svg+xml" || mime == "text/javascript"

    fun parseManifest(text: String?): Manifest? = try {
        val o = JSONObject(text ?: return null)
        val v = o.getString("v")
        val a = o.getJSONArray("files")
        val m = HashMap<String, Entry>()
        for (i in 0 until a.length()) {
            val e = a.getJSONObject(i)
            val p = e.getString("p")
            if (p.isEmpty() || p.contains("..") || p.startsWith("/") || p.contains('\\')) continue
            m[p] = Entry(e.getString("s"), e.getLong("z"))
        }
        if (v.isEmpty() || m.isEmpty()) null else Manifest(v, m)
    } catch (e: Exception) { null }
}

/** Everything HubCore needs from the outside world (faked in tests). */
interface HubBackend {
    class Fetched(val status: Int, val bytes: ByteArray)
    class Cached(val bytes: ByteArray, val sha: String)
    fun online(): Boolean
    /** null = network failure (IO error, timeout, 5xx). */
    fun fetch(url: String, quick: Boolean): Fetched?
    fun cacheGet(rel: String): Cached?
    fun cachePut(rel: String, bytes: ByteArray, sha: String)
    fun saveManifest(text: String)
    fun bundleGet(rel: String): ByteArray?
    fun now(): Long
    fun log(msg: String)
}

/**
 * Offline-first hub resolver. Order: fresh cache (sha equals the manifest) -> network (stores into the cache) ->
 * stale cache -> bundled copy in the APK. A network failure opens a 15 s circuit breaker so a dead connection does
 * not stall every request. Never touches /api/ (all).
 */
class HubCore(
    private val b: HubBackend,
    private val bundled: HubRules.Manifest?,
    initial: HubRules.Manifest?,
    /** 2.54 test builds only: serve bundled hub files even when online and never adopt the server manifest. */
    private val bundledOnly: Boolean = false,
) {
    companion object {
        const val BAD_MS = 15_000L
        const val CHECK_MS = 60_000L
    }

    class Reply(val status: Int, val reason: String, val mime: String, val bytes: ByteArray, val source: String, val contentRange: String?, val total: Int)

    @Volatile var manifest: HubRules.Manifest? = if (bundledOnly) bundled else (initial ?: bundled)
        private set
    @Volatile private var badUntil = 0L
    @Volatile private var lastCheck = 0L
    @Volatile var netCount = 0; @Volatile var cacheCount = 0; @Volatile var bundleCount = 0
    private val lock = Any()

    fun netUsable() = b.online() && b.now() >= badUntil
    fun resetBreaker() { badUntil = 0 }

    private fun fail() { badUntil = b.now() + BAD_MS }

    /** Fetch /offline-manifest.json and adopt it. Returns true when the version changed. */
    fun refreshManifest(force: Boolean): Boolean = synchronized(lock) {
        if (bundledOnly) return false
        val now = b.now()
        if (!force && now - lastCheck < CHECK_MS) return false
        if (!netUsable()) return false
        lastCheck = now
        val f = b.fetch("https://${HubRules.HOST}/${HubRules.MANIFEST}?t=$now", true)
        if (f == null) { fail(); return false }
        if (f.status != 200) return false
        val text = String(f.bytes, Charsets.UTF_8)
        val m = HubRules.parseManifest(text) ?: return false
        val changed = m.version != manifest?.version
        manifest = m
        b.saveManifest(text)
        if (changed) b.log("manifest ${m.version} (${m.files.size} files)")
        changed
    }

    /** Download every manifest file whose cached copy is missing or differs. Returns number of files fetched. */
    fun precache(): Int {
        val m = manifest ?: return 0
        var n = 0
        for ((rel, e) in m.files) {
            if (!netUsable()) { b.log("precache paused (offline)"); return n }
            val c = b.cacheGet(rel)
            if (c != null && c.sha == e.sha) continue
            val f = b.fetch("https://${HubRules.HOST}${HubRules.urlFor(rel)}", false)
            if (f == null) { fail(); b.log("precache stopped at $rel (network)"); return n }
            if (f.status != 200) { b.log("precache $rel -> ${f.status}"); continue }
            val sha = HubRules.sha1(f.bytes)
            if (sha != e.sha) { b.log("precache $rel sha mismatch (stale edge?) skipped"); continue }
            b.cachePut(rel, f.bytes, sha); n++
        }
        return n
    }

    /** Resolve one hub request. Null = not ours / unknown path (caller lets the WebView do it). */
    fun handle(path: String, url: String, rangeHeader: String?, mainFrame: Boolean): Reply? {
        if (HubRules.isApi(path)) return null
        if (mainFrame) refreshManifest(false)
        val man = manifest
        val cands = HubRules.candidates(path)
        if (bundledOnly) {
            val brel = cands.firstOrNull { bundled?.files?.containsKey(it) == true }
            val bb = brel?.let { b.bundleGet(it) }
            if (brel != null && bb != null) { bundleCount++; return reply(200, HubRules.mime(brel), bb, "bundle", rangeHeader) }
            // Not bundled (e.g. shelter data): straight from the production site, never stored.
            if (!netUsable()) return null
            val f = b.fetch(url, false) ?: run { fail(); return null }
            netCount++
            return if (f.status == 200) reply(200, HubRules.mime(cands.first()), f.bytes, "net", rangeHeader)
            else Reply(f.status, "Error", HubRules.mime(cands.first()), f.bytes, "net", null, f.bytes.size)
        }
        val rel = cands.firstOrNull { man?.files?.containsKey(it) == true }
            ?: cands.firstOrNull { bundled?.files?.containsKey(it) == true }
            ?: cands.firstOrNull { b.cacheGet(it) != null }
            ?: return null
        val exp = man?.files?.get(rel)
        val mime = HubRules.mime(rel)
        val c = b.cacheGet(rel)
        if (c != null && exp != null && c.sha == exp.sha) { cacheCount++; return reply(200, mime, c.bytes, "cache", rangeHeader) }
        if (netUsable()) {
            val f = b.fetch(url, false)
            if (f == null) fail()
            else if (f.status == 200) {
                b.cachePut(rel, f.bytes, HubRules.sha1(f.bytes)); badUntil = 0; netCount++
                return reply(200, mime, f.bytes, "net", rangeHeader)
            } else if (f.status in 400..499) return Reply(f.status, "Error", mime, f.bytes, "net", null, f.bytes.size)
            else fail()
        }
        if (c != null) { cacheCount++; return reply(200, mime, c.bytes, "cache", rangeHeader) }
        val bb = b.bundleGet(rel)
        if (bb != null) { bundleCount++; return reply(200, mime, bb, "bundle", rangeHeader) }
        return Reply(404, "Not Found", "text/plain", ByteArray(0), "none", null, 0)
    }

    private fun reply(status: Int, mime: String, bytes: ByteArray, src: String, range: String?): Reply {
        if (range == null) return Reply(status, "OK", mime, bytes, src, null, bytes.size)
        val r = RangeSpec.resolve(range, bytes.size.toLong())
        return when (r.kind) {
            RangeSpec.Kind.FULL -> Reply(200, "OK", mime, bytes, src, null, bytes.size)
            RangeSpec.Kind.PARTIAL -> Reply(206, "Partial Content", mime, bytes.copyOfRange(r.start.toInt(), r.end.toInt() + 1), src, "bytes ${r.start}-${r.end}/${bytes.size}", bytes.size)
            RangeSpec.Kind.UNSATISFIABLE -> Reply(416, "Range Not Satisfiable", mime, ByteArray(0), src, "bytes */${bytes.size}", bytes.size)
        }
    }
}
