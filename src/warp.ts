import { clamp, uid, type Clip } from './model'
import { sourceMap } from './tempoEdits'
import { sliceClip } from './utils'

export interface Anchor {
  from: number
  to: number
}
export interface Rhythm {
  bpm?: number
  confidence: number
  hits: number[]
  attacks: { seconds: number; level: number }[]
  clipped: boolean
  peak: number
}

const origin = { from: 0, to: 0 },
  end = { from: 1, to: 1 }

// All anchors are normalized to the region. Inverting this map lets the user
// insert a new marker without changing any of the timing edits already made.
export function warpPosition(position: number, anchors: Anchor[], inverse = false) {
  const [a, b] = inverse ? (['to', 'from'] as const) : (['from', 'to'] as const)
  let left = origin
  for (const right of anchors) {
    if (position <= right[a])
      return left[b] + ((position - left[a]) * (right[b] - left[b])) / (right[a] - left[a])
    left = right
  }
  return left[b] + ((position - left[a]) * (1 - left[b])) / (1 - left[a])
}

export function limitPin(anchors: Anchor[], index: number, target: number, bpm: number) {
  const prev = anchors[index - 1] ?? origin
  const next = anchors[index + 1] ?? end
  const before = anchors[index].from - prev.from
  const after = next.from - anchors[index].from
  // Both neighboring slices must stay inside the project's allowed tempo range.
  const min = Math.max(prev.to + (before * 20) / bpm, next.to - (after * 400) / bpm)
  const max = Math.min(prev.to + (before * 400) / bpm, next.to - (after * 20) / bpm)
  return clamp(target, min, max)
}

export function quantizeAnchors(
  anchors: Anchor[],
  bpm: number,
  duration: number,
  step: number,
  strength: number,
) {
  const result = anchors.map((a) => ({ ...a }))
  for (let i = 0; i < result.length; i++) {
    const current = result[i].to
    const target = (Math.round((current * duration) / step) * step) / duration
    if (target <= 0 || target >= 1) continue
    const left = result[i - 1]?.to ?? 0,
      right = result[i + 1]?.to ?? 1
    if (target <= left || target >= right) continue
    result[i].to = limitPin(result, i, current + (target - current) * strength, bpm)
  }
  return result
}

export function nativeSeconds(clip: Clip, projectBpm: number) {
  return sourceMap(clip, projectBpm).seconds(clip.duration)
}

export function warpClip(
  clip: Clip,
  projectBpm: number,
  bpm: number,
  anchors: Anchor[],
  gain?: number,
): Clip[] {
  if (!clip.audio) throw new Error('Select an audio clip.')
  if (!(bpm >= 20 && bpm <= 400)) throw new Error('Choose a source tempo from 20 to 400 BPM.')
  const seconds = nativeSeconds(clip, projectBpm)
  const duration = (seconds * bpm) / 60
  if (clip.sourceTempos?.length) {
    // Flex markers are expressed in the original recording's time domain.
    // A gain-only edit should keep the performance map unchanged.
    if (!anchors.length && Math.abs(duration - clip.duration) < 0.000001)
      return [{ ...clip, gain: gain ?? clip.gain }]
    clip = { ...clip, sourceBpm: (clip.duration * 60) / seconds, sourceTempos: undefined }
  }
  if (!anchors.length) return [{ ...clip, duration, sourceBpm: bpm, gain: gain ?? clip.gain }]
  const marks = [origin, ...anchors, end]
  return marks.slice(1).map((stop, i) => {
    const begin = marks[i]
    if (!(stop.to > begin.to && stop.from > begin.from)) throw new Error('Move the markers apart.')
    const native = (bpm * (stop.to - begin.to)) / (stop.from - begin.from)
    if (!(native >= 19.99999 && native <= 400.00001))
      throw new Error('Move the markers closer to their original timing or reset them.')
    const section = sliceClip(
      clip,
      clip.duration * begin.from,
      clip.duration * (stop.from - begin.from),
      projectBpm,
    )
    const length = duration * (stop.to - begin.to)
    const scale = length / section.duration
    const fadeIn = clip.fadeIn ?? 0,
      fadeOut = clip.fadeOut ?? 0
    return {
      ...section,
      id: i ? uid() : clip.id,
      start: clip.start + duration * begin.to,
      duration: length,
      sourceBpm: Math.abs(native - bpm) < 1e-8 ? bpm : clamp(native, 20, 400),
      fadeIn: Math.min(length, Math.max(0, fadeIn - begin.from * clip.duration) * scale),
      fadeOut: Math.min(length, Math.max(0, fadeOut - (1 - stop.from) * clip.duration) * scale),
      gain: gain ?? clip.gain,
    }
  })
}

// Estimate tempo on a 200 Hz onset envelope. A low band and a difference
// channel pick up both kicks and high-frequency attacks. Log compression
// moderates the influence of a single loud drum or clipped transient.
export function analyzeRhythm(channels: Float32Array[], rate: number, preferred?: number, lead = 0): Rhythm {
  const hop = Math.max(1, Math.round(rate * 0.005)),
    hz = rate / hop
  const length = channels[0].length - lead
  const count = Math.ceil(length / hop)
  const novelty = new Float32Array(count)
  let peak = 0
  for (const signal of channels) {
    let low = 0,
      leadChange = 0,
      prev = 0,
      lowEnergy = 0,
      hiEnergy = 0,
      power = 0
    const coef = 1 - Math.exp((-2 * Math.PI * 180) / rate)
    // Start fresh after a quiet gap. A loud click just before that gap
    // must not raise the threshold for the first tap in this region.
    const sounding = signal
      .subarray(Math.max(0, lead - Math.ceil(0.002 * rate)), lead)
      .some((x) => Math.abs(x) > 0.0001)
    // Negative windows seed the energy history but never contribute to
    // the region's peaks, tempo, marker positions or detected attacks.
    for (let i = sounding ? -Math.ceil(lead / hop) : 0; i < count; i++) {
      let l = 0,
        h = 0,
        p = 0
      const start = Math.max(0, lead + i * hop),
        stop = Math.min(signal.length, lead + (i + 1) * hop)
      for (let j = start; j < stop; j++) {
        const x = signal[j]
        if (i >= 0) peak = Math.max(peak, Math.abs(x))
        low += coef * (x - low)
        l += low * low
        h += (x - prev) ** 2
        p += x * x
        prev = x
      }
      const window = i < 0 ? stop - start : hop
      const bass = Math.log1p(75 * Math.sqrt(l / window))
      const air = Math.log1p(125 * Math.sqrt(h / window))
      const energy = Math.log1p(56 * Math.sqrt(p / window))
      const change =
        Math.max(0, bass - lowEnergy) + 0.8 * Math.max(0, air - hiEnergy) + Math.max(0, energy - power)
      if (i > 0 || (i === 0 && change > leadChange)) novelty[i] = Math.max(novelty[i], change)
      lowEnergy = 0.65 * lowEnergy + 0.35 * bass
      hiEnergy = 0.65 * hiEnergy + 0.35 * air
      power = 0.65 * power + 0.35 * energy
      if (i === -1) {
        leadChange = change
        lowEnergy = Math.max(lowEnergy, bass)
        hiEnergy = Math.max(hiEnergy, air)
        power = Math.max(power, energy)
      }
    }
  }
  const smoothed = novelty.map((v, i) => v + 0.72 * (novelty[i - 1] || 0) + 0.4 * (novelty[i - 2] || 0))
  let max = 0
  for (const v of smoothed) max = Math.max(v, max)
  const ranked: number[] = []
  for (let i = 0; i < count; i++) {
    const value = smoothed[i]
    if (value < Math.max(0.15, 0.1 * max) || value < (smoothed[i - 1] || 0) || value < (smoothed[i + 1] || 0))
      continue
    let mean = 0
    for (let j = i - 10; j <= i + 10; j++) mean += smoothed[j] || 0
    if (value > (2 * mean) / 21) ranked.push(i)
  }
  ranked.sort((a, b) => smoothed[b] - smoothed[a])
  const hits: number[] = []
  const attacks: Rhythm['attacks'] = []
  let clipped = false
  const used = new Uint8Array(count)
  const onset = new Float32Array(count)
  for (const i of ranked) {
    if (used[i]) continue
    used.fill(1, Math.max(0, i - 12), i + 13)
    let attack = i
    while (attack > 0 && i - attack < 4 && novelty[attack - 1] > 0.07 * smoothed[i]) attack--
    // Timing pins deliberately skip both edges. A drum part needs the
    // downbeat too. Capture source seconds and local amplitude separately.
    if (attacks.length < 512) {
      const begin = attack * hop
      const stop = Math.min(length, begin + Math.round(rate * 0.025))
      let level = 0
      for (const signal of channels)
        for (let k = begin; k < stop; k++) level = Math.max(level, Math.abs(signal[lead + k]))
      if (level > 0) attacks.push({ seconds: begin / rate, level: level / peak })
    } else clipped = true
    const at = (attack * hop) / length
    if (at > 0.001 && at < 0.999 && hits.length < 512) hits.push(at)
    for (let j = Math.max(0, attack - 5); j <= Math.min(count - 1, attack + 5); j++)
      onset[j] += Math.sqrt(smoothed[i]) * Math.exp(-0.5 * ((j - attack) / 2) ** 2)
  }
  const uncertain = { hits, peak, attacks, clipped, confidence: 0 }
  if (hits.length < 2 || length < rate * 1.2) return uncertain
  // Evaluate offset-normalized autocorrelation. Reward repeated beats while
  // retaining a weak preference for the conventional quarter-note octave.
  const limit = Math.min(Math.floor(count * 0.8), Math.ceil((hz * 60) / 52) * 3 + 2)
  const correlations = new Float32Array(limit + 1)
  for (let lag = 1; lag <= limit; lag++) {
    let both = 0,
      power = 1e-9
    for (let i = lag; i < count; i++) {
      const x = onset[i],
        y = onset[i - lag]
      both += x * y
      power += x * x + y * y
    }
    correlations[lag] = (2 * both) / power
  }
  let best = 0,
    score = 0
  const value = (i: number) => {
    const tempo = (60 * hz) / i
    const prior = Math.exp(-0.12 * Math.log2(tempo / 122) ** 2)
    return prior * (correlations[i] + 0.35 * (correlations[2 * i] || 0) + 0.18 * (correlations[3 * i] || 0))
  }
  for (
    let lag = Math.ceil((60 * hz) / 220);
    lag <= Math.min(limit - 1, count * 0.51, (hz * 60) / 52);
    lag++
  ) {
    const v = value(lag)
    if (v > score) {
      score = v
      best = lag
    }
  }
  if (score < 0.31 || correlations[best] < 0.19) return uncertain
  // Fast click tracks often score equally well at half tempo. Prefer the
  // faster interpretation when its onsets are just as strongly periodic.
  const fast = Math.round(best / 2)
  const aligned = preferred !== undefined && Math.abs((hz * 120) / best - preferred) < 1.5
  if ((hz * 60) / fast <= 220 && correlations[fast] > (aligned ? 0.4 : 0.88) * correlations[best]) best = fast
  const a = correlations[best - 1],
    b = correlations[best],
    c = correlations[best + 1]
  const offset = clamp((a - c) / 2 / (a + c - 2 * b || 1), -0.5, 0.5)
  const raw = (60 * hz) / (best + offset)
  const bpm = Math.abs(raw - Math.round(raw)) < 0.24 ? Math.round(raw) : Math.round(raw * 10) / 10
  return { ...uncertain, bpm, confidence: Math.min(1, correlations[best]) }
}
