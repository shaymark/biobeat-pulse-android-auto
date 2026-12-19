package com.shaymark.aawebview

import com.shaymark.aawebview.BackNav.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 2.37 «חזרה»: Back decision on external sites, the browser page and the hub. */
class BackNavTest {
    private val home = "https://car-hub-il.vercel.app/"
    private val browser = "https://car-hub-il.vercel.app/browser/"
    private val ynet = "https://www.ynet.co.il/"
    private val article = "https://www.ynet.co.il/news/article/abc"

    private fun d(cur: String?, h: List<String?>, i: Int, car: Boolean = true) = BackNav.decide(cur, h, i, car)

    @Test fun hubDetection() {
        assertTrue(BackNav.isHub(home)); assertTrue(BackNav.isHub("https://biobeat-car-hub.vercel.app/iptv/"))
        assertFalse(BackNav.isHub(ynet)); assertFalse(BackNav.isHub(null)); assertFalse(BackNav.isHub("about:blank"))
        assertTrue(BackNav.isBrowser(browser)); assertTrue(BackNav.isBrowser("https://car-hub-il.vercel.app/browser"))
        assertFalse(BackNav.isBrowser(home))
        assertTrue(BackNav.isHome(home)); assertTrue(BackNav.isHome("https://car-hub-il.vercel.app"))
        assertFalse(BackNav.isHome(browser))
    }

    @Test fun insideExternalSiteGoesBackInHistory() {
        assertEquals(Step.HISTORY_BACK, d(article, listOf(home, browser, ynet, article), 3))
    }

    @Test fun externalEntryGoesBackToBrowserPage() {
        // ynet was opened from /browser/: one history back lands on /browser/
        assertEquals(Step.HISTORY_BACK, d(ynet, listOf(home, browser, ynet), 2))
    }

    @Test fun externalWithoutHistoryOpensBrowserPage() {
        assertEquals(Step.OPEN_BROWSER, d(ynet, listOf(ynet), 0))
        assertEquals(Step.OPEN_BROWSER, d(ynet, listOf("about:blank", ynet), 1))
    }

    @Test fun browserAfterReturningFromExternalGoesBackToHome() {
        // back from ynet restored /browser/ (index 1); the entry before it is home
        assertEquals(Step.HISTORY_BACK, d(browser, listOf(home, browser, ynet, article), 1))
    }

    @Test fun hubPageWhosePreviousEntryIsExternalGoesHomeNotIntoSite() {
        assertEquals(Step.OPEN_HOME, d(browser, listOf(ynet, browser), 1))
        assertEquals(Step.OPEN_HOME, d("https://car-hub-il.vercel.app/settings/", listOf(home, ynet, "https://car-hub-il.vercel.app/settings/"), 2))
    }

    @Test fun browserFromHomeGoesBackToHome() {
        assertEquals(Step.HISTORY_BACK, d(browser, listOf(home, browser), 1))
    }

    @Test fun browserWithNoHistoryGoesHome() {
        assertEquals(Step.OPEN_HOME, d(browser, listOf(browser), 0))
    }

    @Test fun otherHubTileGoesBackToPreviousHubPage() {
        assertEquals(Step.HISTORY_BACK, d("https://car-hub-il.vercel.app/iptv/", listOf(home, "https://car-hub-il.vercel.app/iptv/"), 1))
    }

    @Test fun homeDoesNothing() {
        assertEquals(Step.NONE, d(home, listOf(home), 0))
        assertEquals(Step.NONE, d(home, listOf(home), 0, car = false))
        assertEquals(Step.NONE, d(home, listOf(home, browser, ynet, browser), 0, car = false))
    }

    @Test fun phoneHubStartWithoutHistoryLetsSystemHandleBack() {
        assertEquals(Step.OPEN_HOME, d(browser, listOf(browser), 0, car = false))
        assertEquals(Step.NONE, d("about:blank", listOf("about:blank"), 0, car = false))
        assertEquals(Step.OPEN_HOME, d("about:blank", listOf("about:blank"), 0, car = true))
    }

    @Test fun blankBehindIsSkippedNotShown() {
        assertEquals(Step.OPEN_BROWSER, d(ynet, listOf("about:blank", ynet), 1))
        assertEquals(Step.HISTORY_BACK, d("about:blank", listOf(browser, "about:blank"), 1))
    }

    private fun src(name: String) = listOf("src/main/java/com/shaymark/aawebview/$name", "app/src/main/java/com/shaymark/aawebview/$name")
        .map(::File).first { it.exists() }.readText()

    @Test fun backIsInMapActionStripAndPanIsKept() {
        val s = src("WebScreen.kt")
        val maps = s.lines().filter { it.contains(".setMapActionStrip(") }
        assertTrue("normal mode keeps Back + PAN", maps.any { it.trim() == ".setMapActionStrip(ActionStrip.Builder().addAction(back).addAction(Action.PAN).build())" })
        assertTrue(s.contains("icon(R.drawable.ic_back)"))
        assertTrue(s.contains("renderer.goBack()"))
        // main strip unchanged: still the 4 existing actions
        val main = s.lines().first { it.contains(".setActionStrip(ActionStrip.Builder().addAction(home)") }
        assertEquals(4, Regex("addAction\\(").findAll(main).count())
    }

    @Test fun phoneBackUsesSameRules() {
        val s = src("PhoneActivity.kt")
        assertTrue(s.contains("BackNav.apply(webView, WebSetup.START_URL, carScreen = false)"))
    }

    // ---- 2.39 / 2.44: fullscreen Back is a Settings option (default ON since 2.44) ----
    @Test fun fullscreenBackIsOptionalAndDefaultsOn() {
        val s = src("WebScreen.kt")
        val fs = s.substring(s.indexOf("if (renderer.isFullscreen())"), s.indexOf("val reload"))
        // the fullscreen map strip chooses by the stored preference
        assertTrue(fs.contains("if (FsBackPref.isEnabled(carContext)) ActionStrip.Builder().addAction(back).addAction(Action.PAN).build()"))
        assertTrue("off -> PAN only, as in 2.38", fs.contains("else ActionStrip.Builder().addAction(Action.PAN).build()"))
        assertTrue("fullscreen primary strip stays exit icon only", fs.contains(".setActionStrip(ActionStrip.Builder().addAction(exit).build())"))
        val pref = src("FsBackPref.kt")
        assertTrue("default ON", pref.contains("getBoolean(KEY, true)"))
    }

    @Test fun fullscreenBackButtonNavigatesBackAndStaysInFullscreen() {
        val r = src("CarWebRenderer.kt")
        val gb = r.substring(r.indexOf("fun goBack()"), r.indexOf("fun release()"))
        assertTrue(gb.contains("BackNav.apply(w, WebSetup.START_URL, carScreen = true)"))
        assertFalse("strip Back in fullscreen must not just exit fullscreen", gb.contains("exitFullscreen()"))
        // hardware / system Back still leaves fullscreen first
        val w = src("WebScreen.kt")
        assertTrue(w.contains("renderer.exitFullscreen()"))
    }

    @Test fun bridgeExposesFullscreenBackSetting() {
        val b = src("CarServices.kt")
        assertTrue(b.contains("fun fsBackEnabled(): Boolean = if (WebSetup.trusted(webView)) FsBackPref.isEnabled(ctx) else false"))
        assertTrue(b.contains("fun setFsBackEnabled(on: Boolean)"))
        val set = b.substring(b.indexOf("fun setFsBackEnabled(on: Boolean)"))
        assertTrue("toggle refreshes the car template", set.substring(0, 400).contains("refreshTemplate()"))
    }

    @Test fun normalModeKeepsBackNextToPan() {
        val s = src("WebScreen.kt")
        val normal = s.substring(s.indexOf("val reload"))
        assertTrue(normal.contains(".setMapActionStrip(ActionStrip.Builder().addAction(back).addAction(Action.PAN).build())"))
    }

    @Test fun fullscreenHintToastRemoved() {
        val r = src("CarWebRenderer.kt")
        assertFalse(r.contains("FS_HINT"))
        assertFalse(r.contains("הפינות"))
    }
}
