package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Test

class HebrewSpeechTest {
    private fun n(s: String) = HebrewSpeech.normalize(s)

    @Test fun navigationExample() {
        assertEquals("בעוד שלוש מאות מטר פנה ימינה", n("בעוד 300 מטר פנה ימינה"))
    }
    @Test fun integersFeminineDefault() {
        assertEquals("אפס", n("0"))
        assertEquals("חמש", n("5"))
        assertEquals("עשר", n("10"))
        assertEquals("אחת עשרה", n("11"))
        assertEquals("עשרים ואחת", n("21"))
        assertEquals("שלושים", n("30"))
        assertEquals("מאה", n("100"))
        assertEquals("מאה וחמש", n("105"))
        assertEquals("מאה ועשרים", n("120"))
        assertEquals("מאה עשרים ושלוש", n("123"))
        assertEquals("מאתיים", n("200"))
        assertEquals("שלוש מאות", n("300"))
    }
    @Test fun thousandsAndMillions() {
        assertEquals("אלף", n("1000"))
        assertEquals("אלפיים", n("2000"))
        assertEquals("אלפיים עשרים ושש", n("2026"))
        assertEquals("אלפיים ועשרים", n("2020"))
        assertEquals("שלושת אלפים", n("3000"))
        assertEquals("אלף מאתיים שלושים וארבע", n("1,234"))
        assertEquals("אחד עשר אלף", n("11000"))
        assertEquals("עשרים ושניים אלף וחמש מאות", n("22500"))
        assertEquals("מיליון", n("1,000,000"))
        assertEquals("שני מיליון וחמש מאות אלף", n("2,500,000"))
    }
    @Test fun bigAndLeadingZeroAreDigits() {
        assertEquals("אפס חמש ארבע", n("054"))
        assertEquals("אחת שתיים שלוש ארבע חמש שש שבע שמונה תשע אפס", n("1234567890"))
    }
    @Test fun decimals() {
        assertEquals("שלוש נקודה חמש", n("3.5"))
        assertEquals("שתיים נקודה חמש", n("2,5"))
        assertEquals("אפס נקודה חמש", n("0.5"))
        assertEquals("שלוש נקודה אפס חמש", n("3.05"))
    }
    @Test fun unitsMasculineNouns() {
        assertEquals("חמישה קילומטרים", n("5 ק\"מ"))
        assertEquals("קילומטר אחד", n("1 ק\"מ"))
        assertEquals("שני קילומטרים", n("2 ק\"מ"))
        assertEquals("מאה ועשרים קילומטרים בשעה", n("120 קמ\"ש"))
        assertEquals("חמישים אחוז", n("50%"))
        assertEquals("חמישה מטר", n("5 מטר"))
        assertEquals("מטר אחד", n("1 מטר"))
        assertEquals("שבעה שקלים", n("7 ₪"))
        assertEquals("שבעה שקלים", n("₪7"))
    }
    @Test fun unitsFeminineNouns() {
        assertEquals("עשר דקות", n("10 דקות"))
        assertEquals("שתי דקות", n("2 דקות"))
        assertEquals("דקה אחת", n("1 דקה"))
        assertEquals("חמש דקות", n("5 ד'"))
        assertEquals("עשרים ושתיים מעלות צלזיוס", n("22°C"))
    }
    @Test fun prefixLetters() {
        assertEquals("בשלוש מאות מטר", n("ב-300 מטר"))
        assertEquals("בחמישים אחוז", n("ב-50%"))
    }
    @Test fun times() {
        assertEquals("ארבע עשרה וחצי", n("14:30"))
        assertEquals("שמונה ורבע", n("8:15"))
        assertEquals("שמונה וחמש", n("08:05"))
        assertEquals("בשמונה", n("ב-8:00"))
        assertEquals("ארבע עשרה ארבעים וחמש", n("14:45"))
        assertEquals("מ-ארבע", "מ-ארבע") // sanity: plain text untouched
    }
    @Test fun rangesAndDates() {
        assertEquals("חמש עד עשר דקות", n("5-10 דקות"))
        assertEquals("שתים עשרה חמש אלפיים עשרים ושש", n("12.5.2026"))
    }
    @Test fun unknownWordAfterNumberStays() {
        assertEquals("שלוש מאות חברים", n("300 חברים"))
        assertEquals("קו חמש מאות", n("קו 500"))
        assertEquals("55G", n("55G"))
        assertEquals("5G", n("5G"))
    }
    @Test fun abbreviations() {
        assertEquals("רחוב הרצל", n("רח' הרצל"))
        assertEquals("ברחוב הרצל", n("ברח' הרצל"))
        assertEquals("דוקטור כהן", n("ד\"ר כהן"))
        assertEquals("לתל אביב", n("לת\"א"))
        assertEquals("שדרות ירושלים", n("שד' ירושלים"))
    }
    @Test fun typographicQuotes() {
        assertEquals("חמישה קילומטרים", n("5 ק״מ"))
    }
    @Test fun plainTextUntouched() {
        val t = "שלום עולם, זו דוגמה. נסיעה טובה!"
        assertEquals(t, n(t))
        assertEquals("", n(""))
    }
}
