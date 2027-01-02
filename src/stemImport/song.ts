import { clamp, uid, type Clip, type Project, type Track } from '../model'
import { meter } from '../conductor'
import { asDataUrl } from '../media'
import { makeTrack } from '../music'
import { songLimits } from '../songLimits'
import { ROOM_AUDIO_LIMIT } from '../syncPacket'
import { captureTiming } from '../tempoEdits'
import { LOCAL_LIMIT } from '../validate'
import type { Read } from './read'

/** Faders start below the top, so any part can still be turned up. The clip makes up the rest. */
const fader = 0.8
/** Audio clips play at this level (`sample` in audio.ts). */
const clipLevel = 0.8
/** The filter on a track lets everything through from here up. */
export const openFilter = 24000

export type Part = Read & { name: string; reference?: boolean }
export type Timing = Pick<Project, 'bpm' | 'key'> &
  Partial<Pick<Project, 'beats' | 'beatUnit' | 'tempos' | 'meters'>>

/** Encoded size, which is what every limit counts. */
export const stored = (bytes: number) => Math.ceil(bytes / 3) * 4 + 32
/** Room left for recordings, in encoded bytes. A song on a server holds far less than one on a device. */
export const roomLeft = (p: Project | undefined, shared: boolean) =>
  Math.max(0, (shared ? ROOM_AUDIO_LIMIT : LOCAL_LIMIT) * 0.96 - soundSize(p))
/** Room left for takes without loss. Past this they become smaller copies, which
 *  leaves most of the song for the many takes still to come. */
export const wholeTakes = (p: Project) => Math.max(0, LOCAL_LIMIT * 0.4 - soundSize(p))
function soundSize(p?: Project) {
  const used = new Set<string>()
  const add = (s?: { audio?: string }) => s?.audio?.startsWith('data:') && used.add(s.audio)
  for (const t of p?.tracks || []) {
    t.clips.forEach(add)
    add(t.sampler)
    t.zones?.forEach((z) => add(z.sample))
    t.pads?.forEach((d) => add(d.sample))
  }
  return [...used].reduce((n, a) => n + a.length, 0)
}

/** A part with its sound ready to store. Everything after this happens at once, so a song
 *  that someone else is editing can't change in between. */
export type Packed = Part & { audio: string }
export async function pack(parts: Part[]): Promise<Packed[]> {
  const out: Packed[] = []
  for (const part of parts) out.push({ ...part, audio: await asDataUrl(part.file) })
  return out
}
function stemTrack(part: Packed, index: number, p: Timing): Track {
  const clip: Clip = {
    id: uid(),
    name: part.name,
    ...captureTiming(p, 0, part.seconds),
    start: 0,
    notes: [],
    peaks: part.peaks,
    gain: clamp(part.gain / (fader * clipLevel), 0, 4),
    audio: part.audio,
  }
  return {
    ...makeTrack('audio', index),
    name: part.name,
    volume: fader,
    cutoff: openFilter,
    mute: !!part.reference,
    clips: [clip],
  }
}

/** A song whose tracks add up to exactly what was downloaded. */
export function stemSong(name: string, parts: Packed[], midi: Track[], time: Timing): Project {
  const tracks: Track[] = []
  for (const part of parts) tracks.push(stemTrack(part, tracks.length, time))
  const song: Project = {
    ...time,
    name,
    beats: time.beats ?? 4,
    tracks: [...tracks, ...notes(midi, tracks)],
    master: 1,
    // The usual master adds glue and warmth, and these sounds were already mixed.
    masterMode: 'clean',
    loopStart: 0,
    loopEnd: 16,
  }
  const end = Math.max(...song.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)), 1)
  return { ...song, loopEnd: Math.min(32768, meter(song).ceil(end)) }
}
/** Notes repeat what the stems already play, so they arrive silent. */
const notes = (midi: Track[], stems: Track[]) =>
  midi.map((t, i) => ({
    ...t,
    color: makeTrack('audio', stems.length + i).color,
    mute: stems.length > 0 || t.mute,
  }))

/** The same tracks beside what a song already has, at the song's own speed. */
export function addStems(p: Project, parts: Packed[], midi: Track[]): Project {
  const tracks: Track[] = []
  for (const part of parts) tracks.push(stemTrack(part, p.tracks.length + tracks.length, p))
  const all = [...p.tracks, ...tracks, ...notes(midi, tracks)]
  if (all.length > songLimits.tracks) throw Error('A song can have up to 128 tracks. Choose fewer stems.')
  return { ...p, tracks: all }
}
/** A song nobody has put anything in yet. */
export const untouched = (p: Project) =>
  p.tracks.every((t) => !t.clips.length && !t.automation?.length && !t.curves && !t.sampler && !t.fx?.length) &&
  !p.fx?.length &&
  !p.picture

/** A whole number if the speed is that close to one, since nearly every song is made at one. */
export const roundSpeed = (bpm: number, seconds: number) => {
  const whole = Math.round(bpm)
  // By the end of the song the two may be this many seconds apart.
  return seconds * Math.abs(bpm / whole - 1) < 0.15 ? whole : +bpm.toFixed(2)
}
