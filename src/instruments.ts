import { linkBend } from './bend'
import { sounding } from './activity'
import { biquad, Recorder, voicesFor, type Ramp } from './engine/output'
import { firstStudio, studioPatches } from './studioPatches'
import { clamp, type Instrument, type Project, type Track } from './model'

// GM programs are zero-based in the MIDI stream. Keep the table in bank order
// so imported MIDI, the browser and the Node assistant agree on every patch.
const families: [string, Instrument, string[]][] = [
  [
    'Piano',
    'piano',
    [
      'Acoustic Grand Piano',
      'Bright Piano',
      'Electric Grand Piano',
      'Honky-Tonk Piano',
      'Electric Piano 1',
      'Electric Piano 2',
      'Harpsichord',
      'Clavinet',
    ],
  ],
  [
    'Mallets',
    'pluck',
    [
      'Celesta',
      'Glockenspiel',
      'Music Box',
      'Vibraphone',
      'Marimba',
      'Xylophone',
      'Tubular Bells',
      'Dulcimer',
    ],
  ],
  [
    'Organ',
    'piano',
    [
      'Drawbar Organ',
      'Percussive Organ',
      'Rock Organ',
      'Church Organ',
      'Reed Organ',
      'Accordion',
      'Harmonica',
      'Bandoneon',
    ],
  ],
  [
    'Guitar',
    'guitar',
    [
      'Nylon String Guitar',
      'Steel String Guitar',
      'Jazz Guitar',
      'Clean Electric Guitar',
      'Muted Electric Guitar',
      'Overdrive Guitar',
      'Distortion Guitar',
      'Guitar Harmonics',
    ],
  ],
  [
    'Bass',
    'bass',
    [
      'Acoustic Bass',
      'Fingered Bass',
      'Picked Bass',
      'Fretless Bass',
      'Slap Bass 1',
      'Slap Bass 2',
      'Synth Bass 1',
      'Synth Bass 2',
    ],
  ],
  [
    'Strings',
    'lead',
    [
      'Violin',
      'Viola',
      'Cello',
      'Contrabass',
      'Tremolo Strings',
      'Pizzicato Strings',
      'Orchestral Harp',
      'Timpani',
    ],
  ],
  [
    'Ensemble',
    'pad',
    [
      'String Ensemble 1',
      'String Ensemble 2',
      'Synth Strings 1',
      'Synth Strings 2',
      'Choir Aahs',
      'Voice Oohs',
      'Synth Voice',
      'Orchestra Hit',
    ],
  ],
  [
    'Brass',
    'lead',
    [
      'Trumpet',
      'Trombone',
      'Tuba',
      'Muted Trumpet',
      'French Horn',
      'Brass Section',
      'Synth Brass 1',
      'Synth Brass 2',
    ],
  ],
  [
    'Reeds',
    'lead',
    ['Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet'],
  ],
  [
    'Flutes',
    'lead',
    ['Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina'],
  ],
  [
    'Synth Lead',
    'lead',
    [
      'Square Lead',
      'Saw Lead',
      'Calliope Lead',
      'Chiff Lead',
      'Charang Lead',
      'Voice Lead',
      'Fifths Lead',
      'Bass & Lead',
    ],
  ],
  [
    'Synth Pad',
    'pad',
    [
      'New Age Pad',
      'Warm Pad',
      'Polysynth Pad',
      'Choir Pad',
      'Bowed Pad',
      'Metallic Pad',
      'Halo Pad',
      'Sweep Pad',
    ],
  ],
  [
    'Synth FX',
    'pad',
    ['Rain', 'Soundtrack', 'Crystal', 'Atmosphere', 'Brightness', 'Goblins', 'Echoes', 'Sci-Fi'],
  ],
  ['World', 'pluck', ['Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai']],
  [
    'Percussion',
    'pluck',
    [
      'Tinkle Bell',
      'Agogô',
      'Steel Drums',
      'Woodblock',
      'Taiko Drum',
      'Melodic Tom',
      'Synth Drum',
      'Reverse Cymbal',
    ],
  ],
  [
    'Sound FX',
    'lead',
    [
      'Guitar Fret Noise',
      'Breath Noise',
      'Seashore',
      'Bird Tweet',
      'Telephone Ring',
      'Helicopter',
      'Applause',
      'Gunshot',
    ],
  ],
]

type Patch = { program: number; name: string; family: string; instrument: Instrument }
const overrides: Partial<Record<number, Instrument>> = {
  22: 'lead',
  44: 'pad',
  45: 'pluck',
  46: 'pluck',
  47: 'pluck',
  55: 'lead',
  109: 'lead',
  110: 'lead',
  111: 'lead',
}

export const catalog: Patch[] = [
  ...families.flatMap(([family, role, names], group) =>
    names.map((name, i) => {
      const program = group * 8 + i
      return { program, name, family, instrument: overrides[program] ?? role }
    }),
  ),
  ...studioPatches.map(({ name, family, instrument }, i) => ({
    program: firstStudio + i,
    name,
    family,
    instrument,
  })),
]

// Each MP3 is a sequence of isolated tones with silent guards. Offsets are
// in decoded frames, so holds and seeks can never run into the next tone.
type Zone = [root: number, velocity: number, start: number, length: number, loop: number, decay: number]
type Index = { length: number; zones: Zone[] }
type Sound = {
  buffer: AudioBuffer
  zones: Zone[]
  padding: number
  rate: number
  studio: boolean
}
// The General MIDI bank and the Studio Instruments each have a table and a rate.
const banks = [
  { table: 'zones.json', rate: 32000, first: 0 },
  { table: 'studio.json', rate: 44100, first: firstStudio },
].map((bank) => ({
  ...bank,
  index: undefined as Promise<Index[]> | undefined,
  decoder: undefined as OfflineAudioContext | undefined,
}))
const loading = new Map<number, Promise<Sound>>()
const recent = new Map<number, Sound>()
const projects = new WeakMap<BaseAudioContext, Map<number, Sound>>()
const loads = new WeakMap<BaseAudioContext, number>()
let bytes = 0

function remember(program: number, sound: Sound) {
  const size = (s: Sound) => s.buffer.length * s.buffer.numberOfChannels * 4
  if (!recent.delete(program)) bytes += size(sound)
  recent.set(program, sound)
  // Keep recently auditioned instruments warm without accumulating the whole bank.
  // Active projects separately hold their programs until tracks are removed.
  while (bytes > 80 * 1024 * 1024 && recent.size > 1) {
    const first = recent.entries().next().value!
    bytes -= size(first[1])
    recent.delete(first[0])
  }
}

async function request(path: string) {
  const response = await fetch('/instruments/' + path)
  if (!response.ok) throw new Error('The instruments couldn’t be loaded. Check your connection, then try again.')
  return response
}

async function decode(program: number): Promise<Sound> {
  const studio = program >= firstStudio
  const bank = banks[studio ? 1 : 0]
  bank.index ??= request(bank.table)
    .then((r) => r.json())
    .catch((error) => {
      bank.index = undefined
      throw error
    })
  const [entries, data] = await Promise.all([
    bank.index,
    request(String(program).padStart(3, '0') + '.mp3').then((r) => r.arrayBuffer()),
  ])
  const entry = entries[program - bank.first]
  // Decode at the bank's native rate, independently of the hardware and export
  // sample rates. Web Audio resamples during playback without copying the bank.
  bank.decoder ??= new OfflineAudioContext(1, 1, bank.rate)
  const buffer = await bank.decoder.decodeAudioData(data)
  const extra = buffer.length - entry.length
  if (Math.abs(extra) > 4608) throw new Error('This instrument didn’t download fully. Check your connection, then try again.')
  // Legacy non-gapless MP3 decoders include encoder delay and a guard frame.
  const padding = extra >= 2257 ? 2257 : extra >= 1105 ? 1105 : 0
  return { buffer, zones: entry.zones, padding, rate: bank.rate, studio }
}

async function resolveProgram(program: number) {
  if (!catalog[program]) throw new Error('Unknown General MIDI program.')
  const cached = recent.get(program)
  if (cached) {
    remember(program, cached)
    return cached
  }
  const prior = loading.get(program)
  if (prior) return prior
  const job = decode(program)
    .then((sound) => {
      remember(program, sound)
      return sound
    })
    .finally(() => loading.delete(program))
  loading.set(program, job)
  return job
}

export async function preloadInstrument(program: number) {
  await resolveProgram(program)
}

export async function loadInstrument(ctx: BaseAudioContext, program: number) {
  const sound = await resolveProgram(program)
  const current = projects.get(ctx) ?? new Map<number, Sound>()
  current.set(program, sound)
  projects.set(ctx, current)
}

export async function loadInstruments(ctx: BaseAudioContext, project: Project) {
  const version = (loads.get(ctx) ?? 0) + 1
  loads.set(ctx, version)
  const active = projects.get(ctx)
  const next = new Map<number, Sound>()
  const programs = new Set<number>()
  for (const t of project.tracks) if (!t.sampler && t.program !== undefined) programs.add(t.program)
  const queue = [...programs]
  async function load() {
    while (queue.length && version === loads.get(ctx)) {
      const program = queue.pop()!
      const sound = active?.get(program) ?? (await resolveProgram(program))
      next.set(program, sound)
    }
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, load))
  if (version === loads.get(ctx)) projects.set(ctx, next)
}

// Counting per output makes every bounce start from the same take.
const turns = new WeakMap<AudioNode, Map<number, number>>()
/** Repeated short notes and plucks rotate through their recordings. */
function nextTake(out: AudioNode, zones: Zone[], zone: Zone) {
  const takes = zones.filter((z) => z[0] === zone[0] && z[1] === zone[1])
  if (takes.length < 2) return zone
  let counts = turns.get(out)
  if (!counts) turns.set(out, (counts = new Map()))
  const turn = counts.get(zone[0]) ?? 0
  counts.set(zone[0], turn + 1)
  return takes[turn % takes.length]
}

type Envelope = Pick<Track, 'attack' | 'decay' | 'sustain' | 'release' | 'detune'>

function play(
  out: AudioNode,
  sound: Sound,
  track: Envelope,
  pitch: number,
  velocity: number,
  at: number,
  gate?: number,
  elapsed = 0,
) {
  const ctx = out.context
  const { buffer, zones, padding, rate, studio } = sound
  const vel = clamp(velocity, 0, 4)
  const target = Math.min(127, vel * 127)
  let zone = zones[0],
    best = Infinity
  for (const z of zones) {
    const score = Math.abs(pitch - z[0]) * 8 + Math.abs(target - z[1])
    if (score < best) {
      zone = z
      best = score
    }
  }
  if (studio) zone = nextTake(out, zones, zone)
  const [root, , start, length, loop, decay] = zone
  const speed = 2 ** ((pitch - root + track.detune / 100) / 12)
  const second = rate * speed
  const duration = length / second
  const now = Math.max(at, ctx.currentTime)
  if (gate !== undefined) {
    // A sequenced note can be queued while a newly chosen patch loads.
    // Only play its remaining portion. Live notes begin immediately on decode.
    elapsed += now - at
    gate -= now - at
    if (gate <= 0) return () => {}
  }
  let offset = elapsed * second
  if (offset >= length) {
    if (!loop) return () => {}
    offset = loop + ((offset - loop) % (length - loop))
  }
  const pool = voicesFor(out)
  const shared = pool?.desk.buffer(buffer, start + padding, length + 64)
  // Studio Instruments have real soft recordings, unless there is only one layer.
  const quiet = vel < 0.76 && !(studio && zones.some((z) => z[1] !== zones[0][1]))
  const tone = Math.min(ctx.sampleRate * 0.47, 1800 + 23500 * vel ** 2)
  // Their loops are levelled from the start of the loop, the older bank's only at its end.
  const fades = studio ? loop / second : duration
  const begin = Math.max(0, fades - elapsed)
  // A looped pluck continues to fade after its recorded natural decay.
  const wane = (gain: Ramp) => {
    gain.setValueAtTime(Math.exp(-decay * speed * Math.max(0, elapsed - fades)), now)
    gain.setTargetAtTime(0, now + begin, 1 / (decay * speed))
  }
  const src = shared ? undefined : ctx.createBufferSource()
  if (src) src.buffer = buffer
  if (src) linkBend(out, src)
  if (src) src.playbackRate.value = speed
  if (src && loop) {
    src.loop = true
    src.loopStart = (start + padding + loop) / rate
    src.loopEnd = (start + padding + length) / rate
  }
  let path: AudioNode | undefined = src
  if (path && quiet) {
    // Quieter keypresses lose some upper harmonics as well as level.
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = -2
    filter.frequency.value = tone
    path = path.connect(filter)
  }
  if (path && decay) {
    const fade = ctx.createGain()
    wane(fade.gain)
    path = path.connect(fade)
  }
  const amp = path && ctx.createGain()
  if (amp) path!.connect(amp).connect(out)
  const recorder = new Recorder()
  const a = Math.max(0.001, track.attack)
  const d = Math.max(0.003, track.decay)
  const r = Math.max(0.009, track.release)
  const level = (t: number) =>
    vel * (t < a ? t / a : t < a + d ? 1 + ((track.sustain - 1) * (t - a)) / d : track.sustain)
  const end = loop ? Infinity : duration - elapsed
  function schedule(hold: number) {
    const seconds = Math.min(end, hold)
    const g: Ramp = amp?.gain ?? recorder
    g.cancelScheduledValues(now)
    g.setValueAtTime(0, now)
    if (elapsed) g.linearRampToValueAtTime(level(elapsed), now + Math.min(0.004, seconds))
    for (const t of [a, a + d]) {
      if (t > elapsed + (elapsed ? 0.004 : 0) && t < elapsed + seconds)
        g.linearRampToValueAtTime(level(t), now + t - elapsed)
    }
    g.linearRampToValueAtTime(level(seconds + elapsed), now + seconds)
    g.setTargetAtTime(0, now + seconds, r / 4.8)
    const stop = now + Math.min(end, seconds + r)
    g.setValueAtTime(0, stop)
    sounding(out, stop)
    src?.stop(stop)
    return stop
  }
  if (pool && shared) {
    const fade = decay ? new Recorder() : undefined
    if (fade) wane(fade)
    const ends = schedule(gate ?? 90)
    const release = pool.play({
      at: now,
      end: ends,
      bend: true,
      env: recorder,
      parts: [
        {
          kind: 'sample',
          buffer: shared,
          offset,
          speed: second / ctx.sampleRate,
          loopStart: loop,
          loopEnd: loop ? length : 0,
          filter: quiet ? biquad('lowpass', tone, -2, ctx.sampleRate) : undefined,
          fade: fade?.curve(now, ctx.sampleRate),
        },
      ],
    })
    return () => release(schedule(Math.max(0.003, ctx.currentTime - now)))
  }
  src!.addEventListener('ended', () => amp!.disconnect(), { once: true })
  src!.start(now, (start + padding + offset) / rate)
  schedule(gate ?? 90)
  return () => void schedule(Math.max(0.003, ctx.currentTime - now))
}

export function instrumentVoice(
  out: AudioNode,
  track: Track,
  pitch: number,
  velocity: number,
  at: number,
  gate?: number,
  elapsed = 0,
) {
  const program = track.program!
  const cached = projects.get(out.context)?.get(program) ?? recent.get(program)
  if (cached) return play(out, cached, track, pitch, velocity, at, gate, elapsed)
  let cancelled = false,
    release: (() => void) | undefined
  // A new instrument can be played from the keyboard before Play is pressed.
  // A key released during the fetch must never leave a stuck voice.
  void resolveProgram(program)
    .then((sound) => {
      if (!cancelled) release = play(out, sound, track, pitch, velocity, at, gate, elapsed)
    })
    .catch(() => {}) // The explicit load, audition and render paths report failures.
  return () => {
    cancelled = true
    release?.()
  }
}

let previewContext: AudioContext | undefined
let previewId = 0
let previewBus: GainNode | undefined

export function stopAudition() {
  previewId++
  if (previewBus) {
    const bus = previewBus
    bus.gain.setTargetAtTime(0, bus.context.currentTime, 0.005)
    setTimeout(() => bus.disconnect(), 40)
    previewBus = undefined
  }
}

export async function audition(program: number) {
  stopAudition()
  const id = previewId
  const ctx = (previewContext ??= new AudioContext({ latencyHint: 'interactive' }))
  const [, sound] = await Promise.all([ctx.resume(), resolveProgram(program)])
  if (id !== previewId) return
  const bus = (previewBus = ctx.createGain())
  bus.gain.value = 0.66
  bus.connect(ctx.destination)
  const params = { attack: 0.003, decay: 0.34, sustain: 0.9, release: 0.24, detune: 0 }
  const role = catalog[program].instrument
  const base = role === 'bass' ? 36 : [42, 43, 58, 67, 70].includes(program) ? 48 : 60
  const slow = role === 'pad' || program >= 119
  const pitches = slow || program >= 112 ? [0] : [0, 4, 7]
  const start = ctx.currentTime + 0.006
  pitches.forEach((degree, i) =>
    play(
      bus,
      sound,
      params,
      base + degree,
      i === 0 ? 0.82 : 0.72,
      start + i * 0.19,
      slow ? 1.6 : i === 2 ? 0.57 : 0.25,
    ),
  )
}
