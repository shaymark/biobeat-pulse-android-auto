package com.shaymark.aawebview

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 2.35 «🌈 ויזואלייזר» (/viz/): pure math shared by both native sources (no Android types, unit-tested).
 * Every frame sent to the page is two byte arrays, like Web Audio's AnalyserNode:
 *   freq[BINS]  0..255  = magnitude in dB mapped linearly from [minDb, maxDb] (linear frequency 0..rate/2)
 *   wave[WAVE]  0..255  = waveform, 128 = silence
 */
object VizCore {
    const val BINS = 256
    const val WAVE = 256

    fun dbToByte(db: Double, minDb: Double, maxDb: Double): Int {
        if (db.isNaN() || db <= minDb) return 0
        if (db >= maxDb) return 255
        return ((db - minDb) / (maxDb - minDb) * 255.0 + 0.5).toInt().coerceIn(0, 255)
    }

    /**
     * android.media.audiofx.Visualizer.getFft() layout for capture size n: [0]=Re(DC), [1]=Re(n/2),
     * then (Re, Im) pairs for k = 1 .. n/2-1, signed bytes. Writes BINS bytes (max of the bins that fall in each slot).
     */
    fun visualizerFft(fft: ByteArray, out: ByteArray, minDb: Double = -50.0, maxDb: Double = 0.0) {
        val half = fft.size / 2
        if (half < 2) { out.fill(0); return }
        val mags = DoubleArray(half)
        mags[0] = kotlin.math.abs(fft[0].toDouble())
        for (k in 1 until half) {
            val re = fft[2 * k].toDouble(); val im = fft[2 * k + 1].toDouble()
            mags[k] = sqrt(re * re + im * im)
        }
        fold(mags) { m -> dbToByte(20.0 * log10(m / 128.0 + 1e-9), minDb, maxDb) }.copyInto(out)
    }

    /** Max-pool [mags] into BINS slots, then map each slot through [toByte]. */
    fun fold(mags: DoubleArray, toByte: (Double) -> Int): ByteArray {
        val out = ByteArray(BINS)
        val m = mags.size
        for (i in 0 until BINS) {
            val a = i * m / BINS
            val b = maxOf(a + 1, (i + 1) * m / BINS)
            var mx = 0.0
            for (k in a until minOf(b, m)) if (mags[k] > mx) mx = mags[k]
            out[i] = toByte(mx).toByte()
        }
        return out
    }

    /** Resample unsigned 8-bit waveform (Visualizer.getWaveForm) to WAVE points. */
    fun waveU8(src: ByteArray, out: ByteArray) {
        if (src.isEmpty()) { out.fill(128.toByte()); return }
        for (i in 0 until WAVE) out[i] = src[(i.toLong() * src.size / WAVE).toInt()]
    }

    private val hannCache = HashMap<Int, DoubleArray>()
    fun hann(n: Int): DoubleArray = synchronized(hannCache) {
        hannCache.getOrPut(n) { DoubleArray(n) { 0.5 - 0.5 * cos(2.0 * PI * it / (n - 1)) } }
    }

    /** In-place iterative radix-2 FFT; size must be a power of two. */
    fun fft(re: DoubleArray, im: DoubleArray) {
        val n = re.size
        require(n == im.size && n > 0 && (n and (n - 1)) == 0) { "power of two" }
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
        }
        var len = 2
        while (len <= n) {
            val ang = -2.0 * PI / len
            val wr = cos(ang); val wi = sin(ang)
            var s = 0
            while (s < n) {
                var cr = 1.0; var ci = 0.0
                for (k in 0 until len / 2) {
                    val a = s + k; val b = a + len / 2
                    val xr = re[b] * cr - im[b] * ci; val xi = re[b] * ci + im[b] * cr
                    re[b] = re[a] - xr; im[b] = im[a] - xi
                    re[a] += xr; im[a] += xi
                    val ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr
                }
                s += len
            }
            len = len shl 1
        }
    }

    /**
     * Microphone frame: the last n (power of two) 16-bit samples -> freq + wave bytes.
     * Full-scale sine ≈ 0 dB; default range [-90, -20] dB suits a phone mic in a car.
     */
    fun pcmFrame(pcm: ShortArray, freq: ByteArray, wave: ByteArray, minDb: Double = -90.0, maxDb: Double = -20.0) {
        val n = pcm.size
        val w = hann(n)
        val re = DoubleArray(n) { pcm[it] / 32768.0 * w[it] }
        val im = DoubleArray(n)
        fft(re, im)
        val norm = n / 4.0   // Hann coherent gain 0.5 × n/2
        val mags = DoubleArray(n / 2) { sqrt(re[it] * re[it] + im[it] * im[it]) / norm }
        fold(mags) { m -> dbToByte(20.0 * log10(m + 1e-12), minDb, maxDb) }.copyInto(freq)
        for (i in 0 until WAVE) {
            val s = pcm[(i.toLong() * n / WAVE).toInt()].toInt()
            wave[i] = (128 + s / 256).coerceIn(0, 255).toByte()
        }
    }
}
