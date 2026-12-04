package com.shaymark.aawebview

/**
 * HTTP Range resolution for the phone-media file server (pure Kotlin, JVM-unit-testable).
 *
 * - no / unparsable header, or unknown size  -> FULL (200, whole file)
 * - "bytes=a-b", "bytes=a-", "bytes=-n"        -> PARTIAL (206), end clamped to the last byte
 * - multi-range ("bytes=0-1,5-9")             -> first range only (browsers' media stack never sends several)
 * - start beyond the end of the file           -> UNSATISFIABLE (416)
 */
object RangeSpec {
    enum class Kind { FULL, PARTIAL, UNSATISFIABLE }
    data class Resolved(val kind: Kind, val start: Long, val end: Long)

    private val RE = Regex("""^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*(?:,.*)?$""", RegexOption.IGNORE_CASE)

    fun resolve(header: String?, size: Long): Resolved {
        val full = Resolved(Kind.FULL, 0, if (size > 0) size - 1 else -1)
        if (header == null || size <= 0) return full
        val m = RE.find(header) ?: return full
        val a = m.groupValues[1]; val b = m.groupValues[2]
        if (a.isEmpty() && b.isEmpty()) return full
        val start: Long
        var end = size - 1
        if (a.isEmpty()) {                       // suffix: last n bytes
            val n = b.toLongOrNull() ?: return full
            if (n == 0L) return Resolved(Kind.UNSATISFIABLE, 0, -1)
            start = (size - n).coerceAtLeast(0)
        } else {
            start = a.toLongOrNull() ?: return full
            if (b.isNotEmpty()) end = minOf(b.toLongOrNull() ?: return full, size - 1)
        }
        if (start >= size || start > end) return Resolved(Kind.UNSATISFIABLE, start, end)
        return Resolved(Kind.PARTIAL, start, end)
    }
}
