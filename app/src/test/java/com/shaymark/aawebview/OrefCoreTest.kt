package com.shaymark.aawebview

import org.junit.Assert.*
import org.junit.Test

class OrefCoreTest {
    private val sample = """{"id":"1","cat":"1","title":"ירי רקטות וטילים - היכנסו למרחב המוגן","data":["אשקלון","תל אביב - מרכז העיר","קצרין - אזור תעשייה"],"desc":"יש להיכנס למרחב מוגן"}"""

    @Test fun parsesAlert() {
        val a = OrefCore.parse(sample)!!
        assertEquals(3, a.areas.size)
        assertEquals("1", a.cat)
    }
    @Test fun emptyMeansNoAlert() {
        assertNull(OrefCore.parse(""))
        assertNull(OrefCore.parse("\uFEFF  "))
        assertNull(OrefCore.parse("<html>blocked</html>"))
    }
    @Test fun utf16Decoded() {
        val b = byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + sample.toByteArray(Charsets.UTF_16LE)
        assertEquals(3, OrefCore.parse(OrefCore.decode(b))!!.areas.size)
    }
    @Test fun matchesLocalityAndZones() {
        val a = OrefCore.parse(sample)!!
        assertTrue(OrefCore.matches(a, "אשקלון"))
        assertTrue(OrefCore.matches(a, "תל אביב-יפו"))
        assertTrue(OrefCore.matches(a, "קצרין"))
        assertFalse(OrefCore.matches(a, "חיפה"))
        assertFalse(OrefCore.matches(a, "אשקל"))
        assertFalse(OrefCore.matches(a, null))
    }
    @Test fun eventEndedIsNotThreat() {
        val a = OrefCore.parse("""{"id":"2","cat":"13","title":"האירוע הסתיים","data":["אשקלון"],"desc":""}""")!!
        assertFalse(OrefCore.isThreat(a))
    }
    @Test fun disclaimerText() {
        assertTrue(AppStrings.SHELTER_DISCLAIMER_HE.startsWith("יש לפעול לפי הנחיות פיקוד העורף."))
        assertTrue(AppStrings.SHELTER_DISCLAIMER_EN.contains("Home Front Command"))
    }
}
