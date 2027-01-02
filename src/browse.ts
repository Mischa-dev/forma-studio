import { meter, timing } from './conductor'
import { captureTiming } from './tempoEdits'
import { catalog } from './instruments'
import { firstStudio, naturalSound, studioPatch } from './studioPatches'
import { loops, presets, loopTrack, presetTrack, type Loop, type Preset } from './packs'
import { fetchSound, type Sound } from './soundSources'
import { blank, makeTrack, makePattern } from './music'
import { uid, type Project, type Track, type Clip } from './model'
import { AudioEngine } from './audio'
import { importAudio } from './media'
import { makeSampler } from './samplerVoice'
import { synthPatch, type Preset as Voice } from './orbit/schema'
import type { Studio } from './studio'

export interface Entry {
  id: string
  name: string
  pack: string
  category: string
  tags: string[]
  kind: 'Loops' | 'Samples' | 'Instruments'
  bpm?: number
  key?: string
  patch?: number
  voice?: Voice
  preset?: Preset
  phrase?: Loop
  sample?: Sound
  local?: File
}
export const studioPack = 'Studio Instruments'
// The recorded instruments come first. The General MIDI bank fills in everything else.
export const instrumentEntries: Entry[] = [
  ...catalog.slice(firstStudio),
  ...catalog.slice(0, firstStudio),
].map((p) => {
  const studio = studioPatch(p.program)
  return {
    kind: 'Instruments',
    id: (studio ? 'studio-' : 'fluid-') + p.program,
    name: p.name,
    category: p.family,
    pack: studio ? studioPack : 'FluidR3 GM',
    patch: p.program,
    tags: [p.family, p.instrument, 'sampled', ...(studio ? ['recorded', ...studio.tags] : ['gm'])],
  }
})
export const presetEntries: Entry[] = presets.map((p) => ({ ...p, preset: p, kind: 'Instruments' }))
export const loopEntries: Entry[] = loops.map((l) => ({ ...l, phrase: l, kind: 'Loops' }))
export function sampleEntry(sound: Sound): Entry {
  return { ...sound, kind: sound.kind === 'loop' ? 'Loops' : 'Samples', sample: sound }
}
export function localEntry(file: File): Entry {
  const name = file.name.replace(/\.[^.]+$/, '')
  const bpm = Number(name.match(/(\d{2,3})[ _-]?bpm/i)?.[1] || 0)
  return {
    kind: bpm ? 'Loops' : 'Samples',
    id: 'local-' + file.name + file.size + file.lastModified,
    pack: 'My files',
    name,
    category: 'Audio',
    tags: ['imported'],
    bpm: bpm >= 20 && bpm <= 400 ? bpm : undefined,
    local: file,
  }
}
const clean = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]/g, ' ')
    .replace(/\b(hyper pop|hip hop|lo fi)\b/g, (x) => x.replace(' ', ''))
    .trim()
const index = new WeakMap<Entry, string>()
function described(entry: Entry) {
  let record = index.get(entry)
  if (!record) {
    record = clean(
      [entry.name, entry.kind, entry.pack, entry.category, ...entry.tags, entry.bpm || '', entry.key || ''].join(' '),
    )
    index.set(entry, record)
  }
  return record
}
export function searchEntries(entries: Entry[], q: string) {
  const text = clean(q)
  if (!text) return entries
  const words = text
    .replace(/\b(loops|samples|beats|guitars|kicks|snares|instruments|pianos|hats)\b/g, (word) =>
      word.slice(0, -1),
    )
    .split(/\s+/)
  return entries
    .flatMap((entry) => {
      const record = described(entry)
      if (!words.every((w) => record.includes(w))) return []
      const name = clean(entry.name)
      const score =
        name === text
          ? 5
          : name.startsWith(text)
            ? 4
            : name.includes(text)
              ? 3
              : words.some((w) => name.includes(w))
                ? 2
                : record.includes(text)
                  ? 1
                  : 0
      return [{ entry, score }]
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.entry)
}

/** Words that say nothing about a sound. */
const filler = new Set(
  'a an and the of for with in on to my me some something any that like sound sounds song songs music type style really very'.split(' '),
)
/** What people call a feeling or a thing, and the words the library uses for it. */
const alike = new Map(Object.entries({
  sad: 'minor mellow ballad gentle slow',
  happy: 'sunny upbeat bright major',
  cheerful: 'sunny upbeat bright major',
  scary: 'dark horror drone dramatic',
  spooky: 'dark horror drone dramatic',
  creepy: 'dark horror drone dramatic',
  evil: 'dark heavy aggressive',
  chill: 'lofi mellow dreamy smooth',
  relaxing: 'meditative ambient mellow gentle',
  relaxed: 'mellow lofi smooth gentle',
  calm: 'meditative ambient mellow gentle',
  sleepy: 'lullaby gentle ambient',
  peaceful: 'meditative ambient gentle',
  epic: 'cinematic trailer orchestral anthem',
  dramatic: 'cinematic trailer orchestral',
  movie: 'cinematic film soundtrack',
  romantic: 'smooth soul ballad gentle',
  love: 'smooth soul ballad gentle',
  angry: 'aggressive distorted heavy',
  party: 'dance club festival',
  summer: 'tropical sunny beach',
  beach: 'tropical',
  christmas: 'bells sleigh glockenspiel',
  magical: 'bell glass shimmering dreamy',
  church: 'organ choir gospel',
  rap: 'trap hiphop drill',
  hiphop: 'trap boom',
  game: 'videogame 8bit chiptune arcade',
  space: 'sci ambient cosmic',
  rain: 'shaker water',
  ocean: 'water underwater wave',
  sea: 'water underwater wave',
  water: 'underwater rain',
  nature: 'organic rain water',
  storm: 'thunder rain',
  clap: 'claps',
  clapping: 'clap',
  singing: 'vocal voice choir',
  singer: 'vocal voice choir',
  people: 'vocal voice chant',
  beat: 'groove drums',
  keyboard: 'piano keys synth',
  ukulele: 'nylon strumstick',
  old: 'vintage retro classic',
  robot: 'robotic electro vocoder',
  soft: 'gentle mellow',
  loud: 'heavy distorted aggressive',
}))
/** Search the way people ask for things, such as "sad guitar". `near` means nothing fits every word, so these are the closest. */
export function findSounds(entries: Entry[], q: string): { list: Entry[]; near: boolean } {
  const all = clean(q).split(/\s+/).filter(Boolean)
  if (!all.length) return { list: entries, near: false }
  const some = all.filter((w) => !filler.has(w)),
    words = some.length ? some : all
  // "trumpets" finds a trumpet, and "brass" stays as it is.
  const single = (w: string) => (w.length > 3 && /[^su]s$/.test(w) ? w.slice(0, -1) : w)
  const spaced = (text: string) => ' ' + text.replace(/[^a-z0-9#&]+/g, ' ') + ' '
  const starts = (text: string, word: string) => text.includes(' ' + word)
  const scored = entries.map((entry) => {
    const text = spaced(described(entry)),
      name = spaced(clean(entry.name))
    const found = new Set<string>()
    let score = name.trim() === words.join(' ') ? 20 : 0
    for (const typed of words) {
      const word = single(typed)
      // Half of all music is in a minor key, so that alone says less about the mood than the other words do.
      const other = (alike.get(typed) ?? alike.get(word) ?? '')
        .split(' ')
        .reduce((n, o) => n + (text.includes(' ' + o + ' ') ? (o === 'minor' || o === 'major' ? 0.5 : 1) : 0), 0)
      const points = starts(name, word)
        ? 8
        : starts(text, word)
          ? 6
          : other
            ? 2 + Math.min(3, other)
            : word.length > 2 && text.includes(word)
              ? 1
              : 0
      if (points) found.add(typed)
      score += points
    }
    return { entry, found, score }
  })
  const most = scored.reduce((n, x) => Math.max(n, x.found.size), 0)
  if (most && most < words.length) {
    // The rarest word says most about what was wanted: a banjo, in "banjo solo".
    const count = (w: string) => scored.filter((x) => x.found.has(w)).length
    const rare = new Map(words.map((w) => [w, 10 / (count(w) || 1)]))
    for (const x of scored) for (const w of x.found) x.score += rare.get(w)!
  }
  const list = !most
    ? []
    : scored
        .filter((x) => x.found.size === most)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.entry)
  return { list, near: !!most && most < words.length }
}

export function createInstrument(entry: Entry, index: number) {
  if (entry.voice) {
    const track = makeTrack('lead', index)
    return { ...track, ...synthPatch(track, structuredClone(entry.voice)), name: entry.voice.orbit.name }
  }
  if (entry.preset) return presetTrack(entry.preset, index)
  const patch = catalog[entry.patch!]
  if (!patch) throw new Error('Choose an instrument.')
  return {
    ...makeTrack(patch.instrument, index),
    name: patch.name,
    program: patch.program,
    ...naturalSound(patch.program),
  }
}
export function pitchDistance(start: string, goal: string) {
  const pc = (key: string) => {
    const m = /^([a-g])([#b]?)/i.exec(key)
    if (!m) return null
    return (
      [9, 11, 0, 2, 4, 5, 7][m[1].toUpperCase().charCodeAt(0) - 65] +
      (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)
    )
  }
  const a = pc(start),
    b = pc(goal)
  return a == null || b == null ? 0 : ((b - a + 18) % 12) - 6
}

const audioClips = new WeakMap<Entry, Clip>()
export async function buildTrack(e: Entry, p: Project, start: number, sync: boolean): Promise<Track> {
  if (e.kind === 'Instruments') return createInstrument(e, p.tracks.length)
  if (e.phrase) return loopTrack(e.phrase, sync ? p : { ...p, key: e.phrase.key }, start)
  let c = audioClips.get(e)
  if (!c) {
    const blob = e.local || (await fetchSound(e.sample!))
    c = await importAudio(blob, e.name, e.bpm || 120, 0)
    if (e.sample)
      c.origin = [e.sample.pack, e.sample.credit, e.sample.license, e.sample.source]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 2048)
    if (blob.size <= 2 * 1024 * 1024) audioClips.set(e, c)
  }
  const locked = !!e.bpm && sync
  const clip: Clip = {
    ...c,
    id: uid(),
    start,
    ...(!locked ? captureTiming(p, start, (c.duration * 60) / c.sourceBpm!) : {}),
    pitch: e.key && sync ? pitchDistance(e.key, p.key) : 0,
  }
  return { ...makeTrack('audio', p.tracks.length), name: clip.name, clips: [clip] }
}
let preview: AudioEngine | undefined
let serial = 0
let timer = 0
export function hush() {
  serial++
  clearTimeout(timer)
  preview?.stop()
}
export async function listen(entry: Entry, p: Project, sync: boolean, done: () => void) {
  hush()
  preview ??= new AudioEngine()
  const request = serial
  const song = {
    ...blank(),
    master: 0.65,
    key: sync ? p.key : entry.key || p.key,
    bpm: sync ? p.bpm : entry.bpm || 120,
    beats: p.beats,
    beatUnit: p.beatUnit,
    meters: sync ? p.meters : undefined,
    tempos: sync ? p.tempos : undefined,
    tracks: [] as Track[],
  }
  // Resume the audio context on the initiating click, before any fetch.
  const unlock = preview.ready(song)
  const track = await buildTrack(entry, song, 0, sync)
  if (!track.clips.length) {
    const demo = makePattern(track, song, 0, 1)
    const pitch = /bass/i.test(entry.category) ? 36 : 60
    if (track.instrument !== 'drums') {
      demo.notes = [0, 7, 12, 7].map((step, i) => ({
        id: uid(),
        pitch: pitch + step,
        velocity: 0.8,
        start: i * 0.75,
        duration: 0.6,
      }))
      demo.duration = 3.1
    }
    track.clips = [demo]
  }
  if (request !== serial) return
  song.tracks = [track]
  await unlock
  await preview.ready(song)
  if (request !== serial) return
  preview.play(song, 0, false, false)
  timer = window.setTimeout(
    () => {
      if (request === serial) {
        hush()
        done()
      }
    },
    Math.min(20000, timing(song).seconds(track.clips[0].duration) * 1000 + 180),
  )
}
export type InsertMode = 'new' | 'replace' | 'sampler' | 'lane'
export async function insert(
  s: Studio,
  e: Entry,
  sync: boolean,
  mode: InsertMode = 'new',
  start?: number,
  lane?: Track,
) {
  const p = s.current.current
  const t = lane || s.track
  const pos = start ?? meter(p).floor(s.beat())
  const track = await buildTrack(e, p, pos, sync)
  if (s.current.current !== p) throw new Error('Your arrangement changed. Add the sound again.')
  if (e.kind === 'Instruments') {
    if (mode === 'replace' && s.track.instrument === 'audio')
      throw new Error('Select a MIDI track or add a new track.')
    if (mode === 'lane' && lane && lane.instrument !== 'audio') {
      const { id, volume, mute, solo, color, pan, clips } = lane
      s.modTrack(lane, {
        ...track,
        id,
        volume,
        mute,
        solo,
        color,
        pan,
        clips,
        orbit: track.orbit,
        monk: track.monk,
        plugin: undefined,
        macroX: track.macroX,
        macroY: track.macroY,
        program: track.program,
        sampler: undefined,
        zones: undefined,
        articulation: undefined,
        pads: undefined,
        kitName: undefined,
        mapping: undefined,
      })
      s.choose(lane, clips[0])
      s.openPanel('Instrument')
    } else s.adopt(track, 'Instrument', mode === 'replace')
    return
  }
  const clip = track.clips[0]
  if (mode === 'sampler' && clip.audio) {
    s.adopt(makeSampler(clip, p.bpm, p.tracks.length), 'Sampler')
    return
  }
  const panel = clip.audio ? 'Audio' : 'Piano Roll'
  if (mode === 'lane' || mode === 'replace') {
    const fits =
      (t.instrument === 'audio') === !!clip.audio &&
      (clip.audio || (track.instrument === 'drums') === (t.instrument === 'drums'))
    const clear = t.clips.every((c) => c.start + c.duration <= pos || c.start >= pos + clip.duration)
    if (fits && clear) {
      s.modTrack(t, { clips: [...t.clips, clip] })
      s.choose(t, clip)
      s.openPanel(panel)
      return
    }
    s.tell('Added a separate track to keep both parts playable.')
  }
  s.adopt(track, panel)
}
