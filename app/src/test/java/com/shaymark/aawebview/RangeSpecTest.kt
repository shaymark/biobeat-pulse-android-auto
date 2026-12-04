package com.shaymark.aawebview

import com.shaymark.aawebview.RangeSpec.Kind
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream

class RangeSpecTest {
    private val size = 1000L
    private fun r(h: String?, s: Long = size) = RangeSpec.resolve(h, s)

    @Test fun noHeaderIsFull() { assertEquals(Kind.FULL, r(null).kind); assertEquals(999L, r(null).end) }
    @Test fun openEnded() { val x = r("bytes=0-"); assertEquals(Kind.PARTIAL, x.kind); assertEquals(0L, x.start); assertEquals(999L, x.end) }
    @Test fun middle() { val x = r("bytes=100-199"); assertEquals(100L, x.start); assertEquals(199L, x.end) }
    @Test fun endClamped() { assertEquals(999L, r("bytes=900-5000").end) }
    @Test fun suffix() { val x = r("bytes=-100"); assertEquals(900L, x.start); assertEquals(999L, x.end) }
    @Test fun suffixLargerThanFile() { assertEquals(0L, r("bytes=-5000").start) }
    @Test fun startPastEnd() { assertEquals(Kind.UNSATISFIABLE, r("bytes=1000-").kind); assertEquals(Kind.UNSATISFIABLE, r("bytes=5000-6000").kind) }
    @Test fun reversed() { assertEquals(Kind.UNSATISFIABLE, r("bytes=500-100").kind) }
    @Test fun multiRangeUsesFirst() { val x = r("bytes=0-9,20-29"); assertEquals(Kind.PARTIAL, x.kind); assertEquals(9L, x.end) }
    @Test fun garbageIsFull() { assertEquals(Kind.FULL, r("items=0-5").kind); assertEquals(Kind.FULL, r("bytes=-").kind); assertEquals(Kind.FULL, r("").kind) }
    @Test fun unknownSizeIsFull() { assertEquals(Kind.FULL, r("bytes=10-", -1).kind); assertEquals(Kind.FULL, r("bytes=10-", 0).kind) }
    @Test fun caseAndSpaces() { assertEquals(Kind.PARTIAL, r("Bytes = 5 - 9").kind) }
    @Test fun lastByte() { val x = r("bytes=999-999"); assertEquals(999L, x.start); assertEquals(999L, x.end) }
    @Test fun hugeFile() { val x = RangeSpec.resolve("bytes=4000000000-", 5_000_000_000L); assertEquals(4_000_000_000L, x.start); assertEquals(4_999_999_999L, x.end) }
}
