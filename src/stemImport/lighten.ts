import { asDataUrl } from '../media'
import type { Project } from '../model'
import { ROOM_AUDIO_LIMIT } from '../syncPacket'
import { shrink } from './shrink'
import type { Part } from './song'

/** Sounds below this are left alone. There is little to gain from them. */
const small = 1024 * 1024

/** Every different sound a song carries, wherever it is used. */
export function soundsIn(p: Project) {
  const found = new Map<string, string>()
  const look = (v: unknown, name = 'a sound'): void => {
    if (!v || typeof v !== 'object') return
    const own = (v as { name?: unknown }).name
    const here = typeof own === 'string' && own ? own : name
    for (const [key, x] of Object.entries(v))
      if (key === 'audio' && typeof x === 'string' && x.startsWith('data:')) {
        if (!found.has(x)) found.set(x, here)
      } else look(x, here)
  }
  look(p.tracks)
  return found
}
/** The same song with some sounds swapped for others. Whatever holds none of them stays the same object. */
export function swapSounds<T>(v: T, swaps: Map<string, string>): T {
  if (!v || typeof v !== 'object') return v
  let out: object = v
  for (const [key, x] of Object.entries(v)) {
    const next = key === 'audio' && typeof x === 'string' ? (swaps.get(x) ?? x) : swapSounds(x, swaps)
    if (next === x) continue
    if (out === v) out = Array.isArray(v) ? [...v] : { ...v }
    ;(out as Record<string, unknown>)[key] = next
  }
  return out as T
}
const size = (sounds: Iterable<string>) => [...sounds].reduce((n, a) => n + a.length, 0)
export const fitsServer = (p: Project) => size(soundsIn(p).keys()) <= ROOM_AUDIO_LIMIT * 0.96

/** A song on a server has less room for sound than one on a device. Swap long
 *  recordings for smaller copies, so that one made here still fits there. */
export async function lighten(p: Project, progress: (text: string) => void): Promise<Project> {
  if (fitsServer(p)) return p
  const sounds = soundsIn(p)
  const long = [...sounds].filter(([audio]) => audio.length > small)
  const rest = size(sounds.keys()) - size(long.map(([audio]) => audio))
  const parts: Part[] = []
  for (const [audio, name] of long) {
    progress('Reading ' + name)
    const blob = await (await fetch(audio)).blob()
    const sound = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer())
    parts.push({ name, file: new File([blob], name, { type: blob.type }), seconds: sound.duration } as Part)
  }
  const ready = await shrink(parts, ROOM_AUDIO_LIMIT * 0.96 - rest, progress, new AbortController().signal).catch(() => {
    throw Error('This song has too much sound to share. Remove some recordings, then try again.')
  })
  const swaps = new Map<string, string>()
  for (const [i, part] of ready.entries()) if (part !== parts[i]) swaps.set(long[i][0], await asDataUrl(part.file))
  return { ...p, tracks: swapSounds(p.tracks, swaps) }
}
