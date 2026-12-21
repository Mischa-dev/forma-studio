import { clamp, uid, type Note, type Clip, type Track } from './model'

export const roots = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const scales = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  'Natural minor': [0, 2, 3, 5, 7, 8, 10],
  'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  Locrian: [0, 1, 3, 5, 6, 8, 10],
  'Whole tone': [0, 2, 4, 6, 8, 10],
}
export const chords = {
  'In key · Triad': [0, 2, 4],
  'In key · 7th': [0, 2, 4, 6],
  Major: [0, 4, 7],
  Minor: [0, 3, 7],
  'Major 7': [0, 4, 7, 11],
  'Minor 7': [0, 3, 7, 10],
  'Dominant 7': [0, 4, 7, 10],
  'Dominant 9': [0, 4, 7, 10, 14],
  'Add 9': [0, 4, 7, 14],
  'Minor 9': [0, 3, 7, 10, 14],
  'Power chord': [0, 7, 12],
  'Sus 2': [0, 2, 7],
  'Sus 4': [0, 5, 7],
  Diminished: [0, 3, 6],
  Augmented: [0, 4, 8],
  Octave: [0, 12],
}
export const rates = {
  '1/4': 1,
  '1/8 dotted': 0.75,
  '1/8': 0.5,
  '1/8 triplet': 1 / 3,
  '1/16': 0.25,
  '1/16 triplet': 1 / 6,
  '1/32': 0.125,
}
export type Tool = 'arp' | 'chord' | 'scale' | 'strum' | 'humanize' | 'repeat'
export interface Settings {
  tool: Tool
  rate: keyof typeof rates
  order: 'Up' | 'Down' | 'Up & down' | 'Random'
  span: number
  gate: number
  source: 'Auto' | 'Played' | 'Triads' | 'Sevenths'
  shape: keyof typeof chords
  inversion: number
  voicing: 'Close' | 'Open' | 'Drop 2'
  spread: number
  root: number
  scale: keyof typeof scales
  snap: 'Nearest' | 'Up' | 'Down'
  degree: number
  direction: 'Downstroke' | 'Upstroke' | 'Alternate' | 'Random'
  grouping: number
  emphasis: number
  seed: number
  timing: number
  velocity: number
  length: number
  swing: number
  grid: '1/8' | '1/16'
  kind: 'Echo' | 'Ratchet'
  copies: number
  feedback: number
  shift: number
}

const mod = (n: number, d: number) => ((n % d) + d) % d

export function defaults(key: string, tool: Tool = 'arp'): Settings {
  const match = /^([a-g])([#b♯♭]?)/i.exec(key.trim())
  const root = roots.indexOf(match?.[1].toUpperCase() || 'C')
  const offset = match?.[2] ? (/[♯#]/.test(match[2]) ? 1 : -1) : 0
  return {
    tool,
    rate: '1/16',
    order: 'Up & down',
    span: 1,
    gate: 78,
    source: 'Auto',
    shape: 'In key · Triad',
    inversion: 0,
    voicing: 'Close',
    spread: tool === 'strum' ? 18 : 0,
    root: mod(root + offset, 12),
    scale: /min|m$/i.test(key) ? 'Natural minor' : 'Major',
    snap: 'Nearest',
    degree: 0,
    direction: 'Alternate',
    grouping: 32,
    emphasis: -10,
    seed: 42,
    timing: 12,
    velocity: 9,
    length: 6,
    swing: 50,
    grid: '1/16',
    kind: 'Echo',
    copies: 3,
    feedback: 65,
    shift: 0,
  }
}

function inKey(pitch: number, settings: Settings, steps = 0) {
  const scale = scales[settings.scale],
    root = settings.root
  const close = (p: number) => scale.indexOf(mod(p - root, 12)) >= 0 && p >= 0 && p <= 127
  for (let i = 1; !close(pitch) && i <= 12; i++) {
    if (settings.snap !== 'Down' && close(pitch + i)) pitch += i
    else if (settings.snap !== 'Up' && close(pitch - i)) pitch -= i
    else if (pitch + i > 127 && close(pitch - i)) pitch -= i
    else if (pitch - i < 0 && close(pitch + i)) pitch += i
  }
  const degree = scale.indexOf(mod(pitch - root, 12)) + steps
  const shifted =
    root +
    12 * (Math.floor((pitch - root) / 12) + Math.floor(degree / scale.length)) +
    scale[mod(degree, scale.length)]
  return shifted
}

function stack(root: number, shape: keyof typeof chords, settings: Settings) {
  const pitches = chords[shape].map((interval) =>
    shape.startsWith('In key') ? inKey(root, settings, interval) : root + interval,
  )
  if (settings.tool === 'chord') {
    for (let i = 0; i < settings.inversion % pitches.length; i++) {
      let raised = pitches.shift()! + 12
      while (pitches.includes(raised)) raised += 12
      pitches.push(raised)
      pitches.sort((a, b) => a - b)
    }
    if (settings.voicing === 'Open' && pitches.length > 2) pitches[1] += 12
    if (settings.voicing === 'Drop 2' && pitches.length > 2) pitches[pitches.length - 2] -= 12
  }
  // If a whole chord crosses a MIDI boundary, shift it by octaves as a unit.
  while (Math.max(...pitches) > 127) for (let j = 0; j < pitches.length; j++) pitches[j] -= 12
  while (Math.min(...pitches) < 0) for (let j = 0; j < pitches.length; j++) pitches[j] += 12
  return [...new Set(pitches)].sort((a, b) => a - b)
}

function groups(notes: Note[], tolerance: number) {
  const groups: Note[][] = []
  for (const n of notes) {
    const current = groups.at(-1)
    if (!current || n.start - current[0].start > tolerance + 1e-8) groups.push([n])
    else current.push(n)
  }
  return groups
}

export function sameNotes(a: Note[], b: Note[]) {
  if (a.length !== b.length) return false
  const sorted = [...a].sort(byTime)
  return sorted.every((n, i) => {
    const x = b[i]
    return (
      x.pitch === n.pitch &&
      Math.abs(x.start - n.start) < 1e-6 &&
      Math.abs(x.duration - n.duration) < 1e-6 &&
      Math.abs(x.velocity - n.velocity) < 1e-6
    )
  })
}
const byTime = (a: Note, b: Note) => a.start - b.start || a.pitch - b.pitch

/** Produce a private draft. Nothing in the live clip changes during audition. */
export function transform(clip: Clip, bpm: number, s: Settings): Note[] {
  const limit = clip.duration
  const notes = clip.notes.filter((n) => n.start < limit).sort(byTime)
  const out: Note[] = []
  const ms = bpm / 60000
  let seed = s.seed
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function jitter(amount: number) {
    return amount * (2 * random() - 1)
  }
  function put(n: Note, start: number, pitch = n.pitch, duration = n.duration, velocity = n.velocity) {
    if (start >= limit || pitch > 127 || pitch < 0 || duration <= 0) return
    if (out.length >= 32768) throw new Error('Over 32,768 notes. Try a slower rate or fewer voices.')
    out.push({
      ...n,
      id: 'draft_' + out.length,
      start,
      pitch,
      duration: Math.min(duration, limit - start),
      velocity: clamp(velocity, 0, 1),
    })
  }

  if (s.tool === 'arp' || s.tool === 'chord' || s.tool === 'strum') {
    const blocks = groups(notes, ms * (s.tool === 'strum' ? s.grouping : 18))
    blocks.forEach((block, i) => {
      const first = block[0].start
      const sorted = [...block].sort((a, b) => a.pitch - b.pitch)
      const bass = sorted[0]
      if (s.tool === 'chord') {
        const pitches = stack(bass.pitch, s.shape, s)
        const step = Math.min(s.spread * ms, (limit - first) / pitches.length)
        pitches.forEach((p, j) =>
          put(bass, first + j * step, p, bass.duration, bass.velocity * (j === 0 ? 1 : 0.84)),
        )
      } else if (s.tool === 'strum') {
        if (sorted.length === 1) {
          put(bass, bass.start)
          return
        }
        if (s.direction === 'Upstroke' || (s.direction === 'Alternate' && i % 2)) sorted.reverse()
        if (s.direction === 'Random')
          for (let j = sorted.length - 1; j > 0; j--) {
            const k = Math.floor(random() * (j + 1))
            ;[sorted[j], sorted[k]] = [sorted[k], sorted[j]]
          }
        const step = Math.min(s.spread * ms, (limit - first) / sorted.length)
        sorted.forEach((n, j) =>
          put(
            n,
            first + j * step,
            n.pitch,
            n.duration,
            n.velocity * (1 + ((s.emphasis / 100) * j) / (sorted.length - 1)),
          ),
        )
      } else {
        const expand =
          s.source === 'Triads' || s.source === 'Sevenths' || (s.source === 'Auto' && sorted.length === 1)
        const tones = expand
          ? stack(bass.pitch, s.source === 'Sevenths' ? 'In key · 7th' : 'In key · Triad', s).map((pitch) => ({
              ...bass,
              pitch,
            }))
          : sorted
        let pitches = Array.from({ length: s.span }, (_, i) =>
          tones.map((n) => ({ ...n, pitch: n.pitch + 12 * i })),
        )
          .flat()
          .filter((n) => n.pitch <= 127)
          .sort((a, b) => a.pitch - b.pitch)
        if (s.order === 'Down') pitches.reverse()
        if (s.order === 'Up & down') pitches = pitches.concat(pitches.slice(1, -1).reverse())
        const step = rates[s.rate]
        const end = Math.min(
          limit,
          blocks[i + 1]?.[0].start ?? Infinity,
          Math.max(...block.map((n) => n.start + n.duration)),
        )
        for (let j = 0; first + j * step < end - 1e-8; j++) {
          const tone =
            pitches[s.order === 'Random' ? Math.floor(random() * pitches.length) : j % pitches.length]
          const at = first + j * step
          put(tone, at, tone.pitch, Math.min(end - at, (step * s.gate) / 100))
        }
      }
    })
  } else
    for (const n of notes) {
      if (s.tool === 'scale') {
        let pitch = inKey(n.pitch, s, s.degree)
        while (pitch < 0) pitch += 12
        while (pitch > 127) pitch -= 12
        put(n, n.start, pitch)
      } else if (s.tool === 'humanize') {
        const step = rates[s.grid]
        const swing = Math.round(n.start / step) % 2 ? (2 * step * (s.swing - 50)) / 100 : 0
        const at = clamp(n.start + swing + jitter(s.timing) * ms, 0, Math.max(n.start, limit - 0.01))
        put(
          n,
          at,
          n.pitch,
          n.duration * (1 + jitter(s.length) / 100),
          n.velocity * (1 + jitter(s.velocity) / 100),
        )
      } else {
        const ratchet = s.kind === 'Ratchet'
        const spacing = ratchet ? n.duration / (s.copies + 1) : rates[s.rate]
        for (let i = 0; i <= s.copies; i++) {
          put(
            n,
            n.start + spacing * i,
            n.pitch + s.shift * i,
            ratchet ? (spacing * s.gate) / 100 : Math.min(n.duration, spacing),
            n.velocity * (s.feedback / 100) ** i,
          )
        }
      }
    }
  // A pitch snap or repeated echo may land on an existing note at the same tick.
  const merged = new Map<string, Note>()
  for (const note of out) {
    const key = Math.round(note.start * 1000000) + '/' + note.pitch
    const prior = merged.get(key)
    if (!prior) merged.set(key, note)
    else {
      prior.velocity = Math.max(prior.velocity, note.velocity)
      prior.duration = Math.max(prior.duration, note.duration)
    }
  }
  return [...merged.values()].sort(byTime)
}

/** Keep the clip identity for an in-place edit, or find a later open slot. */
export function writeDraft(track: Track, clip: Clip, draft: Note[], copy: boolean, label: string): Clip {
  // A trim hides later notes rather than deleting them. The audition only
  // covers the visible region; replacing it must not erase hidden material.
  const hidden = copy ? [] : clip.notes.filter((n) => n.start >= clip.duration)
  if (draft.length + hidden.length > 32768)
    throw Error(
      'This clip would exceed 32,768 notes including trimmed notes. Try a slower rate or save a copy.',
    )
  const notes = draft.map((n) => ({ ...n, id: uid() }))
  if (!copy) return { ...clip, notes: notes.concat(hidden) }
  let start = clip.start + clip.duration
  for (const region of [...track.clips].sort((a, b) => a.start - b.start)) {
    if (region.start >= start + clip.duration) break
    start = Math.max(start, region.start + region.duration)
  }
  if (start + clip.duration > 32768) throw new Error('No space to add a copy after this clip.')
  return {
    ...clip,
    id: uid(),
    name: (clip.name + ' · ' + label).slice(0, 256),
    notes,
    start,
    player: undefined,
  }
}
