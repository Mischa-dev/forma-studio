// Music in code form. `readSong` turns what the code said into real tracks and
// regions. `songCode` in print.ts goes the other way, from the same starting points.
import { createInstrument, instrumentEntries, presetEntries, searchEntries, type Entry } from '../browse'
import { drumPrograms } from '../percussion'
import { captureTiming } from '../tempoEdits'
import { factory, init } from '../orbit/presets'
import { voices } from '../monk/presets'
import { monkPatch } from '../monk/schema'
import { designSynth, patchSample } from '../sdk/design'
import { colorHexOf } from '../suite/model'
import { duckSettings } from '../routing'
import { defaultPad } from '../drumVoice'
import { defaultMap } from '../samplerVoice'
import { makeTrack } from '../music'
import { makeFx, fxCatalog, type FxType } from '../fx'
import { neutral } from '../performanceMap'
import { newPlayer, styles } from '../players/styles'
import { roles, type Role } from '../players/model'
import { parseChord } from '../chords'
import { projectSchema } from '../validate'
import type { Clip, DrumPad, Instrument, Note, Project, SampleSource, Track } from '../model'
import { digest, type Labels } from './ids'
import { isObject, isRows } from './merge'
import { fillIds, hint, type Problem } from './schema'
import { base64, wavFile, wavPeaks } from './media'

type Obj = Record<string, unknown>
export type Recording = {
  name?: string
  audio: string
  peaks?: number[]
  seconds?: number
  origin?: string
  bpm?: number
}
/** What needs files: looked up in the browser or on the server. */
export interface SongFiles {
  kit(name: string): Promise<{ pads?: DrumPad[]; kitName?: string }>
  sound(name: string): Promise<Recording>
}
export type Made = { value: Obj; labels: Labels; problems: Problem[] }

const synths: Entry[] = [...factory.map((f) => f.preset), init].map((voice) => ({
  id: 'orbit-' + voice.orbit.name,
  name: voice.orbit.name,
  pack: 'Orbit',
  category: 'Synth',
  tags: ['synth', 'orbit'],
  kind: 'Instruments',
  voice,
}))
const singers = voices.map(({ preset, tags }) => ({
  id: 'monk-' + preset.monk.name,
  name: preset.monk.name,
  pack: 'MonkSynth',
  category: 'Voice',
  tags: ['voice', 'choir', 'monk', ...tags],
  kind: 'Instruments' as const,
}))
/** Everything `sound:` can name. */
export const soundEntries: Entry[] = [...instrumentEntries, ...synths, ...singers, ...presetEntries]
const exact = new Map<string, Entry>()
for (const e of soundEntries) if (!exact.has(e.name.toLowerCase())) exact.set(e.name.toLowerCase(), e)

export function findSound(name: string) {
  return exact.get(name.trim().toLowerCase()) ?? searchEntries(soundEntries, name)[0]
}
function soundTrack(entry: Entry): Track {
  const voice = voices.find((v) => 'monk-' + v.preset.monk.name === entry.id)
  if (!voice) return createInstrument(entry, 0)
  const track = makeTrack('lead')
  return { ...track, ...monkPatch(track, voice.preset) }
}
const prune = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}
/** The settings a named sound starts from, before the code changes any. */
export function soundBase(name: string): Track | undefined {
  const entry = findSound(name)
  return entry && prune(structuredClone(soundTrack(entry)))
}
export const instrumentBase = (instrument: Instrument) => prune(makeTrack(instrument))

const palette = ['#c0fa69', '#a898ff', '#ff9e7a', '#6fd3f5', '#f7c95f', '#ff8fbf', '#74e0b0', '#b9c0ff', '#e6a4ff', '#8fd16a']
/** A color of its own for anything that has a name, whatever comes before it. */
export const colorFor = (name: string) => palette[parseInt(digest(name).slice(0, 6), 16) % palette.length]

/** Lay the code's values over a starting point. `null` takes a setting away. */
export function overlay(base: Obj, over: Obj): Obj {
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) continue
    if (v === null) delete out[k]
    else out[k] = isObject(v) && isObject(out[k]) ? overlay(out[k] as Obj, v) : v
  }
  return out
}

export const busBase = { kind: 'group', volume: 1, pan: 0, mute: false, solo: false }
export const folderBase = { volume: 1, mute: false, solo: false }
export const sceneBase = { bars: 4 }
export const bandBase = { type: 'peaking', freq: 1000, gain: 0, q: 0.7071, off: false }
export const seedFor = (name: string) => parseInt(digest(name).slice(0, 5), 16) % 1000000
export const playerBase = (role: Role, style: string | undefined, name: string) =>
  newPlayer(role, style ?? Object.keys(styles[role])[0], seedFor(name))

export async function readSong(
  tree: Obj,
  blobs: Uint8Array[],
  project: Project,
  prefix: string,
  files: SongFiles,
): Promise<Made> {
  const problems: Problem[] = []
  const labels: Labels = new WeakMap()
  const bad = (where: string, message: string) => void problems.push({ where, message })
  const out: Obj = { ...tree }
  const list = (key: string): Obj[] => {
    const v = tree[key]
    if (v === undefined) return []
    if (!Array.isArray(v) || !v.every(isObject)) {
      bad(key, 'must be a list.')
      return []
    }
    return v.map((r) => ({ ...r }))
  }
  const id = (seed: string) => 'c' + digest(prefix + seed).slice(0, 15)
  /** An `id` in the code is only a name for the row, for others to point to. */
  const label = (row: Obj, kind: string) => {
    if (row.id === undefined) return
    labels.set(row, kind + ':' + row.id)
    row.id = id(kind + ':' + row.id)
  }
  const color = (row: Obj, where: string) => {
    if (row.color === undefined) row.color = colorFor(String(row.name))
    else if (typeof row.color === 'string') {
      const hex = colorHexOf(row.color)
      if (hex) row.color = hex
      else bad(where, 'has the color ' + JSON.stringify(row.color) + '. Write it like #ff8800.')
    }
  }
  const fx = (value: unknown, where: string) => {
    if (!Array.isArray(value)) return value
    return value.map((row: Obj) => {
      if (!isObject(row) || !Object.hasOwn(fxCatalog, String(row.type))) {
        const type = isObject(row) ? String(row.type) : String(row)
        bad(where, 'has no effect called ' + JSON.stringify(type) + '.' + hint(type, Object.keys(fxCatalog)))
        return row
      }
      const type = row.type as FxType,
        spec = fxCatalog[type],
        params = (row.params || {}) as Record<string, number>
      for (const [k, v] of Object.entries(params)) {
        const def = Object.hasOwn(spec.params, k) ? spec.params[k] : undefined
        if (!def) bad(where, 'uses ' + type + ' with an unknown setting ' + JSON.stringify(k) + '.' + (hint(k, Object.keys(spec.params)) || ' It has ' + Object.keys(spec.params).join(', ') + '.'))
        else if (typeof v !== 'number' || v < def.min - 1e-6 || v > def.max + 1e-6)
          bad(where, 'sets ' + type + ' ' + k + ' to ' + JSON.stringify(v) + '. It goes from ' + def.min + ' to ' + def.max + (def.unit ? ' ' + def.unit : '') + (def.labels ? ' (' + def.labels.map((l, i) => i + ' ' + l).join(', ') + ')' : '') + '.')
      }
      const { id: _, ...made } = makeFx(type, params, row.mix as number | undefined)
      // Only older songs say false. Their compressors keep the sound they were mixed with.
      if (row.exact === false) delete made.exact
      const { exact: __, ...rest } = row
      return { ...rest, ...made, bypass: row.bypass ?? false }
    })
  }
  const eq = (value: unknown) =>
    Array.isArray(value) ? value.map((b) => (isObject(b) ? { ...bandBase, ...b } : b)) : value
  const pairsOf = (value: unknown) =>
    Array.isArray(value) ? value.map((p) => (Array.isArray(p) ? { beat: p[0], value: p[1] } : p)).sort((a, b) => a.beat - b.beat) : value
  const sounds = new Map<string, Promise<Recording>>()
  const recording = async (value: unknown, where: string): Promise<Recording | undefined> => {
    if (isObject(value) && typeof value.audio === 'string') return value as Recording
    if (isObject(value) && typeof value.wave === 'string') {
      const w = value as { wave: string; rate: number; channels: number; seconds: number; blob: number }
      const pcm = blobs[w.blob]
      return {
        name: w.wave,
        audio: 'data:audio/wav;base64,' + base64(wavFile(pcm, w.rate, w.channels)),
        peaks: wavPeaks(pcm, w.rate, w.channels),
        seconds: w.seconds,
        origin: 'Made with code in Forma',
      }
    }
    if (typeof value === 'string') {
      if (/^(\/|data:)/.test(value)) return { audio: value }
      if (!sounds.has(value)) sounds.set(value, files.sound(value))
      try {
        return await sounds.get(value)
      } catch (e) {
        bad(where, (e as Error).message)
      }
    } else bad(where, 'needs a sound: a name from the sound library, wave(…) or held(…).')
  }
  /** A one-shot for a sampler or a pad. */
  const sampleOf = async (value: unknown, where: string): Promise<unknown> => {
    const plain = isObject(value) && 'audio' in value && 'length' in value ? value : undefined
    const from = plain ? plain.audio : value
    const r = await recording(from, where)
    if (!r) return value
    return {
      name: r.name || 'Sample',
      offset: 0,
      length: Math.min(30, r.seconds || 1),
      peaks: r.peaks?.length ? r.peaks : [0],
      ...(r.origin ? { origin: r.origin } : {}),
      ...plain,
      audio: r.audio,
    } satisfies SampleSource
  }

  // ------------------------------------------------------------- Timing
  const songName = tree.name
  if (songName !== undefined) out.name = String(songName)
  const time = {
    bpm: (tree.bpm as number) ?? project.bpm,
    tempos: (Array.isArray(tree.tempos) ? tree.tempos.map((t, i) => ({ id: 't' + i, ...t })) : tree.bpm === undefined ? project.tempos : undefined) as Project['tempos'],
    beats: project.beats,
  }
  if (tree.chords !== undefined)
    out.chords = list('chords').map((c) => {
      const { chord, ...row } = c
      if (typeof chord !== 'string') return row
      const symbol = parseChord(chord, String(tree.key ?? project.key))
      if (!symbol) bad('chords', 'has ' + JSON.stringify(chord) + ', which isn’t a chord Forma knows. Try Am7, F#maj7 or C/E.')
      return { ...row, ...symbol }
    })
  for (const key of ['tempos', 'meters'] as const) if (tree[key] !== undefined) out[key] = list(key)
  if (tree.markers !== undefined)
    out.markers = list('markers').map((m) => (color(m, 'marker “' + m.name + '”'), m))
  if (tree.eq !== undefined) out.eq = eq(tree.eq)
  if (tree.fx !== undefined) out.fx = fx(tree.fx, 'the master')

  // ------------------------------------------------- Mixer and timeline rows
  const buses = list('buses').map((b) => {
    const where = 'bus “' + b.name + '”'
    label(b, 'buses')
    color(b, where)
    return Object.assign(b, { ...busBase, ...b, ...(b.eq ? { eq: eq(b.eq) } : {}), ...(b.fx ? { fx: fx(b.fx, where) } : {}) })
  })
  const folders = list('folders').map((f) => {
    label(f, 'folders')
    color(f, 'folder “' + f.name + '”')
    return Object.assign(f, { ...folderBase, ...f })
  })
  const scenes = list('scenes').map((s) => {
    label(s, 'scenes')
    color(s, 'scene “' + s.name + '”')
    return Object.assign(s, { ...sceneBase, ...s })
  })

  const readClip = async (c: Obj, t: Obj): Promise<Obj> => {
    const where = 'track “' + t.name + '” › clip “' + c.name + '”'
    label(c, 'clips')
    if (c.audio !== undefined && c.audio !== null) {
      const r = await recording(c.audio, where)
      if (r) {
        c.audio = r.audio
        if (r.peaks && c.peaks === undefined) c.peaks = r.peaks
        if (r.origin && c.origin === undefined) c.origin = r.origin
        if (r.bpm && c.sourceBpm === undefined) {
          c.sourceBpm = r.bpm
          if (r.seconds && c.duration === undefined) {
            const beats = (r.seconds * r.bpm) / 60
            // Encoders leave a little silence at the end of a loop.
            c.duration = Math.abs(beats - Math.round(beats)) < 0.1 ? Math.max(1, Math.round(beats)) : beats
          }
        } else if (r.seconds) {
          const { duration, ...captured } = captureTiming(time, Number(c.start) || 0, r.seconds)
          if (c.sourceBpm === undefined) Object.assign(c, captured)
          c.duration ??= duration
        }
      }
      c.duration ??= 4
    }
    if (isObject(c.player)) {
      const role = c.player.role as Role
      if (!roles.includes(role)) bad(where, 'needs a player: ' + roles.join(', ') + '.')
      else {
        const style = c.player.style as string | undefined
        if (style !== undefined && !Object.hasOwn(styles[role], style))
          bad(where, 'has no style called ' + JSON.stringify(style) + '. ' + role + ' can play ' + Object.keys(styles[role]).join(', ') + '.')
        c.player = overlay({ ...playerBase(role, style, String(t.name) + c.name) }, c.player)
      }
    }
    for (const key of ['notes', 'head'] as const) {
      const notes = c[key]
      if (!Array.isArray(notes) || isRows(notes) && notes.length) continue
      const made: Note[] = []
      for (const n of notes) {
        const [pitch, start, duration, velocity] = n as number[]
        if (pitch < 0 || pitch > 127 || !(duration > 0) || start < 0) {
          bad(where, 'has the note ' + JSON.stringify(n) + '. Pitches go from 0 to 127, starts can’t be negative and lengths must be above 0.')
          break
        }
        made.push({ id: 'n' + made.length, pitch: Math.round(pitch), start, duration, velocity: Math.min(1, Math.max(0, velocity)) })
      }
      c[key] = made
    }
    c.notes ??= []
    if (Array.isArray(c.repair)) c.repair = c.repair.map((r) => ({ channel: 'Stereo', low: 0, high: 20000, amount: 0, sensitivity: 0, edge: 0, ...r }))
    if (isObject(c.tuning)) c.tuning = { enabled: true, root: 0, scale: 'chromatic', strength: 1, speed: 25, ...c.tuning }
    return c
  }

  const readTrack = async (t: Obj): Promise<Obj> => {
    const { sound, kit, synth, clips, ...row } = t
    const where = 'track “' + row.name + '”'
    const parts = (Array.isArray(clips) ? clips : []).map((c) => ({ ...c }) as Obj)
    let base: Track | undefined
    if (sound !== undefined) {
      base = soundBase(String(sound))
      if (!base)
        bad(where, 'asks for the sound ' + JSON.stringify(sound) + ', which Forma doesn’t have.' + hint(String(sound), exact.keys()))
    }
    const player = parts.find((c) => isObject(c.player))?.player as { role: Role; style?: string } | undefined
    const only = row.instrument as Instrument | undefined
    let kitName = kit as string | undefined
    if (!base && !kitName && !only && !synth && !row.program && player && roles.includes(player.role)) {
      const voice = playerBase(player.role, player.style && Object.hasOwn(styles[player.role], player.style) ? player.style : undefined, '')
      const wanted = (styles[voice.role] as Record<string, { sound: number | string[] }>)[voice.style].sound
      if (typeof wanted === 'number') base = soundBase(instrumentEntries.find((e) => e.patch === wanted)?.name || '')
      else kitName = wanted.find((k) => drumPrograms.includes(k))
    }
    const audio = parts.length > 0 && parts.every((c) => c.audio)
    base ??= instrumentBase(kitName ? 'drums' : (only ?? (audio ? 'audio' : 'lead')))
    let start: Obj = { ...base }
    if (kitName !== undefined)
      try {
        start = prune({ ...start, ...(await files.kit(kitName)) })
      } catch (e) {
        bad(where, 'asks for the drum kit ' + JSON.stringify(kitName) + '. ' + (e as Error).message)
      }
    if (synth !== undefined)
      try {
        start = prune({ ...start, ...designSynth(start as unknown as Track, synth as Parameters<typeof designSynth>[1]) })
      } catch (e) {
        const issue = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues?.[0]
        bad(where, 'has a synth setting Forma can’t use: ' + (issue ? issue.path.join('.') + ' ' + issue.message : (e as Error).message))
      }
    const { pads, sampler, zones, fx: chain, eq: bands, automation, curves, midiFx, mapping, duck, sends, ...rest } = row
    if (rest.color === undefined) delete start.color
    start.clips = []
    const next = overlay(start, { ...rest, name: row.name })
    color(next, where)
    if (sampler) {
      const sample = await sampleOf(sampler, where)
      // A bare recording turns the track into a sampler. One with its own length is already set up.
      if (isObject(sampler) && 'length' in sampler) next.sampler = sample
      else if (isObject(sample) && 'audio' in sample)
        try {
          Object.assign(next, overlay({ ...next, ...patchSample(next as unknown as Track, sample as unknown as SampleSource, { id: 'x' }) }, rest))
          prune(next)
        } catch (e) {
          bad(where, (e as Error).message)
        }
    }
    if (mapping) next.mapping = overlay((next.mapping as Obj) || { ...defaultMap() }, mapping as Obj)
    if (Array.isArray(zones))
      next.zones = await Promise.all(
        zones.map(async (z) => ({ root: 60, low: 0, high: 127, soft: 1, hard: 127, articulation: 'Normal', level: 1, ...z, sample: await sampleOf(z.sample, where) })),
      )
    if (pads) {
      const rows = new Map(((next.pads as DrumPad[]) || []).map((p) => [p.id, p as unknown as Obj]))
      const wanted = Array.isArray(pads) ? pads.map((p) => [String(p.id), p]) : Object.entries(pads)
      for (const [key, pad] of wanted as [string, Obj | null][]) {
        if (pad === null) rows.delete(key)
        else {
          const made = overlay(rows.get(key) || { ...defaultPad(Number(key)) }, { ...pad, id: key, sample: undefined })
          if (pad.sample !== undefined) made.sample = await sampleOf(pad.sample, where + ' › pad ' + key)
          rows.set(key, made)
        }
      }
      next.pads = [...rows.values()].sort((a, b) => Number(a.id) - Number(b.id))
    }
    if (chain) next.fx = fx(chain, where)
    if (bands) next.eq = eq(bands)
    if (automation) next.automation = pairsOf(automation)
    if (isObject(curves)) next.curves = Object.fromEntries(Object.entries(curves).map(([k, v]) => [k, pairsOf(v)]))
    if (midiFx) next.midiFx = { ...neutral, enabled: true, ...(midiFx as Obj) }
    if (duck) next.duck = { ...duckSettings(''), ...(typeof duck === 'string' ? { source: duck } : (duck as Obj)) }
    if (Array.isArray(sends)) next.sends = sends.map((s) => ({ pre: false, level: 0.3, ...s }))
    for (const [k, v] of Object.entries({ pads, sampler, zones, fx: chain, eq: bands, automation, curves, midiFx, mapping, duck, sends }))
      if (v === null) delete next[k]
    const orbit = next.orbit as Obj | undefined
    if (Array.isArray(orbit?.mods)) next.orbit = { ...orbit, mods: orbit.mods.map((m, i) => ({ id: 'r' + i, off: false, ...m })) }
    if (row.id !== undefined) {
      next.id = row.id
      label(next, 'tracks')
    } else delete next.id
    next.clips = []
    for (const c of parts) (next.clips as Obj[]).push(await readClip(c, next))
    return next
  }
  const tracks: Obj[] = []
  for (const t of list('tracks')) tracks.push(await readTrack(t))

  for (const [key, rows] of Object.entries({ buses, folders, scenes, tracks }))
    if (tree[key] !== undefined || rows.length) out[key] = rows
  fillIds(projectSchema, out, id)

  // ---------------------------------- Names that point to other rows
  const find = (rows: Obj[], kind: 'buses' | 'folders' | 'tracks' | 'scenes', want: unknown, where: string, what: string) => {
    const all = (project[kind] || []) as unknown as Obj[]
    const row =
      rows.find((r) => labels.get(r) === kind + ':' + want) ??
      rows.find((r) => r.id === want) ??
      rows.find((r) => r.name === want) ??
      all.find((r) => r.id === want) ??
      all.find((r) => r.name === want)
    if (!row) bad(where, 'points to the ' + what + ' ' + JSON.stringify(want) + ', which isn’t there.' + hint(String(want), [...rows, ...all].map((r) => String(r.name))))
    return row
  }
  for (const f of folders) if (f.bus) f.bus = find(buses, 'buses', f.bus, 'folder “' + f.name + '”', 'bus')?.id ?? f.bus
  for (const t of tracks) {
    const where = 'track “' + t.name + '”'
    if (t.output) {
      const bus = find(buses, 'buses', t.output, where, 'bus')
      if (bus?.kind === 'aux') bad(where, 'has the return ' + JSON.stringify(bus.name) + ' as its output. Use a bus of kind "group", or a send.')
      t.output = bus?.id
    }
    if (t.folder) t.folder = find(folders, 'folders', t.folder, where, 'folder')?.id
    if (isObject(t.duck)) t.duck.source = find(tracks, 'tracks', t.duck.source, where, 'track')?.id
    for (const s of (t.sends as Obj[]) || []) {
      const bus = find(buses, 'buses', s.id, where, 'bus')
      if (bus && bus.kind !== 'aux') bad(where, 'sends to ' + JSON.stringify(bus.name) + '. A send needs a bus with kind: "aux".')
      if (bus) s.id = bus.id
    }
  }
  for (const s of scenes) {
    const where = 'scene “' + s.name + '”'
    if (s.target) s.target = find(scenes, 'scenes', s.target, where, 'scene')?.id
    const slots = isObject(s.slots)
      ? Object.entries(s.slots).map(([track, v]) => ({ track, ...(v === 'hold' ? { mode: 'hold' } : typeof v === 'string' ? { clip: v } : (v as Obj)) }))
      : ((s.slots as Obj[]) ?? [])
    s.slots = slots.map(({ track, ...slot }: Obj) => {
      const t = find(tracks, 'tracks', track ?? slot.id, where, 'track')
      const row: Obj = { ...slot, id: t?.id ?? slot.id }
      if (slot.clip) {
        const c = ((t?.clips as Obj[]) || []).find((c) => labels.get(c) === 'clips:' + slot.clip || c.id === slot.clip) ?? ((t?.clips as Obj[]) || []).find((c) => c.name === slot.clip)
        if (!c) bad(where, 'plays ' + JSON.stringify(slot.clip) + ' on ' + JSON.stringify(track ?? slot.id) + ', which has no clip with that name.')
        row.clip = c?.id
      }
      return row
    })
  }
  return { value: out, labels, problems }
}
