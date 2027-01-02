import { clamp, uid, type Instrument, type Note, type Clip, type Track, type Project } from './model'
import { meter } from './conductor'
import { loopPeaks } from './loopPeaks'

const palette = ['#b09aff', '#67d2ee', '#ff976e', '#66dbad', '#f390c4', '#f4cb68', '#9dc2ff', '#d39b74']
const names: Record<Instrument, string> = {
  lead: 'Glass Lead',
  bass: '808 Bass',
  pad: 'Air Pad',
  pluck: 'Crystal Pluck',
  drums: 'Drum Kit',
  piano: 'Felt Piano',
  guitar: 'Acoustic Guitar',
  audio: 'Audio',
}

const presets: Record<Instrument, Partial<Track>> = {
  lead: {
    wave: 'triangle',
    attack: 0.012,
    decay: 0.24,
    sustain: 0.62,
    release: 0.38,
    detune: 3,
    cutoff: 6200,
    resonance: 0.24,
    reverb: 0.28,
    delay: 0.19,
    drive: 0.07,
  },
  bass: {
    wave: 'triangle',
    attack: 0.008,
    decay: 0.18,
    sustain: 0.82,
    release: 0.095,
    cutoff: 1150,
    drive: 0.14,
    volume: 0.66,
  },
  pad: {
    wave: 'sawtooth',
    attack: 0.185,
    decay: 0.41,
    sustain: 0.78,
    release: 0.72,
    cutoff: 2900,
    reverb: 0.42,
    delay: 0.09,
    volume: 0.64,
  },
  pluck: {
    wave: 'triangle',
    decay: 0.25,
    sustain: 0.32,
    release: 0.42,
    cutoff: 6700,
    delay: 0.22,
    reverb: 0.29,
  },
  drums: { reverb: 0.06, volume: 0.66 },
  piano: { attack: 0.004, decay: 0.32, sustain: 0.73, release: 0.46, reverb: 0.27, volume: 0.68 },
  guitar: { attack: 0.003, decay: 0.22, sustain: 0.54, release: 0.23, reverb: 0.19, volume: 0.66 },
  audio: {},
}

export function makeTrack(instrument: Instrument, index = 0): Track {
  return {
    id: uid(),
    name: names[instrument],
    instrument,
    color: palette[index % palette.length],
    clips: [],
    volume: 0.76,
    pan: 0,
    mute: false,
    solo: false,
    wave: 'sine',
    attack: 0.006,
    decay: 0.2,
    sustain: 0.85,
    release: 0.18,
    cutoff: 18000,
    resonance: 0.07,
    detune: 0,
    reverb: 0,
    delay: 0,
    drive: 0,
    ...presets[instrument],
  }
}

export function blank(): Project {
  return {
    name: 'Untitled',
    bpm: 120,
    key: 'C major',
    beats: 4,
    tracks: [makeTrack('lead')],
    master: 0.9,
    loopStart: 0,
    loopEnd: 16,
  }
}

type Hit = [number, number, number, number?] // beat in bar, MIDI note, length, velocity

function midi(name: string, bar: number, measures: Hit[][]): Clip {
  const notes = measures.flatMap((hits, i) =>
    hits.map(([beat, pitch, duration, velocity = 0.82]) => ({
      id: uid(),
      start: 4 * i + beat,
      pitch,
      duration,
      velocity,
    })),
  )
  return { id: uid(), name, start: 4 * (bar - 1), duration: 4 * measures.length, notes }
}

function loop(name: string, asset: string, bar: number, bars: number): Clip {
  return {
    id: uid(),
    name,
    start: 4 * (bar - 1),
    duration: 4 * bars,
    notes: [],
    audio: '/loops/' + asset + '.wav',
    sourceBpm: 144,
    peaks: loopPeaks(asset),
  }
}

// Four-bar question, answer and lift. The vocal grains take the foreground
// when the lead drops out. The last pickup resolves when the timeline loops.
const hook: Hit[][] = [
  [
    [0, 73, 0.64, 0.93],
    [0.75, 76, 0.21],
    [1, 78, 0.41, 0.9],
    [1.75, 73, 0.4],
    [2.5, 69, 0.67],
    [3.25, 73, 0.16, 0.66],
    [3.5, 76, 0.31],
  ],
  [
    [0, 78, 0.89, 0.94],
    [1.25, 76, 0.17, 0.69],
    [1.5, 73, 0.41],
    [2, 69, 0.68],
    [2.75, 71, 0.19, 0.73],
    [3, 73, 0.63],
  ],
  [
    [0, 76, 0.74],
    [1, 73, 0.34],
    [1.5, 71, 0.41],
    [2.25, 73, 0.21, 0.74],
    [2.5, 76, 0.64],
    [3.5, 81, 0.35],
  ],
  [
    [0, 80, 0.61],
    [0.75, 76, 0.18, 0.71],
    [1, 71, 0.63],
    [2, 68, 0.61],
    [2.75, 71, 0.21],
    [3, 73, 0.23],
    [3.5, 76, 0.32],
  ],
]
const answer: Hit[][] = [
  [
    [0, 73, 0.41],
    [0.5, 76, 0.31],
    [1, 81, 0.63, 0.92],
    [1.75, 80, 0.2, 0.7],
    [2, 76, 0.41],
    [2.75, 73, 0.61],
    [3.5, 71, 0.35],
  ],
  [
    [0, 68, 0.64],
    [0.75, 71, 0.17],
    [1, 76, 0.43],
    [1.75, 80, 0.67, 0.9],
    [2.5, 76, 0.31],
    [3, 71, 0.39],
    [3.5, 68, 0.4],
  ],
]
const lift: Hit[][] = [
  [
    [0, 78, 0.43, 0.91],
    [0.75, 81, 0.16],
    [1, 85, 0.41, 0.88],
    [1.75, 81, 0.41],
    [2.5, 76, 0.63],
    [3.25, 78, 0.14],
    [3.5, 81, 0.33],
  ],
  [
    [0, 78, 0.91],
    [1.25, 76, 0.16],
    [1.5, 73, 0.41],
    [2.25, 69, 0.4],
    [3, 73, 0.64],
  ],
  ...answer,
  [
    [0, 73, 0.64],
    [1.25, 76, 0.18, 0.7],
    [1.5, 78, 0.32],
    [2, 73, 0.62],
    [3, 69, 0.41],
  ],
  [
    [0, 78, 1.11],
    [1.5, 76, 0.34],
    [2.25, 73, 0.38],
    [3, 69, 0.65],
  ],
  hook[2],
  [
    [0, 80, 0.64],
    [0.75, 76, 0.17],
    [1, 71, 0.62],
    [2, 68, 0.45],
    [2.5, 71, 0.44],
    [3.5, 68, 0.17, 0.75],
    [3.75, 71, 0.2],
  ],
]

const chordVoicings = [
  [54, 57, 61, 64],
  [50, 57, 61, 66],
  [52, 57, 59, 64],
  [52, 56, 59, 64],
]
function chords(bar: number, count: number): Hit[][] {
  return Array.from({ length: count }, (_, i) =>
    chordVoicings[(bar - 1 + i) % 4].map((pitch, j) => [0, pitch, 3.81, j === 0 ? 0.79 : 0.66] as Hit),
  )
}

const lowEnd: Hit[][] = [
  [
    [0, 30, 1.31],
    [1.5, 30, 1.1],
    [2.75, 37, 0.47, 0.67],
    [3.5, 42, 0.32, 0.73],
  ],
  [
    [0, 38, 0.56],
    [0.75, 38, 0.5],
    [1.5, 38, 0.85],
    [2.5, 33, 0.49, 0.71],
    [3.25, 38, 0.64],
  ],
  [
    [0, 33, 1.33],
    [1.5, 33, 0.97],
    [2.75, 45, 0.38, 0.65],
    [3.25, 33, 0.57],
  ],
  [
    [0, 28, 0.54],
    [0.75, 28, 0.86],
    [1.75, 40, 0.53, 0.7],
    [2.5, 28, 0.39],
    [3, 35, 0.36, 0.67],
    [3.5, 40, 0.33],
  ],
]

export function demo(): Project {
  const lead = makeTrack('lead')
  lead.clips = [midi('Glass Hook', 1, hook), midi('Reply', 7, answer), midi('High Tide', 9, lift)]

  const vocal = {
    ...makeTrack('audio', 1),
    name: 'Vocal Chops',
    reverb: 0.23,
    delay: 0.14,
    volume: 0.46,
    pan: 0.1,
  }
  vocal.clips = [
    loop('Vox A', 'voice-0', 3, 4),
    loop('Chops', 'voice-1', 9, 2),
    loop('Vox B', 'voice-2', 13, 4),
  ]

  const bass = makeTrack('bass', 2)
  bass.clips = [
    midi('Sub', 1, [
      [
        [0, 30, 1.3, 0.68],
        [1.5, 30, 1.21, 0.66],
        [3, 37, 0.73, 0.61],
      ],
      [
        [0, 38, 1.27, 0.64],
        [1.5, 38, 1.66, 0.7],
        [3.5, 33, 0.32, 0.68],
      ],
    ]),
    midi('808 Pulse', 5, [...lowEnd, ...lowEnd]),
    midi('Bass Lift', 13, [
      [
        [0, 30, 2.35],
        [2.5, 37, 0.76],
      ],
      [
        [0, 38, 1.4],
        [1.5, 38, 0.9],
        [2.5, 33, 1.39],
      ],
      ...lowEnd.slice(2),
    ]),
  ]

  const drums = { ...makeTrack('audio', 3), name: 'Drum Kit', volume: 0.77, reverb: 0.035 }
  drums.clips = [
    loop('Kick & Snare', 'drums-0', 1, 4),
    loop('Main Beat', 'drums-1', 5, 8),
    loop('Fill', 'drums-2', 15, 2),
  ]

  const pad = makeTrack('pad', 4)
  pad.clips = [
    midi('Air Chords', 1, chords(1, 8)),
    midi('Bloom', 11, chords(11, 2)),
    midi('Air Chords', 13, chords(13, 4)),
  ]

  const hats = { ...makeTrack('audio', 5), name: 'Top Loop', pan: -0.12, volume: 0.63, reverb: 0.12 }
  hats.clips = [
    loop('Shimmer', 'tops-0', 5, 4),
    loop('Hi Hats', 'tops-1', 9, 4),
    loop('Rolls', 'tops-2', 13, 4),
  ]

  return {
    name: 'Neon Drift',
    bpm: 144,
    key: 'F# minor',
    beats: 4,
    tracks: [lead, vocal, bass, drums, pad, hats],
    // About as loud as the other starting songs.
    master: 0.54,
    loopStart: 0,
    loopEnd: 64,
  }
}

function keyScale(key: string) {
  const match = /^([a-g])([#b♯♭]?)/i.exec(key.trim())
  const naturals: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  const accidental = match?.[2] || ''
  const semitone =
    (naturals[match?.[1].toUpperCase() || 'C'] +
      (/[#♯]/.test(accidental) ? 1 : /[b♭]/.test(accidental) ? -1 : 0) +
      12) %
    12
  const minor = /min|m$/i.test(key)
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  const note = (degree: number) => 48 + semitone + scale[degree % 7] + Math.floor(degree / 7) * 12
  return { minor, note }
}

function inRange(midi: number, min: number) {
  return min + ((((midi - min) % 12) + 12) % 12)
}

/** Compose editable MIDI from the current meter, key and the absolute bar.
 * Each instrument follows the same progression even when added at a different beat. */
export function makePattern(track: Track, project: Project, start: number, bars: number, style = ''): Clip {
  const s = style.toLowerCase()
  const jazz = /jazz|swing|bossa/.test(s)
  const club = /house|techno|edm|dance|disco|trance/.test(s)
  const trap = /trap|drill|hip[ -]?hop/.test(s)
  const soft = /lo[ -]?fi|soft|gentle|ambient|mellow|quiet/.test(s)
  const rock = /rock|punk|metal/.test(s)
  const dembow = /reggaet[oó]n|dembow/.test(s)
  const afro = /afro[ -]?beats?/.test(s)
  const funk = /funk/.test(s)
  const breaks = /breakbeat|dnb|drum (?:and|&) bass/.test(s)
  const fast = /hyper[ -]?pop|fast|busy|energetic|double time/.test(s)
  const simple = /minimal|simple|slow|ambient|sparse/.test(s)
  const swing = jazz ? 0.15 : soft || trap ? 0.06 : 0
  const instrument = track.instrument
  const grid = meter(project),
    first = grid.barsAt(start)
  const count = clamp(Math.round(bars), 1, 128)
  const duration = grid.beatAt(first + count) - start
  const { minor, note } = keyScale(project.key)
  const changes = jazz ? [1, 4, 0, 5] : minor ? [0, 5, 2, 6] : [0, 4, 5, 3]
  const chords = /chords?|progression|strum|backing/.test(s)
  const arp = /\barp|arpegg|finger[ -]?pick/.test(s)
  const melodic = /melod|lead|solo|riff|hook/.test(s)
  const guitar = instrument === 'guitar'
  const notes: Note[] = []
  for (let bar = 0; bar < count; bar++) {
    const step = (Math.floor(first) + bar) % 4
    const from = grid.beatAt(first + bar) - start,
      stop = grid.beatAt(first + bar + 1) - start
    const tick = grid.at(from + start).tick
    const beats = (stop - from) / tick
    const root = changes[step]
    const add = (at: number, pitch: number, gate: number, vel: number) => {
      const time = from + (at + (at % 1 === 0.5 ? swing : 0)) * tick
      if (time >= stop - 1e-8 || time < 0 || gate <= 0) return
      notes.push({
        id: uid(),
        pitch,
        start: time,
        duration: Math.min(stop - time, gate * tick),
        velocity: clamp(vel * (soft ? 0.72 : 1), 0.05, 1),
      })
    }
    if (instrument === 'drums') {
      const spacing = fast || trap || funk || afro ? 0.25 : 0.5
      const kicks = club
        ? [0, 1, 2, 3]
        : trap
          ? [0, 1.75, 2.5, 3.25]
          : jazz || breaks
            ? [0, 2.5]
            : rock
              ? [0, 0.5, 2, 2.75]
              : dembow
                ? [0, 2]
                : afro
                  ? [0, 0.75, 2, 3.5]
                  : funk
                    ? [0, 0.75, 1.5, 2.75]
                    : [0, 1.5, 2.75]
      for (let b = 0; b < beats; b += 4) {
        for (const hit of kicks) if (!simple || !hit) add(b + hit, 36, 0.24, 0.92)
        if (dembow || afro) {
          for (const hit of [0.75, 1.5, 2.75, 3.5]) add(b + hit, hit % 2 === 0.75 ? 38 : 37, 0.15, 0.74)
        }
        if (breaks || funk) for (const hit of [1.75, 2.25, 3.75]) add(b + hit, 38, 0.11, 0.25)
      }
      for (let b = 0; b < beats; b++) {
        const backbeat = (trap || fast) && beats >= 4 ? b % 4 === 2 : b % 2 === 1
        if (backbeat && !dembow && !afro) add(b, club || trap ? 39 : jazz ? 37 : 38, 0.22, 0.78)
        for (let frac = 0; frac < 1; frac += spacing) {
          if (simple && frac) continue
          const open = frac === 0.5 && (club || b === beats - 1)
          add(
            b + frac,
            jazz ? 51 : open ? 46 : 42,
            0.11,
            frac === 0 ? 0.58 : open ? 0.57 : frac === 0.5 ? 0.44 : 0.28,
          )
        }
      }
      if (step === 3 && !simple && beats >= 2 && !dembow && !afro) {
        for (let i = 1; i < 4; i++)
          add(
            beats - 1 + i * 0.25,
            rock || trap || funk || breaks ? [0, 48, 45, 41][i] : 38,
            0.14,
            0.21 + 0.13 * i,
          )
      }
      continue
    }
    if (instrument === 'bass') {
      const bass = inRange(note(root), 28)
      if (jazz) {
        for (let b = 0; b < beats; b++)
          add(b, inRange(note(root + [0, 2, 4, 6][b % 4]), 32), 0.87, b % 2 ? 0.64 : 0.83)
      } else if (club || rock) {
        for (let b = 0; b < beats; b++) add(b + (club ? 0.5 : 0), bass, club ? 0.41 : 0.8, 0.85)
      } else if (dembow || afro || funk || breaks) {
        for (let b = 0; b < beats; b += 4) {
          add(b, bass, 0.61, 0.88)
          add(b + 0.75, bass + 12, 0.31, 0.64)
          add(b + 1.5, bass, 0.76, 0.74)
          add(b + 2.5, bass, 0.41, 0.84)
          add(b + 3.25, bass + 7, 0.49, 0.7)
        }
      } else {
        add(0, bass, simple ? beats - 0.18 : 1.31, 0.86)
        if (!simple) {
          add(1.5, bass, 0.91, 0.71)
          add(2.75, fast ? bass + 12 : bass, 0.57, 0.8)
          if (fast || step === 3) add(3.5, bass + 7, 0.37, 0.69)
        }
      }
      continue
    }

    // Keep voicings in a small register, preserving a bass note below the upper triad.
    const degrees = jazz || instrument === 'pad' || /seventh|7th/.test(s) ? [0, 2, 4, 6] : [0, 2, 4]
    const voicing = degrees.map((d) => inRange(note(root + d), 53)).sort((a, b) => a - b)
    if (instrument !== 'pad') voicing.unshift(inRange(note(root), 41))
    if (arp || (instrument === 'pluck' && !chords && !melodic)) {
      const spacing = fast ? 0.25 : 0.5
      for (let i = 0; i < beats / spacing; i++) {
        const index = i % (voicing.length * 2 - 2)
        add(
          i * spacing,
          voicing[index < voicing.length ? index : (voicing.length - 1) * 2 - index],
          spacing * 0.8,
          i % 2 ? 0.58 : 0.76,
        )
      }
    } else if (chords || (!melodic && (guitar || instrument === 'piano' || instrument === 'pad'))) {
      const accents =
        instrument === 'pad' || simple
          ? [0]
          : guitar
            ? [0, 1, 1.5, 2.5, 3, 3.5]
            : jazz
              ? [0, 1.5, 3]
              : [0, 2.5]
      for (let i = 0; i < accents.length && accents[i] < beats; i++) {
        const at = accents[i],
          until = Math.min(beats, accents[i + 1] ?? beats)
        const pitches = guitar && at % 1 ? voicing.slice(1).reverse() : voicing
        pitches.forEach((p, j) =>
          add(at + (guitar ? j * 0.018 : 0), p, (until - at) * 0.88, at % 1 ? 0.47 : j === 0 ? 0.72 : 0.63),
        )
      }
    } else {
      const motifs = [
        [4, 6, 7, 4, 2, 4, 6],
        [2, 4, 6, 7, 4, 2, 0],
        [4, 6, 7, 4, 2, 4, 7],
        [4, 2, 0, 2, 4, 2, 0],
      ]
      const rhythm = simple ? [0, 1.5, 3] : fast ? [0, 0.75, 1, 1.75, 2.5, 3.25, 3.5] : [0, 0.5, 1.5, 2, 3]
      const base = inRange(note(root), 59)
      for (let b = 0; b < beats; b += 4) {
        rhythm.forEach((at, i) => {
          const p = base + note(root + motifs[step][i]) - note(root)
          const length = (rhythm[i + 1] ?? 4) - at
          add(b + at, p, length * (swing ? 0.63 : 0.81), i % 2 ? 0.64 : 0.82)
        })
      }
    }
  }
  notes.sort((a, b) => a.start - b.start)
  return { id: uid(), name: track.name, start, duration, notes }
}
