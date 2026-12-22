// Finds the kits and sounds that code asks for by name, from the files of this copy of Forma.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundledKit, bundledSource, isBundledHit, percussion } from '../src/percussion'
import { originOf, pickKit, pickSound } from '../src/code/files'
import type { Files } from '../src/code'
import type { Sound } from '../src/soundSources'

const here = fileURLToPath(new URL('.', import.meta.url))
let bank: Sound[] | undefined
const root = () => ['../public', '../dist', './dist', './public'].map((p) => join(here, p)).find((p) => existsSync(join(p, 'sounds/catalog.json')))
export function bankOf(): Sound[] {
  const dir = root()
  return (bank ??= [...(dir ? JSON.parse(readFileSync(join(dir, 'sounds/catalog.json'), 'utf8')) : []), ...percussion])
}
export const nodeFiles: Files = {
  async kit(name) {
    return bundledKit(pickKit(name))
  },
  async sound(name) {
    const sound = pickSound(name, bankOf())
    if (isBundledHit(sound.url)) {
      const s = bundledSource(sound)
      return { name: s.name, audio: s.audio, peaks: s.peaks, seconds: s.length, origin: s.origin }
    }
    const bytes = readFileSync(join(root()!, sound.url))
    const { Input, ALL_FORMATS, BufferSource } = await import('mediabunny')
    const seconds = await new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) }).computeDuration()
    const mime = sound.url.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg'
    // The waveform is drawn when the project is opened. Nothing here can decode the sound.
    return { name: sound.name, audio: 'data:' + mime + ';base64,' + bytes.toString('base64'), peaks: [0], seconds, origin: originOf(sound), bpm: sound.bpm }
  },
}
