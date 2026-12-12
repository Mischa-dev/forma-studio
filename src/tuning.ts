import type { Tuning } from './tuningSchema'
export type { Tuning } from './tuningSchema'

export const pitchClasses = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const scales = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}

export function defaultTuning(key: string, hard = false): Tuning {
  const match = key
    .trim()
    .replace('♯', '#')
    .replace('♭', 'b')
    .match(/^([A-G])([#b]?)\s*(m(?!aj)|min(?:or)?)?/i)
  const letter = pitchClasses.indexOf(match?.[1].toUpperCase() ?? 'C')
  const root = (12 + letter + (match?.[2] === '#' ? 1 : match?.[2] === 'b' ? -1 : 0)) % 12
  return {
    enabled: true,
    root,
    scale: match ? (match[3] ? 'minor' : 'major') : 'chromatic',
    strength: hard ? 1 : 0.78,
    speed: hard ? 0 : 55,
  }
}

export function inScale(midi: number, settings: Tuning) {
  return scales[settings.scale].includes((midi - settings.root + 120) % 12)
}

export function nearestPitch(pitch: number, settings: Tuning, previous = 0) {
  let best = Math.round(pitch),
    distance = Infinity
  for (let note = best - 2, stop = best + 2; note <= stop; note++) {
    if (!inScale(note, settings)) continue
    const d = Math.abs(note - pitch) - (previous === note ? 0.16 : 0)
    if (d < distance) {
      best = note
      distance = d
    }
  }
  return best
}

export type PitchAnalysis = {
  hop: number
  duration: number
  pitch: Float32Array
  confidence: Float32Array
}
export type PitchRegion = { start: number; end: number; pitch: number; manual: boolean }
export const frequency = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)
export const midiPitch = (hz: number) => 69 + 12 * Math.log2(hz / 440)

// Estimate from a 42 ms mono window. A normalized square difference compares
// candidate periods. Interpolating the local maxima gives fractional periods.
// All scratch space is reused so this also runs in the live audio callback.
export class PitchDetector {
  readonly stride: number
  readonly length: number
  readonly samples: Float32Array
  readonly scores: Float32Array
  readonly rate: number
  confidence = 0

  constructor(sampleRate: number) {
    this.stride = Math.max(1, Math.round(sampleRate / 9600))
    this.rate = sampleRate / this.stride
    this.samples = new Float32Array(Math.round(0.042 * this.rate))
    this.length = this.samples.length * this.stride
    this.scores = new Float32Array(Math.ceil(this.rate / 62) + 2)
  }

  measure(signal: Float32Array, offset: number) {
    const { samples, scores, stride, rate } = this
    this.confidence = 0
    let mean = 0
    for (let i = 0, j = offset; i < samples.length; i++) {
      let sum = 0
      for (let k = 0; k < stride; k++, j++) sum += signal[j] || 0
      mean += samples[i] = sum / stride
    }
    mean /= samples.length
    let energy = 0
    for (let i = 0; i < samples.length; i++) {
      const v = (samples[i] -= mean)
      energy += v * v
    }
    if (energy / samples.length < 4e-7) return 0

    let peak = 0,
      norm = 2 * energy
    scores[0] = 1
    const minLag = Math.floor(rate / 1200)
    let end = scores.length - 1
    for (let lag = 1; lag <= end; lag++) {
      norm -= samples[lag - 1] ** 2 + samples[samples.length - lag] ** 2
      if (lag < minLag - 1) continue
      let xy = 0
      for (let i = 0; i < samples.length - lag; i++) xy += samples[i] * samples[i + lag]
      scores[lag] = (2 * xy) / (norm + 1e-10)
      if (lag > minLag && scores[lag - 1] > scores[lag] && scores[lag - 1] >= scores[lag - 2]) {
        peak = Math.max(peak, scores[lag - 1])
        if (peak > 0.992) {
          end = lag
          break
        }
      }
    }
    // Reject noise and sibilants. Prefer the first strong alignment over
    // later integer multiples of it, which would give octave errors.
    if (peak < 0.69) return 0
    for (let i = minLag; i < end; i++) {
      const a = scores[i - 1],
        b = scores[i],
        c = scores[i + 1]
      if (b < Math.max(0.69, peak * 0.934) || a > b || b <= c) continue
      const fraction = (0.5 * (a - c)) / (a + c - 2 * b)
      this.confidence = Math.min(1, b)
      return midiPitch(rate / (i + fraction))
    }
    return 0
  }
}

export function analyzePitch(signal: Float32Array, sampleRate: number): PitchAnalysis {
  const detector = new PitchDetector(sampleRate)
  const step = Math.round(sampleRate * 0.01)
  const count = Math.ceil(signal.length / step)
  const raw = new Float32Array(count),
    confidence = new Float32Array(count)
  if (signal.length >= detector.length) {
    for (let i = 0; i < count; i++) {
      const at = Math.round((i + 0.5) * step - detector.length / 2)
      raw[i] = detector.measure(signal, Math.max(0, Math.min(signal.length - detector.length, at)))
      confidence[i] = detector.confidence
    }
  }
  const pitch = raw.slice()
  // Remove a single-frame outlier only when its neighbors agree.
  for (let i = 1; i < count - 1; i++) {
    const a = raw[i - 1],
      b = raw[i],
      c = raw[i + 1]
    if (a && c && Math.abs(a - c) < 0.75 && (Math.abs(a - b) > 0.7 || Math.abs(b - c) > 0.7)) {
      pitch[i] = (a + c) / 2
      confidence[i] = Math.min(confidence[i - 1], confidence[i + 1])
    }
  }
  // Leave short consonants and low-confidence noise intact.
  for (let i = 0; i < count;) {
    if (!pitch[i]) {
      i++
      continue
    }
    let end = i + 1,
      strength = confidence[i]
    while (end < count && pitch[end] && Math.abs(pitch[end] - pitch[end - 1]) < 5) {
      strength += confidence[end]
      end++
    }
    if (end - i < 3 || (end - i < 7 && strength / (end - i) < 0.9)) pitch.fill(0, i, end)
    i = end
  }
  return { pitch, confidence, duration: signal.length / sampleRate, hop: step / sampleRate }
}

export function tuningPlan(analysis: PitchAnalysis, settings: Tuning) {
  const { pitch, hop, duration } = analysis
  const target = new Int16Array(pitch.length)
  const manual = new Uint8Array(pitch.length)
  const adjusted = new Float32Array(pitch.length)
  for (let i = 0; i < pitch.length; i++) {
    if (pitch[i]) target[i] = nearestPitch(pitch[i], settings, target[i - 1])
  }
  // A neighboring note lasting only a couple of frames is usually vibrato
  // or a slide between two longer notes. Keep the attack of the real note.
  for (let i = 0; i < target.length;) {
    let stop = i + 1
    while (stop < target.length && target[stop] === target[i]) stop++
    if (target[i] && stop - i < 4) {
      const before = target[i - 1] || 0,
        after = target[stop] || 0
      if (before && Math.abs(before - target[i]) <= 2) target.fill(before, i, stop)
      else if (after && Math.abs(after - target[i]) <= 2) target.fill(after, i, stop)
    }
    i = stop
  }
  for (const override of settings.overrides ?? []) {
    const start = Math.max(0, Math.round(override.start / hop))
    const end = Math.min(target.length, Math.round(override.end / hop))
    for (let i = start; i < end; i++) {
      if (!pitch[i]) continue
      target[i] = Math.max(Math.ceil(pitch[i] - 12), Math.min(Math.floor(pitch[i] + 12), override.pitch))
      manual[i] = 1
    }
  }
  // Smooth the amount of pitch motion rather than the sung pitch itself.
  // A longer time constant retains vibrato and bends while correcting drift.
  let delta = 0
  const alpha = settings.speed <= 0 ? 1 : 1 - Math.exp((-1000 * hop) / settings.speed)
  const strength = settings.enabled ? settings.strength : 0
  for (let i = 0; i < pitch.length; i++) {
    if (!pitch[i]) {
      delta = 0
      continue
    }
    if (Math.abs(pitch[i] - pitch[i - 1]) > 2.5) delta = 0
    delta += alpha * (target[i] - pitch[i] - delta)
    adjusted[i] = pitch[i] + delta * strength
  }
  const notes: PitchRegion[] = []
  for (let i = 0; i < pitch.length;) {
    let end = i + 1
    while (end < pitch.length && target[end] === target[i] && manual[i] === manual[end]) end++
    if (target[i])
      notes.push({
        start: i * hop,
        end: Math.min(duration, end * hop),
        pitch: target[i],
        manual: !!manual[i],
      })
    i = end
  }
  return { adjusted, notes }
}

// Sample pitch midway between analysis frames. Never interpolate across a
// consonant or an abrupt note boundary.
function contour(track: Float32Array, frame: number, lo: number, hi: number) {
  if (frame <= lo) return track[lo]
  if (frame >= hi - 1) return track[hi - 1]
  const i = Math.floor(frame)
  return track[i] + (track[i + 1] - track[i]) * (frame - i)
}

function periodAt(track: Float32Array, position: number, step: number, rate: number, lo: number, hi: number) {
  const pitch = contour(track, position / step - 0.5, lo, hi)
  const period = rate / frequency(pitch)
  return rate / frequency(contour(track, (position + period * 0.5) / step - 0.5, lo, hi))
}

const windowTable = Float32Array.from({ length: 4097 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 4096))

// Time-domain pitch-synchronous overlap-add. Read short grains from the
// original waveform at its own speed (retaining much of the vocal envelope),
// but overlap them at the corrected period. The same marks and windows apply
// to every channel. Unvoiced regions and the original sample count survive.
export function retune(
  channels: Float32Array[],
  sampleRate: number,
  analysis: PitchAnalysis,
  settings: Tuning,
) {
  const { pitch, hop } = analysis
  if (!settings.enabled || settings.strength === 0 || !pitch.some(Boolean)) return channels
  const { adjusted } = tuningPlan(analysis, settings)
  const step = Math.round(sampleRate * hop)
  const length = channels[0].length
  const result = channels.map((ch) => ch.slice())
  const weights = new Float32Array(length)

  for (let lo = 0; lo < pitch.length;) {
    if (!pitch[lo]) {
      lo++
      continue
    }
    let hi = lo + 1
    let maxShift = Math.abs(adjusted[lo] - pitch[lo])
    while (hi < pitch.length && pitch[hi] && Math.abs(pitch[hi] - pitch[hi - 1]) < 2.5) {
      maxShift = Math.max(maxShift, Math.abs(adjusted[hi] - pitch[hi]))
      hi++
    }
    if (hi - lo < 3 || maxShift < 0.006) {
      lo = hi
      continue
    }
    const first = lo * step,
      last = Math.min(length, hi * step)
    for (const output of result) output.fill(0, first, last)
    let src = first
    let period = periodAt(pitch, src, step, sampleRate, lo, hi)
    for (let dst = first; dst < last + period;) {
      // Match the closest source cycle. Reuse or skip cycles instead of
      // resampling the whole utterance and moving the singer out of time.
      while (src + period * 0.5 < dst) {
        src += period
        period = periodAt(pitch, src, step, sampleRate, lo, hi)
      }
      const spacing = periodAt(adjusted, dst, step, sampleRate, lo, hi)
      const width = Math.max(period, spacing) * 1.04
      const shift = src - dst
      const offset = Math.floor(shift),
        fraction = shift - offset
      const a = Math.max(first, Math.ceil(dst - width), -offset)
      const b = Math.min(last, Math.ceil(dst + width), length - 1 - offset)
      for (let i = a; i < b; i++) {
        const weight = windowTable[Math.floor((4096 * Math.abs(i - dst)) / width)]
        weights[i] += weight
        const j = i + offset
        for (let ch = 0; ch < channels.length; ch++) {
          const source = channels[ch]
          result[ch][i] += weight * (source[j] + fraction * (source[j + 1] - source[j]))
        }
      }
      dst += spacing
    }
    const fade = Math.min((last - first) / 3, sampleRate * 0.009)
    for (let ch = 0; ch < channels.length; ch++) {
      const source = channels[ch],
        output = result[ch]
      for (let i = first; i < last; i++) {
        const wet = Math.min(1, (i - first) / fade, (last - 1 - i) / fade)
        const v = weights[i] > 0.005 ? output[i] / weights[i] : source[i]
        output[i] = source[i] + (v - source[i]) * wet
      }
    }
    lo = hi
  }
  return result
}
