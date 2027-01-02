// Render and export share one planar float buffer. Only a small analysis
// history and a single chunk of interleaved PCM are needed on the JS heap.
export type MasterOptions = {
  bits?: 16 | 24 | 32
  target?: -10 | -14 | -16 | null
  onReport?: (report: MasterReport) => void
}
export type MasterReport = {
  inputLufs: number
  inputPeakDb: number
  gainDb: number
  outputLufs: number
  outputPeakDb: number
  limited: boolean
}
export type Signal = Pick<AudioBuffer, 'sampleRate' | 'length' | 'numberOfChannels' | 'getChannelData'>

const chunkFrames = 65536
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

// Two biquads for the BS.1770 K weighting. The RLB high-pass retains its
// specified unscaled numerator. Compute coefficients at the actual rate.
function weighting(rate: number) {
  const k = Math.tan((Math.PI * 1681.974450955533) / rate)
  const q = 0.7071752369554196
  const high = 10 ** (3.999843853973347 / 20)
  const mid = high ** 0.4996667741545416
  const a = 1 + k / q + k * k
  const b0 = (high + (mid * k) / q + k * k) / a
  const b1 = (2 * (k * k - high)) / a
  const b2 = (high - (mid * k) / q + k * k) / a
  const a1 = (2 * (k * k - 1)) / a
  const a2 = (1 - k / q + k * k) / a
  const h = Math.tan((Math.PI * 38.13547087602444) / rate)
  const u = h / 0.5003270373238773
  const d1 = (2 * (h * h - 1)) / (1 + u + h * h)
  const d2 = (1 - u + h * h) / (1 + u + h * h)
  let s1 = 0,
    s2 = 0,
    r1 = 0,
    r2 = 0
  return (x: number) => {
    const y = b0 * x + s1
    s1 = b1 * x - a1 * y + s2
    s2 = b2 * x - a2 * y
    const z = y + r1
    r1 = -2 * y - d1 * z + r2
    r2 = y - d2 * z
    return z
  }
}

// Estimate intersample peaks on a 4x grid. The other quarter phase is the
// mirror of the first. Normalize the windowed-sinc kernels for unity DC.
const taps = 24
function kernel(phase: number) {
  const c = Float64Array.from({ length: taps }, (_, i) => {
    const t = Math.PI * (i - (taps / 2 - 1) - phase)
    return (Math.sin(t) / t) * (0.5 + 0.5 * Math.cos((2 * t) / taps))
  })
  const sum = c.reduce((a, b) => a + b, 0)
  return c.map((v) => v / sum)
}
const quarter = kernel(0.25),
  half = kernel(0.5)
const bound = Math.max(...[quarter, half].map((c) => c.reduce((s, x) => s + Math.abs(x), 0)))

function estimatePeak(x: Float32Array, start: number, end: number, peak: number) {
  // The kernel's l1 norm bounds every interpolation in a quiet block.
  // Skip its convolution whenever the observed peak is already higher.
  const first = start ? start : 1 - taps / 2
  const last = end < x.length ? end : end + taps / 2
  for (let block = first; block < last; block += 64) {
    const stop = Math.min(last, block + 64)
    let max = 0
    for (let i = Math.max(0, block + 1 - taps / 2), n = Math.min(x.length, stop + taps / 2); i < n; i++) {
      max = Math.max(max, Math.abs(x[i]))
    }
    if (max * bound <= peak) continue
    peak = Math.max(peak, max)
    for (let i = block; i < stop; i++) {
      let a = 0,
        b = 0,
        c = 0
      for (let j = 0; j < taps; j++) {
        const sample = x[i + 1 - taps / 2 + j] ?? 0
        a += sample * quarter[j]
        b += sample * half[j]
        c += sample * quarter[taps - 1 - j]
      }
      peak = Math.max(peak, Math.abs(a), Math.abs(b), Math.abs(c))
    }
  }
  return peak
}

/** Peaks take most of the time, and can be left out where only loudness matters. */
export async function analyze(buffer: Signal, peaks = true) {
  const hop = Math.round(buffer.sampleRate / 10)
  const bins = new Float64Array(Math.ceil(buffer.length / hop))
  let peak = 0,
    time = performance.now()
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch)
    const filter = weighting(buffer.sampleRate)
    for (let first = 0; first < data.length; first += chunkFrames) {
      const stop = Math.min(data.length, first + chunkFrames)
      if (peaks) peak = estimatePeak(data, first, stop, peak)
      for (let i = first; i < stop; i++) {
        const z = filter(data[i])
        bins[Math.floor(i / hop)] += z * z
      }
      if (performance.now() - time > 24) {
        await pause()
        time = performance.now()
      }
    }
  }
  if (!Number.isFinite(peak)) throw new Error('Something in this mix produced broken sound. Turn off effects one at a time to find it, then export again.')
  // 400 ms windows stepped by 100 ms. For very short clips report the
  // mean across the available frames instead of inventing silence.
  const blocks = new Float64Array(Math.max(1, Math.floor(buffer.length / hop) - 3))
  if (buffer.length < 4 * hop) blocks[0] = bins.reduce((a, b) => a + b, 0) / buffer.length
  else
    for (let i = 0; i < blocks.length; i++)
      blocks[i] = (bins[i] + bins[i + 1] + bins[i + 2] + bins[i + 3]) / (4 * hop)
  function loudness(gainDb = 0) {
    const power = 10 ** (gainDb / 10)
    const absolute = 10 ** ((-70 + 0.691) / 10) / power
    function mean(threshold: number) {
      let sum = 0,
        count = 0
      for (const block of blocks)
        if (block > threshold) {
          sum += block
          count++
        }
      return count ? sum / count : 0
    }
    const relative = mean(absolute) * 0.1
    return -0.691 + 10 * Math.log10(power * mean(Math.max(absolute, relative)))
  }
  return { peakDb: 20 * Math.log10(peak), loudness }
}

export async function gainReport(
  buffer: Signal,
  target: MasterOptions['target'] | -18 | -20 | -23 | -24,
): Promise<MasterReport> {
  const { loudness, peakDb } = await analyze(buffer)
  const inputLufs = loudness()
  const requested = target != null && Number.isFinite(inputLufs) ? target - inputLufs : 0
  // Leave 0.002 dB for the quantizer and dither. Apply one constant gain,
  // preserving dynamics even when the requested loudness cannot be reached.
  const gainDb = target == null ? 0 : Math.min(requested, -1.002 - peakDb)
  return {
    inputLufs,
    inputPeakDb: peakDb,
    gainDb,
    outputLufs: loudness(gainDb),
    outputPeakDb: peakDb + gainDb,
    limited: gainDb < requested,
  }
}

function header(buffer: Signal, bits: number) {
  const floating = bits === 32
  const size = floating ? 58 : 44
  const align = (buffer.numberOfChannels * bits) / 8
  const bytes = buffer.length * align
  if (bytes + size > 0xffffffff) throw new Error('This mix is too long for one WAV file. Export a shorter section, or use 16-bit.')
  const h = new DataView(new ArrayBuffer(size))
  function tag(i: number, s: string) {
    for (let j = 0; j < s.length; j++) h.setUint8(i + j, s.charCodeAt(j))
  }
  tag(0, 'RIFF')
  h.setUint32(4, size - 8 + bytes + (bytes & 1), true)
  tag(8, 'WAVEfmt ')
  h.setUint32(16, floating ? 18 : 16, true)
  h.setUint16(20, floating ? 3 : 1, true)
  h.setUint16(22, buffer.numberOfChannels, true)
  h.setUint32(24, buffer.sampleRate, true)
  h.setUint32(28, buffer.sampleRate * align, true)
  h.setUint16(32, align, true)
  h.setUint16(34, bits, true)
  if (floating) {
    h.setUint16(36, 0, true)
    tag(38, 'fact')
    h.setUint32(42, 4, true)
    h.setUint32(46, buffer.length, true)
  }
  tag(size - 8, 'data')
  h.setUint32(size - 4, bytes, true)
  return h.buffer
}

export async function masterWav(buffer: Signal, options: MasterOptions = {}): Promise<Blob> {
  const { bits = 16, target, onReport } = options
  if (!buffer.length || ![1, 2].includes(buffer.numberOfChannels))
    throw new Error('Choose mono or stereo audio to export.')
  const parts: BlobPart[] = [header(buffer, bits)]
  const report = target != null || onReport ? await gainReport(buffer, target) : undefined
  const gain = 10 ** ((report?.gainDb ?? 0) / 20)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  const scale = 2 ** (bits - 1)
  // A seeded xorshift32 gives repeatable triangular dither, with independent
  // draws for each interleaved sample. Preserve exact digital zero.
  let seed = 0x75734d67
  const random = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  let time = performance.now()
  for (let first = 0; first < buffer.length; first += chunkFrames) {
    const end = Math.min(buffer.length, first + chunkFrames)
    const chunk = new DataView(new ArrayBuffer(((end - first) * channels.length * bits) / 8))
    let offset = 0
    for (let i = first; i < end; i++)
      for (let ch = 0; ch < channels.length; ch++) {
        const sample = channels[ch][i] * gain
        if (!Number.isFinite(sample)) throw new Error('Something in this mix produced broken sound. Turn off effects one at a time to find it, then export again.')
        if (bits === 32) {
          chunk.setFloat32(offset, sample, true)
          offset += 4
        } else {
          const v =
            sample === 0
              ? 0
              : Math.max(-scale, Math.min(scale - 1, Math.round(sample * scale + random() - random())))
          chunk.setUint16(offset, v & 0xffff, true)
          offset += 2
          if (bits === 24) chunk.setUint8(offset++, v >>> 16)
        }
      }
    parts.push(new Blob([chunk.buffer]))
    if (performance.now() - time > 24) {
      await pause()
      time = performance.now()
    }
  }
  if (((buffer.length * channels.length * bits) / 8) & 1) parts.push(new Uint8Array(1))
  const file = new Blob(parts, { type: 'audio/wav' })
  if (report && onReport) onReport(report)
  return file
}
