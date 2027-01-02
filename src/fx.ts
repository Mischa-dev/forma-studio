// Keep this catalog independent of DOM APIs. Project files, the assistant,
// MCP tools and the audio graph all use the same parameter definitions.
import { clamp, uid } from './model'
export interface FxParam {
  name: string
  min: number
  max: number
  initial: number
  unit: string
  log?: boolean
  integer?: boolean
  labels?: string[]
}
const knob = (
  name: string,
  min: number,
  max: number,
  initial: number,
  unit = '',
  log = false,
  integer = false,
): FxParam => ({ name, min, max, initial, unit, log, integer })
const hz = (name: string, min: number, max: number, value: number) => knob(name, min, max, value, 'Hz', true)
const ms = (name: string, min: number, max: number, value: number) =>
  knob(name, min, max, value, 'ms', min > 0)
const pct = (name: string, value: number, max = 100) => knob(name, 0, max, value, '%')
const db = (name: string, value: number, min = -18, max = 18) => knob(name, min, max, value, 'dB')
const select = (name: string, labels: string[], value: number): FxParam => ({
  ...knob(name, 0, labels.length - 1, value, '', false, true),
  labels,
})
export const fxCategories = ['Tone', 'Dynamics', 'Drive', 'Motion', 'Space', 'Creative'] as const
export type FxCategory = (typeof fxCategories)[number]
export const fxColors: Record<FxCategory, string> = {
  Tone: '#89d4f9',
  Dynamics: '#bddf72',
  Drive: '#ffa37d',
  Motion: '#b6a1ff',
  Space: '#77dfbc',
  Creative: '#ff92c6',
}
export interface FxSpec {
  name: string
  category: FxCategory
  description: string
  mix: number
  params: Record<string, FxParam>
}
const unit = (
  name: string,
  category: FxCategory,
  description: string,
  mix: number,
  params: FxSpec['params'],
): FxSpec => ({ name, category, description, mix, params })
const freq = hz('Frequency', 35, 16000, 1300)
const q = knob('Q', 0.2, 16, 1, '', true)
const rate = hz('Rate', 0.05, 12, 0.6)
const depth = pct('Depth', 65)
const feedback = pct('Feedback', 34, 76)
const tone = hz('Tone', 480, 19000, 6200)
const drive = db('Drive', 12, 0, 36)
const level = db('Output', 0, -24, 12)
const threshold = db('Threshold', -18, -60, 0)
const attack = ms('Attack', 0.1, 150, 12)
const release = ms('Release', 8, 1500, 170)
const predelay = ms('Pre-delay', 0, 200, 18)
const divisions = select(
  'Division',
  ['1/32', '1/16 T', '1/16', '1/8 T', '1/8', '1/8 D', '1/4', '1/4 D', '1/2'],
  5,
)
export const beatLengths = [0.125, 1 / 6, 0.25, 1 / 3, 0.5, 0.75, 1, 1.5, 2]
const tail = knob('Decay', 0.15, 5, 2.1, 's', true)
const spread = pct('Width', 100, 180)
const resonance = knob('Resonance', -3, 16, 4, 'dB')
export const fxCatalog = {
  eq: unit('Parametric EQ', 'Tone', 'Boost a sweet spot or cut a ringing frequency.', 1, {
    freq,
    gain: db('Gain', 3),
    q,
  }),
  filter: unit('Dual filter', 'Tone', 'Carve out the lows and highs with two resonant filters.', 1, {
    low: hz('Low cut', 20, 3000, 110),
    high: hz('High cut', 300, 20000, 7200),
    resonance,
  }),
  tilt: unit('Tilt EQ', 'Tone', 'Pivot the balance between bass and treble.', 1, {
    tilt: db('Tilt', 3, -12, 12),
    pivot: hz('Pivot', 200, 5000, 850),
    level,
  }),
  presence: unit('Exciter', 'Tone', 'Blend saturated upper harmonics into vocals or a dull mix.', 0.6, {
    freq: hz('Crossover', 1000, 12000, 3900),
    drive,
    air: pct('Air', 40),
  }),
  bass: unit('Bass enhancer', 'Tone', 'Give low notes a stronger fundamental and audible harmonics.', 0.7, {
    freq: hz('Body', 45, 240, 95),
    gain: db('Boost', 4, 0, 10),
    harmonics: pct('Harmonics', 35),
  }),
  notch: unit('Notch', 'Tone', 'Reject narrow hum, whistles or harsh resonances.', 1, {
    freq: hz('Frequency', 30, 15000, 3200),
    q: { ...q, initial: 4, max: 28 },
  }),
  compressor: unit('Compressor', 'Dynamics', 'Control peaks with adjustable attack and recovery.', 1, {
    threshold,
    ratio: knob('Ratio', 1, 20, 4, ':1', true),
    attack,
    release,
    makeup: db('Makeup', 2, 0, 18),
  }),
  limiter: unit('Limiter', 'Dynamics', 'Smooth peaks with lookahead and a final output ceiling.', 1, {
    input: db('Input', 3, 0, 20),
    ceiling: db('Ceiling', -1, -15, 0),
    release,
  }),
  gate: unit('Noise gate', 'Dynamics', 'Close the channel when the signal falls below threshold.', 1, {
    threshold: db('Threshold', -36, -64, -6),
    release: ms('Response', 2, 140, 18),
    floor: db('Floor', -54, -72, 0),
  }),
  deesser: unit('De-esser', 'Dynamics', 'Reduce only the bright band when an S or T gets loud.', 1, {
    freq: hz('Crossover', 2500, 11000, 5600),
    threshold: db('Threshold', -36, -64, -4),
    amount: pct('Reduction', 72),
  }),
  parallel: unit(
    'Parallel crush',
    'Dynamics',
    'Layer a hard-compressed track with its uncompressed signal.',
    0.38,
    {
      threshold: db('Threshold', -28, -56, -5),
      attack: ms('Attack', 0.1, 60, 2),
      release,
      makeup: db('Makeup', 8, 0, 18),
    },
  ),
  transient: unit('Transient shaper', 'Dynamics', 'Emphasize the attack or soften sharp hits.', 1, {
    punch: db('Punch', 6, -12, 12),
    length: ms('Length', 8, 180, 55),
    sustain: db('Body', 0, -12, 8),
  }),
  clipper: unit('Hard clip', 'Drive', 'Square off peaks with a sharp clipping knee.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  diode: unit('Diode drive', 'Drive', 'Asymmetric silicon clipping with even harmonics.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  valve: unit('Valve preamp', 'Drive', 'Low-gain asymmetric soft saturation.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  rectify: unit('Full rectifier', 'Drive', 'Double the fundamental with full-wave rectification.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  sineDrive: unit('Sine warp', 'Drive', 'Wrap peaks into a hollow digital snarl.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  crossover: unit(
    'Crossover grit',
    'Drive',
    'Carve a dead zone around zero for broken-speaker breakup.',
    0.52,
    { drive, tone, level: db('Output', -6, -30, 6) },
  ),
  scream: unit('Mid boost pedal', 'Drive', 'Tighten lows and focus lead lines before clipping.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  cabinet: unit('Open back amp', 'Drive', 'Push a resonant speaker with gentle cone breakup.', 0.52, {
    drive,
    tone,
    level: db('Output', -6, -30, 6),
  }),
  autoWah: unit('Envelope wah', 'Motion', 'Sweep a resonant band with the attack of each note.', 0.67, {
    freq: hz('Base', 90, 2000, 330),
    depth,
    resonance,
  }),
  rotary: unit('Rotary horn', 'Motion', 'Orbit a moving horn above a fixed bass rotor.', 0.73, {
    rate: hz('Speed', 0.3, 9, 4.7),
    depth,
    freq: hz('Crossover', 250, 2200, 770),
  }),
  chopper: unit('Square chop', 'Motion', 'Slice sustained notes into pulses without changing pitch.', 0.8, {
    rate: hz('Rate', 0.25, 30, 6),
    depth,
  }),
  formant: unit(
    'Vowel resonator',
    'Creative',
    'Shift two vocal resonances together for talking keys.',
    0.61,
    { freq: hz('Mouth', 180, 950, 580), second: hz('Throat', 900, 3500, 1550), q },
  ),
  pump: unit('Beat pump', 'Dynamics', 'Dip and recover on each synced division.', 1, {
    division: divisions,
    depth,
  }),
  duckEcho: unit('Ducking echo', 'Space', 'Pull echoes down under the dry performance.', 0.37, {
    division: divisions,
    depth,
    feedback,
    tone,
  }),
  multiTap: unit('Stereo taps', 'Space', 'Fan out three syncopated taps across the stereo field.', 0.34, {
    division: divisions,
    depth,
    tone,
  }),
  double: unit('Micro double', 'Space', 'Separate a short copy from the center with a moving delay.', 0.45, {
    time: ms('Delay', 9, 52, 21),
    rate,
    depth,
  }),
  lofiBox: unit('Pocket radio', 'Creative', 'Compress a narrow mid band into a small speaker.', 0.84, {
    freq: hz('Center', 350, 4000, 1350),
    q,
    drive,
  }),
  subCut: unit('Rumble filter', 'Tone', 'Two high-pass stages remove deep rumble at 24 dB per octave.', 1, {
    freq: hz('Cutoff', 20, 450, 72),
  }),
  airBand: unit('Air shelf', 'Tone', 'Lift high detail above a selectable corner.', 1, {
    freq: hz('Air', 3500, 16000, 8100),
    gain: db('Lift', 5, -12, 15),
  }),
  contour: unit('Loudness contour', 'Tone', 'Shape bass and treble independently around the mids.', 1, {
    low: db('Body', 3),
    high: db('Brilliance', 3),
    level,
  }),
  overdrive: unit('Overdrive', 'Drive', 'Add rounded tube-like compression and warmth.', 0.65, {
    drive,
    tone,
    level: db('Output', -4, -24, 6),
  }),
  fuzz: unit('Octave fuzz', 'Drive', 'Blend rectified octave-up grit into hard clipping.', 0.46, {
    drive,
    octave: pct('Octave', 38),
    tone: hz('Tone', 300, 15000, 3100),
  }),
  bitcrusher: unit('Bitcrusher', 'Drive', 'Reduce sample precision for digital grit.', 0.74, {
    bits: knob('Bit depth', 2, 14, 5, 'bit', false, true),
    input: db('Input', 4, 0, 18),
    tone,
  }),
  wavefold: unit('Wavefolder', 'Drive', 'Fold peaks back on themselves for metallic harmonics.', 0.45, {
    drive: db('Fold', 10, 0, 24),
    bias: knob('Bias', -0.6, 0.6, 0.08),
    tone,
  }),
  tape: unit('Tape', 'Drive', 'Roll off treble and soften peaks with wow and flutter.', 0.86, {
    drive: db('Drive', 5, 0, 20),
    wow: pct('Wow', 18),
    flutter: pct('Flutter', 10),
    tone: hz('Tone', 1800, 19000, 10000),
  }),
  chorus: unit('Stereo chorus', 'Motion', 'Drift a pair of voices apart for wider chords.', 0.42, {
    rate,
    depth,
    delay: ms('Delay', 8, 35, 18),
    spread,
  }),
  flanger: unit('Flanger', 'Motion', 'Sweep a short feedback delay through the signal.', 0.46, {
    rate: { ...rate, initial: 0.22 },
    depth,
    feedback: pct('Feedback', 51, 78),
  }),
  phaser: unit('Phaser', 'Motion', 'Move four all-pass stages across the spectrum.', 0.5, {
    rate: { ...rate, initial: 0.31 },
    depth,
    freq: hz('Center', 180, 2600, 690),
  }),
  tremolo: unit('Tremolo', 'Motion', 'Pulse the volume from a gentle swell to a sharp chop.', 1, {
    rate: hz('Rate', 0.1, 18, 4.5),
    depth,
    shape: pct('Square', 20),
  }),
  vibrato: unit('Vibrato', 'Motion', 'Let pitch drift above and below each note.', 1, {
    rate: hz('Rate', 0.2, 12, 5),
    depth: knob('Depth', 1, 70, 18, 'ct'),
    fade: pct('Stereo', 25),
  }),
  autopan: unit('Auto pan', 'Motion', 'Sweep the signal between the two speakers.', 1, {
    rate,
    depth: pct('Width', 82),
    shape: pct('Square', 0),
  }),
  stereo: unit('Stereo width', 'Motion', 'Control the mid and side signals or add a short Haas delay.', 1, {
    width: spread,
    haas: ms('Right lag', 0, 28, 7),
    balance: knob('Balance', -100, 100, 0, '%'),
  }),
  delay: unit(
    'Tempo delay',
    'Space',
    'Echo the beat with filtered repeats. D means dotted, T means triplet.',
    0.32,
    { division: divisions, feedback, tone },
  ),
  pingpong: unit('Ping pong', 'Space', 'Bounce filtered repeats between left and right.', 0.34, {
    division: { ...divisions, initial: 4 },
    feedback: pct('Feedback', 45, 76),
    tone,
  }),
  slapback: unit('Slapback', 'Space', 'Thicken a voice with two close, offset reflections.', 0.29, {
    time: ms('Time', 35, 220, 92),
    offset: ms('Offset', 0, 38, 16),
    tone,
  }),
  reverb: unit('Hall reverb', 'Space', 'Place the signal inside a spacious diffuse hall.', 0.26, {
    decay: tail,
    predelay,
    tone,
  }),
  plate: unit('Plate reverb', 'Space', 'Bright and dense with a quick reflective onset.', 0.27, {
    decay: { ...tail, initial: 1.4 },
    predelay: { ...predelay, initial: 7 },
    tone: hz('Tone', 1200, 19000, 10500),
  }),
  reverse: unit('Reverse reverb', 'Space', 'A rising reflection swells behind each hit.', 0.32, {
    time: ms('Pre-delay', 0, 420, 35),
    tone,
    level,
  }),
  shimmer: unit('Shimmer', 'Space', 'Feed octave-up harmonics into a long diffuse reverb.', 0.26, {
    decay: { ...tail, initial: 3.2 },
    predelay,
    tone,
  }),
  ringmod: unit('Ring mod', 'Creative', 'Multiply the input by a carrier to add metallic sidebands.', 0.56, {
    freq: hz('Carrier', 8, 4200, 81),
    shape: pct('Square', 22),
    tone,
  }),
  pitch: unit(
    'Pitch shifter',
    'Creative',
    'Shift a voice live or blend it with the original for harmony.',
    0.45,
    {
      pitch: knob('Pitch', -12, 12, 7, 'st', false, true),
      fine: knob('Fine', -100, 100, 0, 'ct'),
      tone: hz('Tone', 1000, 19000, 13200),
    },
  ),
  comb: unit('Resonator', 'Creative', 'Ring a tuned feedback loop from percussion or noise.', 0.46, {
    freq: hz('Tune', 35, 280, 110),
    feedback: pct('Feedback', 82, 96),
    tone,
  }),
  telephone: unit('Telephone', 'Creative', 'Isolate the midrange and add a small-speaker edge.', 0.92, {
    freq: hz('Center', 600, 2700, 1330),
    width: pct('Bandwidth', 55),
    drive,
  }),
  robot: unit('Robot', 'Creative', 'Turn vowels into a buzzy carrier with envelope tracking.', 0.49, {
    freq: hz('Pitch', 45, 330, 112),
    formant: hz('Formant', 300, 3700, 1140),
    resonance,
  }),
  wobble: unit('Wobble', 'Creative', 'Sync a resonant low-pass sweep to the song tempo.', 1, {
    division: { ...divisions, initial: 6 },
    freq: hz('Center', 100, 3800, 850),
    depth,
    resonance,
  }),
  stutter: unit(
    'Beat repeat',
    'Creative',
    'Resample the first slice of each group and repeat it four times.',
    0.86,
    {
      division: { ...divisions, initial: 2, max: 6, labels: divisions.labels!.slice(0, 7) },
      decay: pct('Fade', 22),
      tone,
    },
  ),
} satisfies Record<string, FxSpec>
export type FxType = keyof typeof fxCatalog
export const fxTypes = Object.keys(fxCatalog) as FxType[]
export interface Fx {
  id: string
  type: FxType
  mix: number
  bypass: boolean
  params: Record<string, number>
  /**
   * A compressor or limiter that does what its settings say. Ones without this
   * were made before January 2027 and keep the sound they were mixed with.
   */
  exact?: true
}
const exactTypes: FxType[] = ['compressor', 'limiter', 'parallel']
/** Whether an effect has an earlier sound that older songs keep. */
export const hasExact = (type: FxType) => exactTypes.includes(type)
export function makeFx(type: FxType, params: Record<string, number> = {}, mix?: number): Fx {
  const spec = fxCatalog[type]
  const values: Record<string, number> = {}
  for (const [key, def] of Object.entries(spec.params)) {
    const n = clamp(Number.isFinite(params[key]) ? params[key] : def.initial, def.min, def.max)
    values[key] = def.integer ? Math.round(n) : n
  }
  return {
    id: uid(),
    type,
    bypass: false,
    mix: clamp(mix !== undefined && Number.isFinite(mix) ? mix : spec.mix, 0, 1),
    params: values,
    ...(hasExact(type) ? { exact: true as const } : {}),
  }
}
/** An effect with new settings. An older compressor or limiter keeps its older sound. */
export function adjustFx(fx: Fx, params: Record<string, number> = {}, mix = fx.mix): Fx {
  const { exact: _, ...made } = makeFx(fx.type, { ...fx.params, ...params }, mix)
  return { ...made, id: fx.id, bypass: fx.bypass, ...(fx.exact ? { exact: true } : {}) }
}

type Patch = [FxType, Record<string, number>?, number?]
const preset = (id: string, name: string, description: string, ...chain: Patch[]) => ({
  id,
  name,
  description,
  chain,
})
export const fxPresets = [
  preset(
    'hyperpop',
    'Hyperpop lead',
    'Crushed edges and pitched stereo repeats',
    ['wavefold', { drive: 7 }, 0.23],
    ['bitcrusher', { bits: 6 }, 0.42],
    ['pitch', { pitch: 12 }, 0.21],
    ['pingpong', { division: 2 }, 0.2],
  ),
  preset(
    'glass',
    'Glass keys',
    'Bright, wide keys floating in an octave cloud',
    ['presence'],
    ['chorus', { rate: 0.32 }, 0.35],
    ['shimmer', {}, 0.28],
  ),
  preset(
    'vocal',
    'Vocal polish',
    'Control sibilance, add clarity and a short plate',
    ['deesser'],
    ['compressor', { threshold: -20, ratio: 3 }],
    ['presence', {}, 0.35],
    ['plate', {}, 0.16],
  ),
  preset(
    'chip',
    'Pixel voice',
    'A high harmony with crunchy digital edges',
    ['pitch', { pitch: 5 }, 0.64],
    ['bitcrusher', { bits: 5 }],
    ['slapback'],
  ),
  preset(
    'acoustic',
    'Acoustic room',
    'Cut rumble and soften uneven picking',
    ['filter', { low: 76, high: 17000, resonance: -3 }],
    ['compressor', { ratio: 2.3, threshold: -22 }],
    ['reverb', { decay: 0.88 }, 0.17],
  ),
  preset(
    'tape',
    'Cassette',
    'Soft tape wobble and narrow stereo',
    ['tape', { tone: 5700, wow: 37, flutter: 24 }],
    ['stereo', { width: 50, haas: 0 }],
  ),
  preset(
    'drums',
    'Drum punch',
    'Emphasize hits and blend parallel compression',
    ['transient', { punch: 5 }],
    ['parallel'],
    ['overdrive', { drive: 6 }, 0.16],
  ),
  preset(
    'bass',
    '808 weight',
    'Bring out sub bass on small speakers',
    ['bass'],
    ['overdrive', { drive: 8 }, 0.2],
    ['limiter', { input: 1, ceiling: -2 }],
  ),
  preset(
    'glitch',
    'Glitch loop',
    'Rhythmic cuts, resonant metallic trails',
    ['stutter'],
    ['comb', { freq: 164.8 }, 0.28],
    ['delay', { division: 3 }, 0.18],
  ),
  preset(
    'ambient',
    'Infinite bloom',
    'Swelling harmonies and a distant echo',
    ['reverse'],
    ['shimmer', { decay: 4.4 }, 0.32],
    ['delay', { division: 7 }, 0.18],
  ),
  preset(
    'guitar',
    'Indie guitar',
    'A gentle push and shimmering doubles',
    ['overdrive', { drive: 7 }, 0.28],
    ['chorus', { rate: 0.75 }, 0.24],
    ['slapback', {}, 0.12],
  ),
  preset(
    'mix',
    'Mix glue',
    'Gentle compression and a safety ceiling',
    ['compressor', { threshold: -14, ratio: 1.8, attack: 30, makeup: 1 }],
    ['limiter', { input: 0 }],
  ),
]
export function makeFxPreset(id: string): Fx[] {
  const patch = fxPresets.find((p) => p.id === id)
  if (!patch) throw new Error('Unknown effect preset')
  return patch.chain.map(([type, params, mix]) => makeFx(type, params, mix))
}

/** Samples an oversampled wave shaper holds its sound back by. */
const oversampled = 128
/** Whole samples one effect's own processing puts its sound behind, apart from delay it makes on purpose. */
export function insertDelay({ type, exact }: Pick<Fx, 'type' | 'exact'>, rate: number) {
  switch (type) {
    case 'compressor':
    case 'parallel':
      // On a plain HTTP page the browser's compressor stands in for it, and is late.
      if (exact && globalThis.isSecureContext !== false) return 0
    // falls through: the browser's compressor looks this far ahead, and so does the limiter.
    case 'limiter':
      return Math.floor(rate * 0.006)
    case 'clipper':
    case 'diode':
    case 'valve':
    case 'rectify':
    case 'sineDrive':
    case 'crossover':
    case 'scream':
    case 'cabinet':
    case 'lofiBox':
    case 'overdrive':
    case 'fuzz':
    case 'wavefold':
    case 'telephone':
      return oversampled
    case 'tape':
      return Math.round(rate * 0.008) + oversampled
    // Two read heads sweep a 72 ms window. This is its middle.
    case 'pitch':
      return Math.round(rate * 0.038)
    default:
      return 0
  }
}
/** Whole samples a rack puts its sound behind. */
export function fxLatency(fx: Fx[] = [], rate: number) {
  let total = 0
  for (const unit of fx) {
    const { type, bypass, mix } = unit
    if (bypass || !mix) continue
    // Blended vibrato is a chorus, with its dry sound on time. On its own, all of it is late.
    if (type === 'vibrato' && mix === 1) total += Math.round(rate * 0.036)
    else total += insertDelay(unit, rate)
  }
  return total
}

export function fxTail(fx: Fx[] = [], bpm = 120) {
  let tail = 0
  for (const { type, bypass, mix, params: p } of fx) {
    if (bypass || !mix) continue
    switch (type) {
      case 'multiTap':
        tail += (3 * beatLengths[p.division] * 60) / bpm
        break
      case 'duckEcho':
      case 'delay':
      case 'pingpong': {
        const repeats = p.feedback ? Math.max(1, Math.ceil(Math.log(0.002) / Math.log(p.feedback / 100))) : 1
        tail += Math.min(12, ((beatLengths[p.division] * 60) / bpm) * repeats)
        break
      }
      case 'reverb':
      case 'plate':
      case 'shimmer':
        tail += p.decay + p.predelay / 1000 + 0.17
        break
      case 'reverse':
        tail += 1.2 + p.time / 1000
        break
      case 'slapback':
        tail += (p.time + p.offset) / 1000
        break
      case 'double':
      case 'rotary':
      case 'pitch':
      case 'chorus':
      case 'flanger':
      case 'vibrato':
      case 'tape':
      case 'stereo':
        tail += 0.09
        break
      case 'comb':
        tail += Math.min(6, Math.ceil(Math.log(0.002) / Math.log(p.feedback / 100)) / p.freq)
        break
      case 'stutter':
        tail += (3 * beatLengths[p.division] * 60) / bpm
        break
      default:
        tail += 0.015
    }
  }
  return Math.min(18, tail)
}
