package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test

class HubRulesTest {
    @Test fun normalize() {
        assertEquals("/", HubRules.normalize(""))
        assertEquals("/youtube/", HubRules.normalize("/youtube/"))
        assertEquals("/a b.js", HubRules.normalize("/a%20b.js"))
        assertNull(HubRules.normalize("/a/../b"))
        assertNull(HubRules.normalize("/a/%2e%2e/b"))
        assertNull(HubRules.normalize("/a\\b"))
        assertNull(HubRules.normalize("/a//b"))
        assertNull(HubRules.normalize("/a%00b"))
        assertNull(HubRules.normalize("x"))
        assertNull(HubRules.normalize(null))
    }
    @Test fun ttsClipPaths() {
        val h = "1ba81d501b" + "0".repeat(30)
        assertTrue(HubRules.isTtsClip("/tts/v1/$h.mp3"))
        assertTrue(HubRules.isTtsClip("/tts/v12/$h.mp3"))
        assertFalse(HubRules.isTtsClip("/tts/v1/${h.uppercase()}.mp3"))
        assertFalse(HubRules.isTtsClip("/tts/v1/../$h.mp3"))
        assertFalse(HubRules.isTtsClip("https://x.com/tts/v1/$h.mp3"))
        assertFalse(HubRules.isTtsClip("/tts/v1/$h.mp3?x=1"))
        assertFalse(HubRules.isTtsClip("/tts/v1/abc.mp3"))
        assertFalse(HubRules.isTtsClip("/index.html"))
        assertFalse(HubRules.isTtsClip(""))
        assertFalse(HubRules.isTtsClip(null))
    }
    @Test fun candidates() {
        assertEquals(listOf("index.html"), HubRules.candidates("/"))
        assertEquals(listOf("youtube/index.html"), HubRules.candidates("/youtube/"))
        assertEquals(listOf("youtube/youtube.js"), HubRules.candidates("/youtube/youtube.js"))
        assertEquals(listOf("games/road", "games/road.html", "games/road/index.html"), HubRules.candidates("/games/road"))
        assertEquals(listOf("games/road.html"), HubRules.candidates("/games/road.html"))
    }
    @Test fun urlFor() {
        assertEquals("/", HubRules.urlFor("index.html"))
        assertEquals("/youtube/", HubRules.urlFor("youtube/index.html"))
        assertEquals("/games/road", HubRules.urlFor("games/road.html"))
        assertEquals("/youtube/youtube.js", HubRules.urlFor("youtube/youtube.js"))
        assertEquals("/offline-manifest.json", HubRules.urlFor("offline-manifest.json"))
    }
    @Test fun apiAndMime() {
        assertTrue(HubRules.isApi("/api/yt-acct")); assertTrue(HubRules.isApi("/api"))
        assertFalse(HubRules.isApi("/apiary/x")); assertFalse(HubRules.isApi("/youtube/"))
        assertEquals("text/html", HubRules.mime("a/index.html")); assertEquals("text/javascript", HubRules.mime("a.js"))
        assertEquals("image/png", HubRules.mime("x/y.PNG")); assertEquals("application/octet-stream", HubRules.mime("x.bin"))
    }
    @Test fun manifest() {
        val m = HubRules.parseManifest("""{"v":"abc","files":[{"p":"index.html","s":"11","z":5},{"p":"../evil","s":"1","z":1},{"p":"/abs","s":"1","z":1}]}""")!!
        assertEquals("abc", m.version); assertEquals(setOf("index.html"), m.files.keys); assertEquals(5L, m.files["index.html"]!!.size)
        assertNull(HubRules.parseManifest("nope")); assertNull(HubRules.parseManifest(null)); assertNull(HubRules.parseManifest("""{"v":"x","files":[]}"""))
    }
    @Test fun realBundledManifest() {
        val f = java.io.File("src/main/assets/hub/offline-manifest.json")
        assertTrue("bundle missing (run tools/sync-hub.sh)", f.isFile)
        val m = HubRules.parseManifest(f.readText())!!
        for ((p, e) in m.files) {   // the bundle must match its manifest exactly
            val b = java.io.File("src/main/assets/hub/$p").readBytes()
            assertEquals(p, e.sha, HubRules.sha1(b)); assertEquals(e.size, b.size.toLong())
        }
        assertTrue(m.files.containsKey("index.html")); assertTrue(m.files.containsKey("youtube/index.html"))
    }
}

private class Fake : HubBackend {
    var online = true; var t = 1_000_000L
    val net = HashMap<String, HubBackend.Fetched?>()      // url -> response (null = failure)
    val cache = HashMap<String, HubBackend.Cached>()
    val bundle = HashMap<String, ByteArray>()
    var savedManifest: String? = null
    val fetched = ArrayList<String>()
    override fun online() = online
    override fun fetch(url: String, quick: Boolean): HubBackend.Fetched? { fetched.add(url); val k = url.substringBefore("?t="); return if (net.containsKey(k)) net[k] else null }
    override fun cacheGet(rel: String) = cache[rel]
    override fun cachePut(rel: String, bytes: ByteArray, sha: String) { cache[rel] = HubBackend.Cached(bytes, sha) }
    override fun saveManifest(text: String) { savedManifest = text }
    override fun bundleGet(rel: String) = bundle[rel]
    override fun now() = t
    override fun log(msg: String) {}
}

class HubCoreTest {
    private val H = "https://${HubRules.HOST}"
    private fun b(s: String) = s.toByteArray()
    private fun man(v: String, vararg f: Pair<String, String>) = HubRules.Manifest(v, f.associate { (p, c) -> p to HubRules.Entry(HubRules.sha1(b(c)), c.length.toLong()) })
    private fun json(m: HubRules.Manifest) = """{"v":"${m.version}","files":[${m.files.entries.joinToString(",") { """{"p":"${it.key}","s":"${it.value.sha}","z":${it.value.size}}""" }}]}"""
    private fun String.s(r: HubCore.Reply?) = String(r!!.bytes)

    private fun setup(): Triple<Fake, HubCore, HubRules.Manifest> {
        val f = Fake(); val m = man("v1", "index.html" to "<home>", "youtube/index.html" to "<yt>", "youtube/youtube.js" to "js1")
        f.bundle["index.html"] = b("<home>"); f.bundle["youtube/index.html"] = b("<yt>"); f.bundle["youtube/youtube.js"] = b("js1")
        return Triple(f, HubCore(f, m, null), m)
    }

    @Test fun offlineFirstLaunchServesBundle() {
        val (f, c, _) = setup(); f.online = false
        val r = c.handle("/youtube/", "$H/youtube/", null, true)!!
        assertEquals(200, r.status); assertEquals("bundle", r.source); assertEquals("<yt>", String(r.bytes)); assertEquals("text/html", r.mime)
        assertTrue(f.fetched.isEmpty())
    }
    @Test fun offlinePrefersCacheOverBundle() {
        val (f, c, _) = setup(); f.online = false
        f.cache["youtube/youtube.js"] = HubBackend.Cached(b("js2"), HubRules.sha1(b("js2")))
        val r = c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", null, false)!!
        assertEquals("cache", r.source); assertEquals("js2", String(r.bytes))
    }
    @Test fun onlineFetchesAndCachesWhenCacheMissing() {
        val (f, c, _) = setup()
        f.net["$H/youtube/youtube.js"] = HubBackend.Fetched(200, b("js1"))
        val r = c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", null, false)!!
        assertEquals("net", r.source); assertEquals("js1", String(r.bytes)); assertEquals("js1", String(f.cache["youtube/youtube.js"]!!.bytes))
    }
    @Test fun freshCacheNeedsNoNetwork() {
        val (f, c, _) = setup()
        f.cache["index.html"] = HubBackend.Cached(b("<home>"), HubRules.sha1(b("<home>")))
        val r = c.handle("/", "$H/", null, false)!!
        assertEquals("cache", r.source); assertTrue(f.fetched.isEmpty())
    }
    @Test fun staleCacheIsRefreshedFromNetwork() {
        val (f, c, _) = setup()
        f.cache["index.html"] = HubBackend.Cached(b("<old>"), HubRules.sha1(b("<old>")))
        f.net["$H/"] = HubBackend.Fetched(200, b("<home>"))
        val r = c.handle("/", "$H/", null, false)!!
        assertEquals("net", r.source); assertEquals("<home>", String(f.cache["index.html"]!!.bytes))
    }
    @Test fun networkFailureFallsBackAndOpensBreaker() {
        val (f, c, _) = setup()
        f.cache["index.html"] = HubBackend.Cached(b("<old>"), HubRules.sha1(b("<old>")))
        val r1 = c.handle("/", "$H/", null, false)!!       // fetch fails (not in f.net)
        assertEquals("cache", r1.source); assertEquals("<old>", String(r1.bytes))
        val n = f.fetched.size
        val r2 = c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", null, false)!!   // breaker open: no fetch, bundle
        assertEquals("bundle", r2.source); assertEquals(n, f.fetched.size)
        f.t += HubCore.BAD_MS + 1; f.net["$H/youtube/youtube.js"] = HubBackend.Fetched(200, b("js1"))
        assertEquals("net", c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", null, false)!!.source)
    }
    @Test fun serverErrorFallsBack() {
        val (f, c, _) = setup()
        f.net["$H/"] = null
        assertEquals("bundle", c.handle("/", "$H/", null, false)!!.source)
    }
    @Test fun clientErrorPassesThroughAndIsNotCached() {
        val (f, c, _) = setup()
        f.net["$H/"] = HubBackend.Fetched(404, b("nf"))
        val r = c.handle("/", "$H/", null, false)!!
        assertEquals(404, r.status); assertNull(f.cache["index.html"])
    }
    @Test fun apiAndUnknownAreNotHandled() {
        val (_, c, _) = setup()
        assertNull(c.handle("/api/yt-acct", "$H/api/yt-acct", null, false))
        assertNull(c.handle("/nope.js", "$H/nope.js", null, false))
    }
    @Test fun rangeRequestsOnCachedFile() {
        val (f, c, _) = setup(); f.online = false
        val r = c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", "bytes=1-2", false)!!
        assertEquals(206, r.status); assertEquals("s1", String(r.bytes)); assertEquals("bytes 1-2/3", r.contentRange)
        assertEquals(416, c.handle("/youtube/youtube.js", "$H/youtube/youtube.js", "bytes=9-", false)!!.status)
    }
    @Test fun manifestRefreshDetectsNewVersionAndThrottles() {
        val (f, c, _) = setup()
        val m2 = man("v2", "index.html" to "<home2>", "youtube/index.html" to "<yt>", "youtube/youtube.js" to "js1")
        f.net["$H/offline-manifest.json"] = HubBackend.Fetched(200, b(json(m2)))
        assertTrue(c.refreshManifest(false)); assertEquals("v2", c.manifest!!.version); assertNotNull(f.savedManifest)
        val n = f.fetched.size
        assertFalse(c.refreshManifest(false)); assertEquals(n, f.fetched.size)            // throttled
        f.t += HubCore.CHECK_MS + 1
        assertFalse(c.refreshManifest(false)); assertEquals(n + 1, f.fetched.size)         // same version -> no change
    }
    @Test fun newManifestMakesOldCacheStaleAndPrecacheDownloadsEverything() {
        val (f, c, _) = setup()
        val m2 = man("v2", "index.html" to "<home2>", "youtube/index.html" to "<yt>", "youtube/youtube.js" to "js1", "new/index.html" to "<new>")
        f.net["$H/offline-manifest.json"] = HubBackend.Fetched(200, b(json(m2)))
        f.net["$H/"] = HubBackend.Fetched(200, b("<home2>")); f.net["$H/youtube/"] = HubBackend.Fetched(200, b("<yt>"))
        f.net["$H/youtube/youtube.js"] = HubBackend.Fetched(200, b("js1")); f.net["$H/new/"] = HubBackend.Fetched(200, b("<new>"))
        f.cache["index.html"] = HubBackend.Cached(b("<home>"), HubRules.sha1(b("<home>")))   // outdated copy
        c.refreshManifest(true)
        assertEquals(4, c.precache())
        assertEquals(setOf("index.html", "youtube/index.html", "youtube/youtube.js", "new/index.html"), f.cache.keys)
        assertEquals("<home2>", String(f.cache["index.html"]!!.bytes))
        f.fetched.clear(); assertEquals(0, c.precache()); assertTrue(f.fetched.isEmpty())   // second run: nothing to do
        f.online = false
        assertEquals("<new>", String(c.handle("/new/", "$H/new/", null, true)!!.bytes))     // a page that is not in the APK bundle works offline
    }
    @Test fun precacheSkipsShaMismatchAndStopsWhenNetworkDies() {
        val (f, c, _) = setup()
        f.net["$H/"] = HubBackend.Fetched(200, b("WRONG"))
        assertEquals(0, c.precache()); assertNull(f.cache["index.html"])
        assertTrue(f.cache.isEmpty())
    }
    @Test fun offlineSkipsManifestAndPrecache() {
        val (f, c, _) = setup(); f.online = false
        assertFalse(c.refreshManifest(true)); assertEquals(0, c.precache()); assertTrue(f.fetched.isEmpty())
    }
    @Test fun cachedManifestOverridesBundledOne() {
        val f = Fake(); val bm = man("v1", "index.html" to "a"); val cm = man("v3", "index.html" to "c", "x/index.html" to "x")
        val c = HubCore(f, bm, cm); assertEquals("v3", c.manifest!!.version)
        f.online = false; f.cache["x/index.html"] = HubBackend.Cached(b("x"), HubRules.sha1(b("x")))
        assertEquals("x", String(c.handle("/x/", "$H/x/", null, true)!!.bytes))
    }

    @Test fun bundledOnlyServesBundleEvenWhenOnlineAndProductionDiffers() {
        val f = Fake()
        val bundled = man("local", "index.html" to "<new home>", "shelter/shelter.js" to "new shelter")
        f.bundle["index.html"] = b("<new home>"); f.bundle["shelter/shelter.js"] = b("new shelter")
        // An older production copy is already cached, and production still serves the old UI.
        f.cache["index.html"] = HubBackend.Cached(b("<old home>"), HubRules.sha1(b("<old home>")))
        f.net["$H/index.html"] = HubBackend.Fetched(200, b("<old home>"))
        val c = HubCore(f, bundled, man("prod", "index.html" to "<old home>"), bundledOnly = true)
        val r = c.handle("/", "$H/", null, true)!!
        assertEquals("bundle", r.source); assertEquals("<new home>", String(r.bytes))
        val js = c.handle("/shelter/shelter.js", "$H/shelter/shelter.js", null, false)!!
        assertEquals("bundle", js.source); assertEquals("new shelter", String(js.bytes))
        assertTrue(f.fetched.isEmpty())
        assertFalse(c.refreshManifest(true))
        assertEquals("local", c.manifest!!.version)
        assertNull(f.savedManifest)
    }

    @Test fun bundledOnlyLoadsUnbundledShelterDataFromNetworkWithoutCaching() {
        val f = Fake()
        val bundled = man("local", "index.html" to "<new home>")
        f.bundle["index.html"] = b("<new home>")
        f.net["$H/shelter/data/shelters.json"] = HubBackend.Fetched(200, b("{\"points\":[]}"))
        val c = HubCore(f, bundled, null, bundledOnly = true)
        val r = c.handle("/shelter/data/shelters.json", "$H/shelter/data/shelters.json", null, false)!!
        assertEquals(200, r.status); assertEquals("net", r.source)
        assertTrue(f.cache.isEmpty())
        f.online = false
        assertNull(c.handle("/shelter/data/shelters.json", "$H/shelter/data/shelters.json", null, false))
        assertNull(c.handle("/api/app-version", "$H/api/app-version", null, false))
    }

    @Test fun defaultBuildStillLoadsProductionSite() {
        val (f, c, m) = setup()
        f.net["$H/${HubRules.MANIFEST}"] = HubBackend.Fetched(200, b(json(man("v2", "index.html" to "<home2>"))))
        f.net["$H/"] = HubBackend.Fetched(200, b("<home2>"))
        val r = c.handle("/", "$H/", null, true)!!
        assertEquals("net", r.source); assertEquals("<home2>", String(r.bytes))
        assertEquals("v2", c.manifest!!.version)
        val gradle = listOf("build.gradle.kts", "app/build.gradle.kts").map { java.io.File(it) }.first { it.isFile }.readText()
        assertTrue(gradle.contains("(project.findProperty(\"bundledHub\") != null).toString()"))
        assertTrue(gradle.contains("buildConfigField(\"String\", \"START_URL\", \"\\\"https://car-hub-il.vercel.app\\\"\")"))
    }
}
