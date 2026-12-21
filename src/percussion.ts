import bank from './drumBank.json'
import layered from './kitBank.json'
import shapes from './kitPeaks.json'
import type { SampleSource } from './model'
import type { Sound } from './soundSources'
import { kit } from './rhythm'
type LayeredPad = [title: string, origin: string, level: number, layers: string[][]]
const kits = layered.kits as unknown as Record<string, Record<string, LayeredPad>>
const credits = layered.credits as unknown as Record<string, [string, string]>
const peaks = shapes as unknown as Record<string, [number, number[]?]>
export const layeredKits = Object.keys(kits)
export const basicKits = Object.keys(bank)
export const drumPrograms = [...layeredKits, ...basicKits]
export const standardKit = layeredKits[0]
export const categories: Record<number, string> = {
  36: 'Kick',
  37: 'Percussion',
  38: 'Snare',
  39: 'Clap',
  40: 'Snare',
  41: 'Tom',
  42: 'Hi-hat',
  43: 'Tom',
  44: 'Hi-hat',
  45: 'Tom',
  46: 'Hi-hat',
  47: 'Tom',
  48: 'Tom',
  49: 'Cymbal',
  50: 'Tom',
  51: 'Cymbal',
  52: 'Cymbal',
  53: 'Cymbal',
  55: 'Cymbal',
  56: 'Percussion',
  57: 'Cymbal',
  59: 'Cymbal',
}
const lookup = new Map<string, Sound>()
const rows = new Map<string, Map<number, Sound>>()
const levels = new Map<string, number>()
/** Soft-to-loud recordings behind a pad's sample, each with alternate takes.
 * Projects store the main sample only, so songs stay small and older versions still play. */
const variants = new Map<string, SampleSource[][]>()
const hitUrl = (id: string) => '/sounds/' + id + '.mp3'
for (const [pack, entries] of Object.entries(kits)) {
  const mapped = new Map<number, Sound>()
  for (const [key, [title, origin, level, layers]] of Object.entries(entries)) {
    const row = Number(key)
    const id = layers.at(-1)![0]
    let sound = lookup.get(id)
    if (!sound) {
      sound = {
        id,
        name: pack + ' · ' + title,
        pack,
        kind: 'sample',
        category: categories[row] || 'Percussion',
        tags: ['drums', 'kit', key, title],
        url: hitUrl(id),
        credit: credits[origin][0],
        license: origin === 'synth' ? 'Forma original' : 'CC0 1.0',
        source: credits[origin][1],
      }
      lookup.set(id, sound)
      if (layers.length > 1 || layers[0].length > 1)
        variants.set(
          sound.url,
          layers.map((takes) =>
            takes.map((take) => ({
              name: title,
              audio: hitUrl(take),
              length: peaks[take][0],
              offset: 0,
              peaks: [0],
            })),
          ),
        )
    }
    mapped.set(row, sound)
    levels.set(pack + ':' + row, level)
  }
  rows.set(pack, mapped)
}
for (const [pack, entries] of Object.entries(bank)) {
  const mapped = new Map<number, Sound>()
  for (const [key, [id, title]] of Object.entries(entries)) {
    const row = Number(key)
    const sound: Sound = {
      id,
      name: pack + ' · ' + title,
      pack,
      kind: 'sample',
      category: categories[row] || 'Percussion',
      tags: ['drums', 'FluidR3', 'GM', key, title],
      url: '/sounds/' + id + '.mp3',
      credit: 'Frank Wen & Toby Smithe · FluidR3',
      license: 'MIT',
      source: '/instruments/LICENSE.txt',
    }
    mapped.set(row, sound)
    if (!lookup.has(id)) lookup.set(id, sound)
  }
  rows.set(pack, mapped)
}
export const percussion = [...lookup.values()]
export const mappedKit = (name: string) =>
  kit.map((row) => ({
    row,
    sample:
      rows.get(name)?.get(row) ?? rows.get(basicKits.includes(name) ? basicKits[0] : standardKit)!.get(row)!,
  }))
export function matchesPad(row: number, name: string) {
  const match: Record<number, RegExp> = {
    37: /rim|stick/i,
    42: /closed|tight/i,
    44: /pedal/i,
    46: /open/i,
    49: /crash/i,
    51: /ride(?! bell)/i,
    53: /ride bell/i,
    56: /cowbell/i,
    40: /electric snare|electronic snare/i,
    41: /low floor tom/i,
    43: /high floor tom/i,
    45: /low tom/i,
    47: /low[- ]mid tom/i,
    48: /hi(gh)?[- ]mid tom/i,
    50: /high tom/i,
    52: /china/i,
    55: /splash/i,
    57: /crash/i,
    59: /ride/i,
  }
  return match[row]?.test(name) ?? true
}

import metadata from './drumPeaks.json'
import { defaultPad } from './drumVoice'
const byPath = new Set([
  ...percussion.map((s) => s.url),
  ...[...variants.values()].flat(2).map((s) => s.audio),
])
export const hitVariants = (url: string) => variants.get(url)
/** Quiet notes use quieter recordings. Repeated notes rotate through the takes. */
export function chooseHit(url: string, velocity: number, turn: number) {
  const layers = variants.get(url)
  if (!layers) return
  const takes = layers[Math.min(layers.length - 1, Math.floor(velocity ** 1.2 * layers.length))]
  return takes[turn % takes.length]
}
export function isBundledHit(url: string) {
  return byPath.has(url)
}
export function bundledSource(s: Sound) {
  if (!byPath.has(s.url)) throw Error('Unknown percussion sample.')
  const [length, values = [0]] =
    peaks[s.id] ?? (metadata[s.id as keyof typeof metadata] as unknown as [number, number[]])
  return {
    name: s.name,
    audio: s.url,
    length,
    offset: 0,
    peaks: values.map((n) => n / 100),
    origin: [s.pack, s.credit, s.license, s.source].join(' · '),
  }
}
export function bundledKit(name = standardKit) {
  if (!drumPrograms.includes(name)) throw Error('Unknown percussion kit.')
  return {
    kitName: name,
    pads: mappedKit(name).map(({ row, sample }) => ({
      ...defaultPad(row),
      sample: bundledSource(sample),
      choke: categories[row] === 'Hi-hat' ? 1 : 0,
      level:
        levels.get(name + ':' + row) ??
        (categories[row] === 'Hi-hat' || categories[row] === 'Cymbal' ? 0.57 : row === 36 ? 0.95 : 0.8),
    })),
  }
}
