package com.shaymark.aawebview

import java.net.URI
import java.util.Locale

/**
 * Pure-Kotlin Brave-style ad & tracker blocker core (unit-tested on JVM).
 *
 * - O(1) HashSet host lookup with parent-domain walk (e.g. a.b.doubleclick.net -> doubleclick.net).
 * - Safe allowlist prevents ever breaking CarHub itself, GitHub, or core YouTube/IPTV CDNs.
 * - Never blocks main-frame navigations so user-typed URLs always open.
 * - Third-party high-confidence ad path patterns catch ad scripts hosted on generic domains.
 * - Light cosmetic CSS hides leftover ad containers on external pages only.
 */
class AdBlockerCore(private val blockedHosts: Set<String>) {

    val hostCount: Int get() = blockedHosts.size

    fun shouldBlock(url: String?, pageHost: String?, isMainFrame: Boolean): Boolean {
        if (isMainFrame || url.isNullOrBlank()) return false
        val parsed = parseUrl(url) ?: return false
        if (parsed.scheme != "http" && parsed.scheme != "https") return false
        val host = parsed.host
        if (host.isEmpty() || isSafeHost(host)) return false
        if (matchesBlockedHost(host)) return true
        // Third-party ad path heuristics (never applied to first-party resources)
        val normPage = normalizeHost(pageHost)
        if (normPage.isNotEmpty() && !sameSite(host, normPage)) {
            val p = parsed.pathLower
            if (p.isNotEmpty()) {
                for (frag in AD_PATH_FRAGMENTS) {
                    if (p.contains(frag)) return true
                }
            }
        }
        return false
    }

    /** True when a popup window target URL points directly to a known ad/tracker host. */
    fun isAdPopupUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val parsed = parseUrl(url) ?: return false
        if (parsed.scheme != "http" && parsed.scheme != "https") return false
        val host = parsed.host
        if (host.isEmpty() || isSafeHost(host)) return false
        return matchesBlockedHost(host)
    }

    /** Inject cosmetic CSS only on external http(s) pages, never on CarHub's own pages. */
    fun shouldInjectCosmetic(pageUrl: String?): Boolean {
        if (pageUrl.isNullOrBlank()) return false
        val parsed = parseUrl(pageUrl) ?: return false
        if (parsed.scheme != "http" && parsed.scheme != "https") return false
        val host = parsed.host
        if (host.isEmpty()) return false
        return !isCarHubHost(host) && host != "localhost" && host != "127.0.0.1"
    }

    fun matchesBlockedHost(rawHost: String): Boolean {
        var h = normalizeHost(rawHost)
        if (h.isEmpty()) return false
        while (true) {
            if (h in blockedHosts) return true
            val dot = h.indexOf('.')
            if (dot < 0) break
            h = h.substring(dot + 1)
            if ('.' !in h) break
        }
        return false
    }

    private data class ParsedUrl(val scheme: String, val host: String, val pathLower: String)

    private fun parseUrl(url: String): ParsedUrl? {
        return try {
            val u = URI(url)
            val scheme = u.scheme?.lowercase(Locale.ROOT) ?: return null
            val host = normalizeHost(u.host)
            val path = (u.rawPath ?: "").lowercase(Locale.ROOT)
            ParsedUrl(scheme, host, path)
        } catch (_: Exception) {
            val idx = url.indexOf("://")
            if (idx <= 0) return null
            val scheme = url.substring(0, idx).lowercase(Locale.ROOT)
            val rest = url.substring(idx + 3)
            val slash = rest.indexOf('/')
            val authority = if (slash >= 0) rest.substring(0, slash) else rest
            val at = authority.lastIndexOf('@')
            val hostPort = if (at >= 0) authority.substring(at + 1) else authority
            val colon = hostPort.indexOf(':')
            val host = normalizeHost(if (colon >= 0) hostPort.substring(0, colon) else hostPort)
            val pathRaw = if (slash >= 0) rest.substring(slash) else ""
            val q = pathRaw.indexOf('?')
            val path = (if (q >= 0) pathRaw.substring(0, q) else pathRaw).lowercase(Locale.ROOT)
            ParsedUrl(scheme, host, path)
        }
    }

    companion object {
        val CARHUB_HOSTS: Set<String> = setOf(
            "car-hub-il.vercel.app",
            "biobeat-car-hub.vercel.app",
            "biobeat-pulse-city.vercel.app",
        )

        val SAFE_HOSTS: Set<String> = setOf(
            "car-hub-il.vercel.app",
            "biobeat-car-hub.vercel.app",
            "biobeat-pulse-city.vercel.app",
            "localhost",
            "127.0.0.1",
            "github.com",
            "githubusercontent.com",
            "googlevideo.com",
            "ytimg.com",
            "youtube.com",
            "youtu.be",
            "youtube-nocookie.com",
            "akamaized.net",
            "cloudfront.net",
            "cdn77.org",
            "fonts.googleapis.com",
            "fonts.gstatic.com",
        )

        private val AD_PATH_FRAGMENTS: List<String> = listOf(
            "/pagead/",
            "/adsbygoogle.js",
            "/gpt/pubads",
            "/adserver/",
            "/doubleclick/",
            "/prebid",
            "/taboola/",
            "/outbrain/",
            "/ads/js/",
            "/ad_banner",
            "/popunder",
        )

        /** Light, safe cosmetic CSS injected on external sites to collapse empty ad boxes. */
        val COSMETIC_JS: String = """
(function(){
  if (document.getElementById('__aa_ab_css')) return;
  var s = document.createElement('style');
  s.id = '__aa_ab_css';
  s.textContent = [
    'ins.adsbygoogle',
    '[id^="google_ads_iframe"]',
    '[id^="div-gpt-ad"]',
    '.taboola-container',
    '#taboola-below-article-thumbnails',
    '[id^="taboola-"]',
    '.OUTBRAIN',
    '.ob-widget',
    '[data-ad-slot]',
    '[data-ad-unit]',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="taboola.com"]',
    'iframe[src*="outbrain.com"]',
    'iframe[src*="adnxs.com"]'
  ].join(',') + '{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;max-height:0!important;overflow:hidden!important;pointer-events:none!important;}';
  (document.head || document.documentElement).appendChild(s);
})();
""".trimIndent()

        fun normalizeHost(raw: String?): String {
            if (raw.isNullOrBlank()) return ""
            return raw.trim().trimEnd('.').lowercase(Locale.ROOT)
        }

        fun isCarHubHost(rawHost: String?): Boolean {
            val h = normalizeHost(rawHost)
            return h in CARHUB_HOSTS
        }

        fun isSafeHost(rawHost: String?): Boolean {
            var h = normalizeHost(rawHost)
            if (h.isEmpty()) return false
            while (true) {
                if (h in SAFE_HOSTS) return true
                val dot = h.indexOf('.')
                if (dot < 0) break
                h = h.substring(dot + 1)
            }
            return false
        }

        fun hostOf(url: String?): String {
            if (url.isNullOrBlank()) return ""
            return try {
                normalizeHost(URI(url).host)
            } catch (_: Exception) {
                val idx = url.indexOf("://")
                if (idx <= 0) return ""
                val rest = url.substring(idx + 3)
                val slash = rest.indexOf('/')
                val authority = if (slash >= 0) rest.substring(0, slash) else rest
                val colon = authority.indexOf(':')
                normalizeHost(if (colon >= 0) authority.substring(0, colon) else authority)
            }
        }

        /** Simple registrable-domain comparison (handles .co.il / .org.il / .com.au / standard 2-label TLDs). */
        fun sameSite(h1: String, h2: String): Boolean {
            if (h1 == h2) return true
            return siteKey(h1) == siteKey(h2)
        }

        private fun siteKey(host: String): String {
            val parts = host.split('.')
            if (parts.size <= 2) return host
            val last2 = parts[parts.size - 2] + "." + parts[parts.size - 1]
            val take = if (last2 in TWO_LEVEL_TLDS && parts.size >= 3) 3 else 2
            return parts.takeLast(take).joinToString(".")
        }

        private val TWO_LEVEL_TLDS = setOf(
            "co.il", "org.il", "net.il", "gov.il", "ac.il", "muni.il",
            "co.uk", "org.uk", "ac.uk", "com.au", "com.br", "co.jp", "co.kr",
        )

        fun parseHosts(lines: Sequence<String>): Set<String> {
            val set = HashSet<String>(4096)
            for (raw in lines) {
                val line = raw.trim()
                if (line.isEmpty() || line.startsWith("#")) continue
                val h = normalizeHost(line)
                if (h.isNotEmpty() && '.' in h && !isSafeHost(h)) set.add(h)
            }
            return set
        }
    }
}
