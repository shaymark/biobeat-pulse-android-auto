package com.shaymark.aawebview

/**
 * 2.29: Hebrew text normalization for read-aloud (pure, JVM-tested). One place for every caller
 * (Speech.speak): digits → Hebrew words (integers to the hundreds of millions, decimals, times, units,
 * percent) and a few common abbreviations. Bare numbers use the feminine form (the usual spoken
 * default); numbers before a masculine unit (מטר, ק"מ, אחוז…) use the masculine form.
 */
object HebrewSpeech {
    private val ONES_F = arrayOf("אפס", "אחת", "שתיים", "שלוש", "ארבע", "חמש", "שש", "שבע", "שמונה", "תשע", "עשר")
    private val ONES_M = arrayOf("אפס", "אחד", "שניים", "שלושה", "ארבעה", "חמישה", "שישה", "שבעה", "שמונה", "תשעה", "עשרה")
    private val TEENS_F = arrayOf("אחת עשרה", "שתים עשרה", "שלוש עשרה", "ארבע עשרה", "חמש עשרה", "שש עשרה", "שבע עשרה", "שמונה עשרה", "תשע עשרה")
    private val TEENS_M = arrayOf("אחד עשר", "שנים עשר", "שלושה עשר", "ארבעה עשר", "חמישה עשר", "שישה עשר", "שבעה עשר", "שמונה עשר", "תשעה עשר")
    private val TENS = arrayOf("", "", "עשרים", "שלושים", "ארבעים", "חמישים", "שישים", "שבעים", "שמונים", "תשעים")
    private val HUNDREDS = arrayOf("", "מאה", "מאתיים", "שלוש מאות", "ארבע מאות", "חמש מאות", "שש מאות", "שבע מאות", "שמונה מאות", "תשע מאות")
    private val THOUSANDS_CONSTRUCT = arrayOf("", "", "", "שלושת", "ארבעת", "חמשת", "ששת", "שבעת", "שמונת", "תשעת", "עשרת")

    /** A "ו" goes before the last element when it is a single word-group (1–19, round tens, round hundreds). */
    private fun needsVav(v: Int) = v in 1..19 || (v < 100 && v % 10 == 0) || v % 100 == 0

    private fun below100(n: Int, masc: Boolean): String = when {
        n == 0 -> ""
        n <= 10 -> (if (masc) ONES_M else ONES_F)[n]
        n < 20 -> (if (masc) TEENS_M else TEENS_F)[n - 11]
        else -> {
            val u = n % 10
            TENS[n / 10] + if (u > 0) " ו" + (if (masc) ONES_M else ONES_F)[u] else ""
        }
    }

    private fun below1000(n: Int, masc: Boolean): String {
        val h = n / 100
        val r = n % 100
        if (h == 0) return below100(r, masc)
        if (r == 0) return HUNDREDS[h]
        val rest = below100(r, masc)
        return HUNDREDS[h] + " " + (if (needsVav(r)) "ו$rest" else rest)
    }

    /** Integer 0..999,999,999 in Hebrew words; bigger numbers are read digit by digit. */
    fun numberWords(n: Long, masc: Boolean = false): String {
        if (n < 0) return "מינוס " + numberWords(-n, masc)
        if (n == 0L) return ONES_F[0]
        if (n >= 1_000_000_000L) return digits(n.toString())
        val millions = (n / 1_000_000).toInt()
        val th = ((n / 1000) % 1000).toInt()
        val rest = (n % 1000).toInt()
        val blocks = mutableListOf<Pair<Int, String>>()
        if (millions > 0) blocks.add(millions to when (millions) {
            1 -> "מיליון"
            2 -> "שני מיליון"
            else -> below1000(millions, true) + " מיליון"
        })
        if (th > 0) blocks.add(th to when {
            th == 1 -> "אלף"
            th == 2 -> "אלפיים"
            th in 3..10 -> THOUSANDS_CONSTRUCT[th] + " אלפים"
            else -> below1000(th, true) + " אלף"
        })
        if (rest > 0) blocks.add(rest to below1000(rest, masc))
        val sb = StringBuilder()
        blocks.forEachIndexed { i, b ->
            if (i > 0) sb.append(' ')
            if (i == blocks.lastIndex && i > 0 && needsVav(b.first)) sb.append('ו')
            sb.append(b.second)
        }
        return sb.toString()
    }

    /** "054" → "אפס חמש ארבע". */
    fun digits(s: String): String = s.filter { it in '0'..'9' }.map { ONES_F[it - '0'] }.joinToString(" ")

    private class Noun(val sing: String, val plur: String, val masc: Boolean)

    private val NOUNS: Map<String, Noun> = HashMap<String, Noun>().apply {
        fun both(sing: String, plur: String, masc: Boolean) { val n = Noun(sing, plur, masc); put(sing, n); put(plur, n) }
        both("מטר", "מטרים", true)
        both("קילומטר", "קילומטרים", true)
        both("סנטימטר", "סנטימטרים", true)
        both("קילוגרם", "קילוגרמים", true)
        both("גרם", "גרמים", true)
        both("ליטר", "ליטרים", true)
        both("שקל", "שקלים", true)
        both("יום", "ימים", true)
        both("אחוז", "אחוזים", true)
        both("דקה", "דקות", false)
        both("שעה", "שעות", false)
        both("שנייה", "שניות", false)
        both("מעלה", "מעלות", false)
        put("ק\"מ", Noun("קילומטר", "קילומטרים", true))
        put("קמ\"ש", Noun("קילומטר בשעה", "קילומטרים בשעה", true))
        put("ס\"מ", Noun("סנטימטר", "סנטימטרים", true))
        put("ק\"ג", Noun("קילוגרם", "קילוגרמים", true))
        put("ש\"ח", Noun("שקל", "שקלים", true))
        put("₪", Noun("שקל", "שקלים", true))
        put("%", Noun("אחוז", "אחוז", true))
        put("°C", Noun("מעלה צלזיוס", "מעלות צלזיוס", false))
        put("°", Noun("מעלה", "מעלות", false))
        put("ד'", Noun("דקה", "דקות", false))
    }
    private val SYMBOL_UNITS = setOf("%", "°C", "°", "₪", "ק\"מ", "קמ\"ש", "ס\"מ", "ק\"ג", "ש\"ח")

    private val ABBR = mapOf(
        "ק\"מ" to "קילומטר", "קמ\"ש" to "קילומטר בשעה", "ס\"מ" to "סנטימטר", "ק\"ג" to "קילוגרם", "ש\"ח" to "שקלים",
        "ד\"ר" to "דוקטור", "רח'" to "רחוב", "שד'" to "שדרות", "מס'" to "מספר", "ת\"א" to "תל אביב",
        "וכו'" to "וכולי", "ע\"י" to "על ידי", "כ\"ס" to "כוחות סוס"
    )
    private val ABBR_RE = Regex("(?<![\\p{L}\"'])([ובכלמשה]{0,2})(" + ABBR.keys.joinToString("|") { Regex.escape(it) } + ")(?![\\p{L}\"])")

    private val DATE_RE = Regex("(?<![\\d.,/])(\\d{1,2})[./](\\d{1,2})[./](\\d{2,4})(?![\\d])")
    private val RANGE_RE = Regex("(?<![\\d:,.])([1-9]\\d{0,3})\\s*[-–]\\s*([1-9]\\d{0,3})(?![\\d:])")
    private val SHEKEL_RE = Regex("₪\\s*(\\d[\\d,.]*\\d|\\d)")
    private val TIME_RE = Regex("(?<![\\d:.,])(?:([ובכלמשה]{1,2})-)?([01]?\\d|2[0-3]):([0-5]\\d)(?![\\d:])")
    private val NUM_RE = Regex(
        "(?<![\\p{L}\\d.,:/])(?:([ובכלמשה]{1,2})-)?(-)?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?)" +
            "(?:(\\s*)(%|°C|°|₪|ק\"מ|קמ\"ש|ס\"מ|ק\"ג|ש\"ח)|(\\s+)(ד'|\\p{L}+)|(?![\\p{L}\\d]))"
    )

    fun normalize(text: String): String {
        if (text.isEmpty()) return text
        var s = text.replace('״', '"').replace('׳', '\'')
        if (s.any { it in '0'..'9' }) {
            s = DATE_RE.replace(s) { m -> "${m.groupValues[1]} ${m.groupValues[2]} ${m.groupValues[3]}" }
            s = RANGE_RE.replace(s) { m -> "${m.groupValues[1]} עד ${m.groupValues[2]}" }
            s = SHEKEL_RE.replace(s) { m -> "${m.groupValues[1]} שקלים" }
            s = TIME_RE.replace(s) { m -> m.groupValues[1] + timeWords(m.groupValues[2].toInt(), m.groupValues[3].toInt()) }
            s = NUM_RE.replace(s) { m -> number(m) }
        }
        s = ABBR_RE.replace(s) { m -> m.groupValues[1] + ABBR.getValue(m.groupValues[2]) }
        return s
    }

    private fun timeWords(h: Int, m: Int): String {
        val hw = numberWords(h.toLong(), false)
        return when (m) {
            0 -> hw
            15 -> "$hw ורבע"
            30 -> "$hw וחצי"
            else -> hw + " " + (if (needsVav(m)) "ו" else "") + below100(m, false)
        }
    }

    private val THOUSANDS_FMT = Regex("\\d{1,3}(,\\d{3})+(\\.\\d+)?")

    private fun number(m: MatchResult): String {
        val g = m.groupValues
        val prefix = g[1]
        val neg = g[2].isNotEmpty()
        val raw = g[3]
        val sep = if (g[5].isNotEmpty()) g[4] else g[6]
        val unitTok = if (g[5].isNotEmpty()) g[5] else g[7]
        val noun = if (unitTok.isNotEmpty()) NOUNS[unitTok] else null
        val isAbbr = unitTok in SYMBOL_UNITS || unitTok == "ד'"
        // A plain, unknown word after the number is not a unit: leave it as written.
        val tail = if (unitTok.isNotEmpty() && noun == null) sep + unitTok else ""
        val masc = noun?.masc ?: false
        val num = if (THOUSANDS_FMT.matches(raw)) raw.replace(",", "") else raw.replace(',', '.')
        val unitWord: (Boolean) -> String = { plural -> if (noun == null) "" else if (isAbbr) (if (plural) noun.plur else noun.sing) else unitTok }
        val out: String
        if (num.contains('.')) {
            val ip = num.substringBefore('.')
            val fp = num.substringAfter('.')
            val iw = if (ip.length > 1 && ip.startsWith("0")) digits(ip) else numberWords(ip.toLongOrNull() ?: 0, masc)
            val fw = if (fp.length <= 2 && !fp.startsWith("0")) numberWords(fp.toLong(), false) else digits(fp)
            out = "$iw נקודה $fw" + if (noun != null) " " + unitWord(true) else ""
        } else if ((num.length > 1 && num.startsWith("0")) || num.length > 9) {
            out = digits(num) + if (noun != null) " " + unitWord(true) else ""
        } else {
            val n = num.toLong()
            out = when {
                noun != null && n == 1L -> unitWord(false) + " " + (if (masc) "אחד" else "אחת")
                noun != null && n == 2L -> (if (masc) "שני" else "שתי") + " " + unitWord(true)
                noun != null -> numberWords(n, masc) + " " + unitWord(true)
                else -> numberWords(n, false)
            }
        }
        return prefix + (if (neg) "מינוס " else "") + out + tail
    }
}
