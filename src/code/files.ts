// Finds the kits and sounds that code asks for by name, in the browser.
import { hint } from './schema'
import type { Files } from '.'
import type { Recording } from './song'
import { drumPrograms } from '../percussion'
import type { Sound } from '../soundSources'

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** A sound by its id, its exact name, or its pack and name. */
export function pickSound(name: string, bank: Sound[]): Sound {
  const word = plain(name)
  const found =
    bank.find((s) => s.id === name) ??
    bank.find((s) => plain(s.name) === word) ??
    bank.find((s) => plain(s.pack + ' ' + s.name) === word)
  if (found) return found
  const words = word.split(' ')
  const close = bank.filter((s) => {
    const text = plain([s.pack, s.name, s.category, ...s.tags].join(' '))
    return words.every((w) => text.includes(w))
  })
  throw Error(
    'asks for a sound called ' + JSON.stringify(name) + ', which isn’t in the library.' +
      (close.length
        ? ' Close matches: ' + close.slice(0, 6).map((s) => JSON.stringify(s.name)).join(', ') + '.'
        : hint(name, bank.map((s) => s.name)) || ' Search the library for one, or draw it with wave(…).'),
  )
}
export const originOf = (s: Sound) => [s.pack, s.credit, s.license, s.source].filter(Boolean).join(' · ').slice(0, 2048)
export function pickKit(name: string, kits: readonly string[] = drumPrograms) {
  const found = kits.find((k) => plain(k) === plain(name))
  if (!found) throw Error('asks for a drum kit called ' + JSON.stringify(name) + ', which Forma doesn’t have.' + (hint(name, kits) || ' Choose one of ' + kits.slice(0, 10).join(', ') + '.'))
  return found
}

const loaded = new Map<string, Promise<Recording>>()
const kits = new Map<string, ReturnType<Files['kit']>>()
/** Keep what was found, so that running code again is quick. A failure isn't kept. */
function keep<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
  let value = cache.get(key)
  if (!value) {
    cache.set(key, (value = load()))
    value.catch(() => cache.delete(key))
    if (cache.size > 60) cache.delete(cache.keys().next().value!)
  }
  return value
}
export const browserFiles: Files = {
  async kit(name) {
    const { buildKit, presets } = await import('../kits')
    const kit = pickKit(name, presets)
    return keep(kits, kit, () => buildKit(kit))
  },
  async sound(name) {
    const { getSounds, fetchSound } = await import('../soundSources')
    const sound = pickSound(name, await getSounds())
    return keep(loaded, sound.id, async () => {
      const { padSample } = await import('../kits')
      const { isBundledHit } = await import('../percussion')
      if (isBundledHit(sound.url)) {
        const s = await padSample(sound)
        return { name: s.name, audio: s.audio, peaks: s.peaks, seconds: s.length, origin: s.origin }
      }
      const { importAudio } = await import('../media')
      const clip = await importAudio(await fetchSound(sound), sound.name, 60, 0)
      // At 60 beats a minute, a beat is a second.
      return { name: sound.name, audio: clip.audio!, peaks: clip.peaks, seconds: clip.duration, origin: originOf(sound), bpm: sound.bpm }
    })
  },
}
