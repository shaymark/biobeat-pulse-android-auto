package com.shaymark.aawebview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class VizCoreTest {
    private fun u(b: Byte) = b.toInt() and 0xff

    @Test fun dbMapping() {
        assertEquals(0, VizCore.dbToByte(-100.0, -90.0, -20.0))
        assertEquals(255, VizCore.dbToByte(0.0, -90.0, -20.0))
        assertEquals(128, VizCore.dbToByte(-55.0, -90.0, -20.0))
        assertEquals(0, VizCore.dbToByte(Double.NaN, -90.0, -20.0))
    }

    @Test fun fftFindsSineBin() {
        val n = 64; val re = DoubleArray(n) { sin(2 * PI * 5 * it / n) }; val im = DoubleArray(n)
        VizCore.fft(re, im)
        val mag = DoubleArray(n / 2) { Math.hypot(re[it], im[it]) }
        assertEquals(5, mag.indices.maxByOrNull { mag[it] })
        assertEquals(n / 2.0, mag[5], 1e-6)
    }

    @Test fun pcmFramePeaksAtToneFrequency() {
        val n = 1024; val rate = 22050.0; val hz = 1000.0
        val pcm = ShortArray(n) { (sin(2 * PI * hz * it / rate) * 16000).toInt().toShort() }
        val f = ByteArray(VizCore.BINS); val w = ByteArray(VizCore.WAVE)
        VizCore.pcmFrame(pcm, f, w)
        val peak = (0 until VizCore.BINS).maxByOrNull { u(f[it]) }!!
        val expected = (hz / (rate / 2) * VizCore.BINS).toInt()
        assertTrue("peak $peak vs $expected", kotlin.math.abs(peak - expected) <= 1)
        assertEquals(255, u(f[peak]))
        assertTrue(u(f[VizCore.BINS - 1]) < 60)
        assertTrue((0 until VizCore.WAVE).any { u(w[it]) > 170 } && (0 until VizCore.WAVE).any { u(w[it]) < 86 })
    }

    @Test fun silenceIsZero() {
        val f = ByteArray(VizCore.BINS); val w = ByteArray(VizCore.WAVE)
        VizCore.pcmFrame(ShortArray(1024), f, w)
        assertTrue(f.all { it.toInt() == 0 }); assertTrue(w.all { u(it) == 128 })
    }

    @Test fun visualizerFftLayout() {
        val fft = ByteArray(1024)   // capture size 1024 -> 512 bins
        fft[2 * 100] = 127; fft[2 * 100 + 1] = 0   // bin 100 strong
        val out = ByteArray(VizCore.BINS)
        VizCore.visualizerFft(fft, out)
        assertEquals(255, u(out[50]))              // 512 bins pooled in pairs -> slot 50
        assertEquals(0, u(out[10]))
        assertEquals(0, u(out[200]))
    }

    @Test fun waveResample() {
        val src = ByteArray(1024) { (it / 4).toByte() }
        val out = ByteArray(VizCore.WAVE); VizCore.waveU8(src, out)
        assertEquals(0, u(out[0])); assertEquals(255, u(out[255]))
        val e = ByteArray(VizCore.WAVE); VizCore.waveU8(ByteArray(0), e); assertTrue(e.all { u(it) == 128 })
    }
}
