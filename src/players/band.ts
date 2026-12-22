import { unroll } from '../regionLoops'
import { uid, type Clip, type Marker, type Project, type Track } from '../model'
import { meter } from '../conductor'
import {
  chordEnd,
  chordName,
  rangeChords,
  recognize,
  replaceChords,
  songChords,
  type Chord,
  type Symbol,
} from '../chords'
import { suggested } from '../harmony'
import { makeTrack } from '../music'
import { bundledKit, drumPrograms, standardKit } from '../percussion'
import { catalog } from '../instruments'
import { gmProgram, richest } from '../studioPatches'
import { roles, type Player, type Role } from './model'
import { newPlayer, roleNames, styleOf } from './styles'
import { sameChord } from './song'
import { refreshPlayers } from './refresh'

// Levels measured across every band, so the chords sit behind the drums and bass.
const mix: Record<Role, Partial<Track>> = {
  drums: { volume: 0.82, reverb: 0.06 },
  bass: { volume: 0.92, reverb: 0 },
  keys: { volume: 0.4, pan: -0.14, reverb: 0.16 },
  guitar: { volume: 0.38, pan: 0.2, reverb: 0.12 },
}
/** The instrument that suits a style. Newer kits are used when the library has them. */
export function soundFor(player: Pick<Player, 'role' | 'style'>): Partial<Track> {
  const { sound } = styleOf(player)
  if (typeof sound !== 'number') {
    const name = sound.find((n) => drumPrograms.includes(n)) || standardKit
    return { ...bundledKit(name), program: undefined }
  }
  const program = richest(sound)
  return {
    program,
    instrument: catalog[program].instrument,
    attack: 0.003,
    decay: 0.2,
    sustain: 1,
    release: 0.22,
    cutoff: 18000,
    resonance: 0.07,
    detune: 0,
    drive: 0,
    delay: 0,
  }
}
/** Swap the instrument with the style, unless someone already chose their own. */
export function soundChange(t: Track, from: Player, to: Player): Partial<Track> {
  const old = soundFor(from),
    next = soundFor(to)
  if (t.sampler || t.orbit || t.monk || t.plugin) return {}
  if (from.role === 'drums') return t.kitName === old.kitName && next.kitName !== old.kitName ? next : {}
  // Songs from before the recorded instruments have the General MIDI version of the same sound.
  const own = t.program !== old.program && t.program !== gmProgram(old.program!)
  return !own && gmProgram(next.program!) !== gmProgram(old.program!)
    ? { program: next.program, instrument: next.instrument }
    : {}
}
export function playerTrack(role: Role, index: number, style: string): Track {
  return {
    ...makeTrack(role === 'keys' ? 'piano' : role, index),
    ...soundFor({ role, style }),
    ...mix[role],
    name: roleNames[role],
  }
}
/** A new region on a player's track should be played by the same person. */
export function nearestPlayer(t: Track, beat: number): Player | undefined {
  const near = t.clips
    .filter((c) => c.player)
    .sort((a, b) => Math.abs(a.start - beat) - Math.abs(b.start - beat))[0]
  return near && { ...near.player!, edits: undefined }
}

/** Read the chords already being played by the song's own MIDI parts, a bar at a time. */
export function heardChords(p: Project, from: number, to: number): Chord[] {
  const grid = meter(p),
    list: Chord[] = []
  const clips = p.tracks
    .filter((t) => t.instrument !== 'drums' && t.instrument !== 'audio' && !t.mute)
    .flatMap((t) => t.clips.filter((c) => !c.muted && !c.audio && !c.player))
    .flatMap((c) => unroll(c, p.bpm))
  if (!clips.length) return []
  for (let bar = grid.bar(from); grid.start(bar) < to - 1e-6 && list.length < 2048; bar++) {
    const a = grid.start(bar),
      b = Math.min(to, grid.start(bar + 1))
    const notes = clips
      .filter((c) => c.start < b && c.start + c.duration > a)
      .flatMap((c) =>
        c.notes.map((n) => ({
          pitch: n.pitch,
          weight:
            (Math.min(b, c.start + Math.min(c.duration, n.start + n.duration)) -
              Math.max(a, c.start + n.start)) *
            n.velocity,
        })),
      )
    const symbol = recognize(notes, p.key),
      last = list.at(-1)
    if (!symbol) continue
    if (last && sameChord(last, symbol) && Math.abs(chordEnd(last) - a) < 1e-6) last.duration = b - last.beat
    else list.push({ ...symbol, id: uid(), beat: a, duration: b - a })
  }
  return list
}
const describe = (list: Symbol[], key: string) => list.map((c) => chordName(c, key)).join('  ')

export const progressions = ['Hook', 'Lift', 'Indie', 'Late night', 'Resolve', 'Falling'] as const
export type Lineup = Partial<Record<Role, string>>
export type Length = 4 | 8 | 16 | 32 | 'song' | 'full'
export type Request = {
  play: Lineup
  length: Length
  chords: string // 'track', 'heard' or the name of a progression
  bpm?: number
  start: number
}
const shape: [name: string, bars: number, color: string, without: Role[], groove?: number][] = [
  ['Intro', 4, '#7fdcbb', ['bass']],
  ['Verse', 8, '#ab94f2', ['guitar']],
  ['Chorus', 8, '#f89173', []],
  ['Verse 2', 8, '#ab94f2', []],
  ['Chorus 2', 8, '#f89173', []],
  ['Bridge', 8, '#f4cb68', [], 3],
  ['Final chorus', 8, '#f89173', []],
  ['Outro', 4, '#74cfea', ['drums']],
]
export const fullBars = shape.reduce((n, s) => n + s[1], 0)
export const songEnd = (p: Project) =>
  Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))

export function chordChoices(p: Project) {
  const own = songChords(p)
  const heard = own.length ? [] : heardChords(p, 0, Math.min(songEnd(p), meter(p).start(64)))
  const list: { id: string; name: string; chords: string }[] = []
  if (own.length)
    list.push({
      id: 'track',
      name: 'Your chord track',
      chords: describe(own.slice(0, 8), p.key),
    })
  else if (heard.length >= 2)
    list.push({
      id: 'heard',
      name: 'Chords in your song',
      chords: describe(heard.slice(0, 8), p.key),
    })
  if (!own.length)
    for (const name of progressions)
      list.push({
        id: name,
        name,
        chords: describe(suggested(p.key, name), p.key),
      })
  return list
}
/** Loop some chords to fill a stretch of time. */
function fill(source: Chord[], from: number, to: number): Chord[] {
  const a = source[0].beat,
    span = chordEnd(source.at(-1)!) - a,
    list: Chord[] = []
  for (let at = from; at < to - 1e-6 && list.length < 2000; at += span)
    list.push(...rangeChords(source, a, a + Math.min(span, to - at), at - a, true))
  return list
}
function written(p: Project, name: string, fromBar: number, bars: number): Chord[] {
  const grid = meter(p),
    symbols = suggested(p.key, name)
  return Array.from({ length: bars }, (_, i) => {
    const beat = grid.start(fromBar + i)
    return {
      ...symbols[i % symbols.length],
      id: uid(),
      beat,
      duration: grid.start(fromBar + i + 1) - beat,
    }
  })
}

/** Put a band in the song, with the chords, tempo and sections it needs. */
export function addPlayers(input: Project, ask: Request) {
  const cast = roles.filter((r) => ask.play[r])
  if (!cast.length) throw Error('Choose at least one player.')
  if (input.tracks.length + cast.length > 128) throw Error('A project can have up to 128 tracks.')
  let p: Project = ask.bpm ? { ...input, bpm: ask.bpm } : input
  const grid = meter(p),
    end = songEnd(p)
  const first = ask.length === 'song' || ask.length === 'full' ? 0 : grid.bar(ask.start + 1e-6)
  const count =
    ask.length === 'full'
      ? fullBars
      : ask.length === 'song'
        ? Math.max(
            4,
            grid.bar(grid.ceil(Math.max(end, songChords(p).length ? chordEnd(songChords(p).at(-1)!) : 0))),
          )
        : ask.length
  const from = grid.start(first),
    to = grid.start(first + count)
  if (to > 32768) throw Error('Choose an earlier position.')

  // Chords
  const own = songChords(p)
  let chords = own
  if (own.length) {
    const last = grid.ceil(chordEnd(own.at(-1)!))
    if (last < to - 0.01) chords = [...own, ...fill(own, last, to)]
  } else if (ask.chords === 'heard') {
    chords = heardChords(p, 0, Math.max(end, to))
    const last = chords.length ? grid.ceil(chordEnd(chords.at(-1)!)) : 0
    if (chords.length && last < to - 0.01) chords = [...chords, ...fill(chords, last, to)]
  }
  if (!chords.length) {
    const name = progressions.find((n) => n === ask.chords) || 'Hook'
    if (ask.length === 'full') {
      let bar = 0
      for (const [title, bars] of shape) {
        // The bridge goes somewhere else, which makes the last chorus feel like coming home.
        const use = title === 'Bridge' ? (name === 'Lift' ? 'Falling' : 'Lift') : name
        chords = [...chords, ...written(p, use, bar, bars)]
        bar += bars
      }
    } else chords = written(p, name, first, count)
  }
  p = { ...p, chords: replaceChords([], chords) }

  // Sections
  type Stretch = {
    from: number
    to: number
    name: string
    without: Role[]
    groove?: number
  }
  let parts: Stretch[] = [{ from, to, name: '', without: [] }]
  if (ask.length === 'full') {
    const markers: Marker[] = []
    parts = []
    let bar = 0
    for (const [name, bars, color, without, groove] of shape) {
      const beat = grid.start(bar)
      markers.push({ id: uid(), beat, name, color })
      bar += bars
      // A small group shouldn't thin out any further.
      parts.push({
        from: beat,
        to: grid.start(bar),
        name,
        without: cast.length > 2 ? without : [],
        groove,
      })
    }
    p = { ...p, markers }
  }
  const added = cast.map((role, i) => {
    const player = newPlayer(role, ask.play[role]!)
    const track = playerTrack(role, input.tracks.length + i, player.style)
    track.clips = parts
      .filter((s) => !s.without.includes(role))
      .map((s): Clip => ({
        id: uid(),
        name: styleOf(player).name + (s.name ? ' · ' + s.name : ''),
        start: s.from,
        duration: s.to - s.from,
        notes: [],
        player: { ...player, groove: s.groove ?? player.groove },
      }))
    return track
  })
  // An untouched starter track would only be in the way.
  const empty = input.tracks.length === 1 && !input.tracks[0].clips.length
  p = { ...p, tracks: empty ? added : [...p.tracks, ...added] }
  if (empty) p = { ...p, loopStart: from, loopEnd: to }
  return { project: refreshPlayers(p), tracks: added.map((t) => t.id) }
}
