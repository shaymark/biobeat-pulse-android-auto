package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AdBlockerCoreTest {

    private val core = AdBlockerCore(
        AdBlockerCore.parseHosts(
            sequenceOf(
                "# comment line",
                "doubleclick.net",
                "googlesyndication.com",
                "taboola.com",
                "outbrain.com",
                "ad.ynet.co.il",
                "total-media.co.il",
                "criteo.com",
                "car-hub-il.vercel.app",
                "googlevideo.com",
                "youtube.com",
            )
        )
    )

    @Test
    fun blocksExactAndSubdomainAdHosts() {
        assertTrue(core.shouldBlock("https://doubleclick.net/ad.js", "ynet.co.il", false))
        assertTrue(core.shouldBlock("https://googleads.g.doubleclick.net/pagead/ads?id=1", "ynet.co.il", false))
        assertTrue(core.shouldBlock("https://cdn.taboola.com/libtrc/ynet/loader.js", "ynet.co.il", false))
        assertTrue(core.shouldBlock("https://ad.ynet.co.il/banner.png", "ynet.co.il", false))
        assertTrue(core.shouldBlock("https://s.total-media.co.il/tag.js", "walla.co.il", false))
        assertFalse(core.shouldBlock("https://static.criteo.net/js/ld/ld.js", "walla.co.il", false))
    }

    @Test
    fun neverBlocksMainFrameNavigation() {
        assertFalse(core.shouldBlock("https://doubleclick.net/", "ynet.co.il", true))
        assertFalse(core.shouldBlock("https://taboola.com/about", null, true))
    }

    @Test
    fun safeAllowlistProtectsCarHubAndMediaCdns() {
        assertFalse(core.shouldBlock("https://car-hub-il.vercel.app/browser/browser.js", "car-hub-il.vercel.app", false))
        assertFalse(core.shouldBlock("https://rr1---sn-abc.googlevideo.com/videoplayback", "youtube.com", false))
        assertFalse(core.shouldBlock("https://i.ytimg.com/vi/abc/hqdefault.jpg", "car-hub-il.vercel.app", false))
        assertFalse(core.shouldBlock("https://www.youtube.com/iframe_api", "car-hub-il.vercel.app", false))
        assertFalse(core.shouldBlock("https://d123.cloudfront.net/stream/index.m3u8", "car-hub-il.vercel.app", false))
        assertFalse(core.shouldBlock("https://raw.githubusercontent.com/shaymark/car-hub/main/index.html", "car-hub-il.vercel.app", false))
    }

    @Test
    fun allowsNormalContentAndFirstPartyPaths() {
        assertFalse(core.shouldBlock("https://www.ynet.co.il/articles/0,7340,L-12345,00.html", "www.ynet.co.il", false))
        assertFalse(core.shouldBlock("https://images.ynet.co.il/PicServer5/hero.jpg", "www.ynet.co.il", false))
        assertFalse(core.shouldBlock("https://cdn.example.co.il/ads/js/promo.js", "www.example.co.il", false))
        assertTrue(core.shouldBlock("https://unknown-ad-host.example/pagead/show.js", "www.ynet.co.il", false))
    }

    @Test
    fun cosmeticInjectionOnlyOnExternalPages() {
        assertFalse(core.shouldInjectCosmetic("https://car-hub-il.vercel.app/"))
        assertFalse(core.shouldInjectCosmetic("https://car-hub-il.vercel.app/browser/"))
        assertFalse(core.shouldInjectCosmetic("http://localhost:8080/"))
        assertFalse(core.shouldInjectCosmetic("about:blank"))
        assertTrue(core.shouldInjectCosmetic("https://www.ynet.co.il/home/0,7340,L-8,00.html"))
        assertTrue(core.shouldInjectCosmetic("https://news.walla.co.il/"))
    }

    @Test
    fun adPopupDetection() {
        assertTrue(core.isAdPopupUrl("https://googleads.g.doubleclick.net/aclk?sa=L"))
        assertFalse(core.isAdPopupUrl("https://www.ynet.co.il/news/article/123"))
        assertFalse(core.isAdPopupUrl("https://car-hub-il.vercel.app/settings/"))
    }

    @Test
    fun bundledAssetBlocklistLoadsCleanlyAndProtectsSafeHosts() {
        val asset = File("src/main/assets/adblock_hosts.txt")
        assertTrue("adblock_hosts.txt must exist at ${asset.absolutePath}", asset.isFile)
        val hosts = asset.bufferedReader().use { AdBlockerCore.parseHosts(it.lineSequence()) }
        assertTrue("Expected >= 2000 curated hosts, got ${hosts.size}", hosts.size >= 2000)
        val full = AdBlockerCore(hosts)
        assertTrue(full.shouldBlock("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", "ynet.co.il", false))
        assertTrue(full.shouldBlock("https://ad.ynet.co.il/foo", "ynet.co.il", false))
        assertTrue(full.shouldBlock("https://ads.walla.co.il/bar", "walla.co.il", false))
        assertTrue(full.shouldBlock("https://cdn.taboola.com/libtrc/loader.js", "mako.co.il", false))
        assertFalse(full.shouldBlock("https://car-hub-il.vercel.app/index.html", "car-hub-il.vercel.app", false))
        assertFalse(full.shouldBlock("https://r1---sn.googlevideo.com/videoplayback", "youtube.com", false))
        assertEquals("www.ynet.co.il", AdBlockerCore.hostOf("https://www.ynet.co.il/news"))
    }
}
