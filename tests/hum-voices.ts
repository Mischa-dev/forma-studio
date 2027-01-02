/** Made-up voices that hum tunes whose notes are known, for measuring how well humming is read. */
export type Sung = { pitch: number; start: number; end: number }
export type Voice = {
  /** Wobble depth in semitones and speed in Hz. */
  wobble?: number
  wobbleRate?: number
  /** How long the pitch takes to slide into each note, in seconds. */
  slide?: number
  /** Random error of each note, and the slow drift by the end, in semitones. */
  loose?: number
  drift?: number
  offset?: number
  /** Each note starts with a soft consonant, or runs on from the last. */
  join?: 'da' | 'hum'
  noise?: 'hiss' | 'room' | 'mains' | 'fan'
  /** How far the voice stands above the noise, in dB. */
  above?: number
  breath?: number
  seed?: number
}
export const rate = 44100
export function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** Old tunes anyone may use, as [semitones above the first note, beats]. */
export const tunes: Record<string, [number, number][]> = {
  'Ode to Joy': [
    [4, 1],
    [4, 1],
    [5, 1],
    [7, 1],
    [7, 1],
    [5, 1],
    [4, 1],
    [2, 1],
    [0, 1],
    [0, 1],
    [2, 1],
    [4, 1],
    [4, 1.5],
    [2, 0.5],
    [2, 2],
  ],
  Twinkle: [
    [0, 1],
    [0, 1],
    [7, 1],
    [7, 1],
    [9, 1],
    [9, 1],
    [7, 2],
    [5, 1],
    [5, 1],
    [4, 1],
    [4, 1],
    [2, 1],
    [2, 1],
    [0, 2],
  ],
  'Amazing Grace': [
    [-5, 1],
    [0, 2],
    [4, 0.5],
    [0, 0.5],
    [4, 2],
    [2, 1],
    [0, 2],
    [-3, 1],
    [-5, 2],
    [-5, 1],
    [0, 2],
    [4, 0.5],
    [0, 0.5],
    [4, 2],
    [2, 1],
    [7, 3],
  ],
  Greensleeves: [
    [0, 1],
    [3, 2],
    [5, 1],
    [7, 1.5],
    [8, 0.5],
    [7, 1],
    [5, 2],
    [2, 1],
    [-2, 1.5],
    [0, 0.5],
    [2, 1],
    [3, 2],
    [0, 1],
    [0, 1.5],
    [-1, 0.5],
    [0, 1],
    [2, 2],
  ],
  'Frere Jacques': [
    [0, 1],
    [2, 1],
    [4, 1],
    [0, 1],
    [0, 1],
    [2, 1],
    [4, 1],
    [0, 1],
    [4, 1],
    [5, 1],
    [7, 2],
    [4, 1],
    [5, 1],
    [7, 2],
    [7, 0.5],
    [9, 0.5],
    [7, 0.5],
    [5, 0.5],
    [4, 1],
    [0, 1],
  ],
  'Scarborough Fair': [
    [0, 2],
    [0, 1],
    [7, 2],
    [7, 1],
    [2, 1.5],
    [3, 0.5],
    [2, 1],
    [0, 3],
    [7, 1],
    [10, 1],
    [12, 2],
    [10, 1],
    [7, 1],
    [9, 1],
    [5, 1],
    [7, 3],
  ],
}
export function hum(tune: [number, number][], home: number, bpm: number, v: Voice = {}) {
  const next = random(v.seed ?? 1),
    normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  const beat = 60 / bpm,
    lead = 0.4
  const join = v.join ?? 'da'
  const sung: Sung[] = []
  let at = lead
  for (const [step, beats] of tune) {
    const length = beats * beat
    // People let go a little early, and breathe after long notes.
    const held = beats >= 2 ? length - 0.16 : join === 'da' ? length - 0.035 : length
    const late = at > lead ? 0.012 * normal() : 0
    sung.push({ pitch: home + step, start: at + late, end: at + held })
    at += length
  }
  for (let i = 1; i < sung.length; i++) sung[i - 1].end = Math.min(sung[i - 1].end, sung[i].start)
  const length = Math.ceil((at + 0.4) * rate),
    sound = new Float32Array(length)
  const detune = sung.map(() => (v.offset ?? 0) + (v.loose ?? 0.12) * normal())
  // Mostly low harmonics with two soft resonances, like a voice behind closed lips.
  const shape = (hz: number) =>
    1 / (1 + (hz / 420) ** 2) +
    0.28 * Math.exp(-(((hz - 1050) / 260) ** 2)) +
    0.1 * Math.exp(-(((hz - 2500) / 400) ** 2))
  const slide = v.slide ?? 0.05,
    phase = new Float64Array(24)
  let n = 0,
    flutter = 0,
    shimmer = 0,
    air = 0,
    from = sung[0].pitch - 0.6
  for (let i = 0; i < length; i++) {
    const t = i / rate
    while (n < sung.length - 1 && t >= sung[n + 1].start - slide * 0.35) {
      const gap = sung[n + 1].start - sung[n].end
      from = gap > 0.1 ? sung[n + 1].pitch - 0.8 : sung[n].pitch + detune[n]
      n++
    }
    const note = sung[n],
      since = t - (note.start - slide * 0.35)
    flutter += (normal() * 0.9 - flutter) * 0.0012
    shimmer += (normal() - shimmer) * 0.0015
    const glide = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, since / slide)))
    const settle = Math.min(1, Math.max(0, (since - 0.15) / 0.2))
    const pitch =
      from +
      (note.pitch + detune[n] - from) * glide +
      (v.wobble ?? 0.12) * settle * Math.sin(2 * Math.PI * (v.wobbleRate ?? 5.3) * t) +
      flutter * 1.6 +
      ((v.drift ?? 0) * t) / at
    const hz = 440 * 2 ** ((pitch - 69) / 12)
    const before = n ? sung[n - 1] : undefined
    let level =
      Math.min(1, Math.max(0, (t - note.start + 0.008) / 0.03)) *
      Math.min(1, Math.max(0, (note.end - t) / 0.04))
    if (join === 'hum' && before && note.start - before.end < 0.03)
      // Nothing but a gentle lean on the new note.
      level = Math.max(level, note.pitch === before.pitch && t - note.start < 0.05 ? 0.35 : 0.72)
    if (join === 'hum' && t > note.start && n < sung.length - 1 && sung[n + 1].start - note.end < 0.03)
      level = Math.max(level, sung[n + 1].pitch === note.pitch && note.end - t < 0.03 ? 0.35 : 0.72)
    level *= 1 + shimmer * 2
    let x = 0
    for (let k = 0; k < phase.length; k++) {
      const f = hz * (k + 1)
      if (f > 9000) break
      phase[k] += f / rate
      x += shape(f) * Math.sin(2 * Math.PI * phase[k])
    }
    air += (normal() - air) * 0.35
    sound[i] = 0.16 * level * (x + (v.breath ?? 0.05) * air)
    if (join === 'da' && t > note.start - 0.02 && t < note.start + 0.012) sound[i] += 0.012 * normal()
  }
  if (v.noise) {
    let power = 0
    for (const x of sound) power += x * x
    const bed = new Float32Array(length)
    let a = 0,
      b = 0,
      c = 0
    for (let i = 0; i < length; i++) {
      const w = normal()
      a = 0.995 * a + 0.1 * w
      b = 0.9 * b + 0.3 * w
      c = 0.9995 * c + 0.02 * w
      const t = i / rate
      const mains =
        Math.sin(2 * Math.PI * 60 * t) +
        0.7 * Math.sin(2 * Math.PI * 120 * t) +
        0.3 * Math.sin(2 * Math.PI * 180 * t)
      // A room has rumble, a murmur and taps.
      const tap = Math.exp(-((t * 1.7) % 1) * 130) * w * 2
      bed[i] =
        v.noise === 'hiss'
          ? w
          : v.noise === 'mains'
            ? mains + 0.1 * w
            : v.noise === 'fan'
              ? a + 0.25 * b
              : a + b * (0.5 + 0.5 * Math.sin(5 * t)) + tap
    }
    let other = 0
    for (const x of bed) other += x * x
    const gain = Math.sqrt(power / other) * 10 ** (-(v.above ?? 20) / 20)
    for (let i = 0; i < length; i++) sound[i] += bed[i] * gain
  }
  return { sound, sung, bpm }
}
export const cases: Record<string, Voice> = {
  'Clear "da da da"': {},
  'Clear closed-mouth hum': { join: 'hum' },
  'Wobbly pitch': { wobble: 0.55, loose: 0.2 },
  'Strong wobble, closed mouth': { wobble: 0.7, loose: 0.2, join: 'hum' },
  'Long slides': { slide: 0.16, loose: 0.15 },
  'Long slides, closed mouth': { slide: 0.16, loose: 0.15, join: 'hum' },
  'Out of tune': { loose: 0.3, offset: 0.35 },
  'Sinking a semitone': { drift: -1, loose: 0.15 },
  'Hiss (20 dB)': { noise: 'hiss', above: 20 },
  'Hiss (10 dB)': { noise: 'hiss', above: 10 },
  'Room noise (20 dB)': { noise: 'room', above: 20 },
  'Room noise (10 dB)': { noise: 'room', above: 10 },
  'Fan (10 dB)': { noise: 'fan', above: 10 },
  'Mains hum (15 dB)': { noise: 'mains', above: 15 },
  'Everything at once': {
    wobble: 0.45,
    slide: 0.12,
    loose: 0.22,
    drift: -0.4,
    offset: 0.25,
    join: 'hum',
    noise: 'room',
    above: 18,
  },
}
