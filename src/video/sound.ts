import type { SoundShape } from '../suite/model'

export const soundPresets: Record<string, SoundShape> = {
  'Clean voice': {
    highPass: 85,
    low: -1.5,
    presence: 2.5,
    frequency: 2800,
    air: 1.5,
    expander: -54,
    deEss: 0.36,
    threshold: -20,
    ratio: 3,
    attack: 10,
    release: 160,
    makeup: 3,
  },
  'Warm narration': {
    highPass: 62,
    low: 2.8,
    presence: -1.5,
    frequency: 480,
    air: 1,
    deEss: 0.32,
    threshold: -18,
    ratio: 3.4,
    attack: 13,
    release: 240,
    makeup: 3,
  },
  'Bright dialogue': {
    highPass: 105,
    low: -3,
    presence: 3,
    frequency: 3400,
    air: 2,
    deEss: 0.56,
    expander: -48,
    threshold: -23,
    ratio: 4,
    attack: 9,
    release: 170,
    makeup: 4,
  },
  'Phone call': {
    highPass: 380,
    low: -12,
    presence: 5,
    frequency: 1800,
    air: -17,
    width: 0,
    threshold: -16,
    ratio: 5,
    attack: 3,
    release: 80,
  },
  'Music bed': {
    highPass: 35,
    presence: -2.5,
    frequency: 2400,
    width: 1.1,
    threshold: -9,
    ratio: 1.7,
    attack: 30,
    release: 240,
    makeup: -3,
  },
  'Open space': { highPass: 90, low: -2, air: 2.5, width: 1.45, makeup: -2 },
}

export type ProcessorConfig = { sound?: SoundShape; ceiling?: number; meter?: boolean }
export const gain = (db: number) => 10 ** (db / 20)
export const inDb = (n: number) => 20 * Math.log10(Math.max(n, 1e-7))
const smoothing = (ms: number, hz: number) => 1 - Math.exp(-3 / (ms * 0.001 * hz))

// Transposed direct form II biquad. The two channels share coefficients only.
class Band {
  private a1 = 0
  private a2 = 0
  private b0 = 1
  private b1 = 0
  private b2 = 0
  private d1 = 0
  private d2 = 0
  constructor(type: 'peak' | 'low' | 'high' | 'cut', hz: number, center: number, db = 0) {
    const w = (2 * Math.PI * Math.min(center, hz * 0.45)) / hz
    const c = Math.cos(w),
      s = Math.sin(w)
    const amp = gain(db / 2)
    let den: number
    if (type === 'cut') {
      const alpha = s / Math.SQRT2
      den = 1 + alpha
      this.a1 = -2 * c
      this.a2 = 1 - alpha
      this.b0 = this.b2 = (1 + c) / 2
      this.b1 = -(1 + c)
    } else if (type === 'peak') {
      const alpha = s / (2 * 0.82)
      den = 1 + alpha / amp
      this.a1 = this.b1 = -2 * c
      this.a2 = 1 - alpha / amp
      this.b0 = 1 + alpha * amp
      this.b2 = 1 - alpha * amp
    } else {
      const sign = type === 'low' ? 1 : -1,
        p = amp + 1,
        n = amp - 1,
        b = Math.sqrt(amp * 2) * s
      den = p + sign * n * c + b
      this.b0 = amp * (p - sign * n * c + b)
      this.b1 = 2 * amp * (sign * n - p * c)
      this.b2 = amp * (p - sign * n * c - b)
      this.a1 = -2 * (sign * n + p * c)
      this.a2 = p + sign * n * c - b
    }
    this.b0 /= den
    this.b1 /= den
    this.b2 /= den
    this.a1 /= den
    this.a2 /= den
  }
  filter(x: number) {
    const out = this.b0 * x + this.d1
    this.d1 = this.b1 * x - this.a1 * out + this.d2
    this.d2 = this.b2 * x - this.a2 * out
    return out
  }
}

// This kernel runs on the audio thread during both playback and export. It
// accepts a separate pre-fader key so no clip analysis or guesswork is needed.
export class SoundKernel {
  private left: Band[] = []
  private right: Band[] = []
  private sideL = 0
  private sideR = 0
  private env = 0
  private speech = 0
  private sibilance = 0
  private compress = 1
  private hush = 1
  private dim = 1
  private limit = 1
  private eq = ''
  private conf: ProcessorConfig = {}
  reduction = 0
  ducking = 0
  constructor(
    readonly hz: number,
    config: ProcessorConfig = {},
  ) {
    this.configure(config)
  }
  configure(config: ProcessorConfig) {
    const s = config.sound || {}
    this.conf = config
    const eq = JSON.stringify([s.highPass, s.low, s.presence, s.frequency, s.air])
    if (eq === this.eq) return
    this.eq = eq
    const build = () => {
      const filters: Band[] = []
      if (s.highPass) filters.push(new Band('cut', this.hz, Math.max(10, s.highPass)))
      if (s.low) filters.push(new Band('low', this.hz, 180, s.low))
      if (s.presence) filters.push(new Band('peak', this.hz, s.frequency || 2600, s.presence))
      if (s.air) filters.push(new Band('high', this.hz, 6900, s.air))
      return filters
    }
    this.left = build()
    this.right = build()
  }
  run(input: Float32Array[], key: Float32Array[], out: Float32Array[]) {
    if (!out.length) return
    const l = input[0],
      r = input[1] || l,
      a = key[0],
      b = key[1] || a
    const [ol, or] = out
    const s = this.conf.sound || {},
      hz = this.hz
    const {
      ratio = 1,
      threshold = -18,
      attack = 12,
      release = 180,
      expander = -78,
      deEss = 0,
      duck = 12,
      trigger = -35,
      recovery = 400,
      onset = 25,
      width = 1,
    } = s
    const ceiling = this.conf.ceiling == null ? 0 : gain(this.conf.ceiling)
    if (!ceiling && (s.bypass || !this.conf.sound)) {
      if (l) {
        ol.set(l)
        or?.set(r)
      } else {
        ol.fill(0)
        or?.fill(0)
      }
      this.reduction = this.ducking = 0
      return
    }
    const up = smoothing(attack, hz),
      down = smoothing(release, hz),
      rise = smoothing(1, hz),
      fall = smoothing(38, hz)
    const releaseLimit = smoothing(90, hz)
    const cut = 1 - Math.exp((-2 * Math.PI * 4900) / hz)
    const before = smoothing(onset, hz),
      after = smoothing(recovery, hz),
      floor = gain(trigger),
      lowest = gain(-duck)
    const level = gain(s.makeup || 0),
      slope = 1 - 1 / ratio,
      knee = 4,
      gate = gain(expander)
    const keyed = !!s.duckBy && duck > 0
    let peakReduction = 0,
      peakDuck = 0
    for (let j = 0; j < ol.length; j++) {
      let x = l ? l[j] : 0,
        y = r ? r[j] : 0
      for (let n = 0; n < this.left.length; n++) {
        x = this.left[n].filter(x)
        y = this.right[n].filter(y)
      }
      if (width !== 1) {
        const mid = (x + y) * 0.5,
          side = (x - y) * width * 0.5
        x = mid + side
        y = mid - side
      }
      if (deEss) {
        this.sideL += (x - this.sideL) * cut
        this.sideR += (y - this.sideR) * cut
        const highL = x - this.sideL,
          highR = y - this.sideR
        const high = Math.max(Math.abs(highL), Math.abs(highR))
        this.sibilance += (high - this.sibilance) * (high > this.sibilance ? rise : fall)
        const amount = deEss * Math.min(0.94, Math.max(0, (this.sibilance - 0.025) / 0.14))
        x -= highL * amount
        y -= highR * amount
      }
      if (ratio > 1 || expander > -78) {
        const peak = Math.max(Math.abs(x), Math.abs(y))
        this.env += (peak - this.env) * (peak > this.env ? rise : fall)
        if (ratio > 1) {
          const above = inDb(this.env) - threshold
          const over = above < -knee / 2 ? 0 : above > knee / 2 ? above : (above + knee / 2) ** 2 / (2 * knee)
          const next = gain(-over * slope)
          this.compress += (next - this.compress) * (next < this.compress ? up : down)
        } else this.compress = 1
        if (expander > -78) {
          const next = Math.max(0.064, Math.min(1, this.env / gate))
          this.hush += (next - this.hush) * (next > this.hush ? rise : down)
        } else this.hush = 1
      } else this.compress = this.hush = 1
      if (keyed) {
        const peak = a ? Math.max(Math.abs(a[j]), Math.abs(b[j])) : 0
        this.speech += (peak - this.speech) * (peak > this.speech ? rise : fall)
        const strength = Math.min(1, Math.max(0, this.speech / floor - 0.5))
        const next = 1 - strength * (1 - lowest)
        this.dim += (next - this.dim) * (next < this.dim ? before : after)
      } else this.dim = 1
      const g = level * this.compress * this.hush * this.dim
      x *= g
      y *= g
      if (ceiling) {
        const peak = Math.max(Math.abs(x), Math.abs(y))
        const next = peak > ceiling ? ceiling / peak : 1
        this.limit = next < this.limit ? next : this.limit + (next - this.limit) * releaseLimit
        x *= this.limit
        y *= this.limit
      } else this.limit = 1
      peakReduction = Math.max(peakReduction, 1 - this.compress * this.hush * this.limit)
      peakDuck = Math.max(peakDuck, 1 - this.dim)
      ol[j] = x
      if (or) or[j] = y
    }
    this.reduction = -inDb(1 - peakReduction)
    this.ducking = -inDb(1 - peakDuck)
  }
}
