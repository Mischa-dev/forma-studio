import bank from './drumBank.json'
import type { Sound } from './soundSources'
import { kit } from './rhythm'
export const drumPrograms = Object.keys(bank)
export const standardKit = drumPrograms[0]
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
  kit.map((row) => ({ row, sample: rows.get(name)?.get(row) ?? rows.get(standardKit)!.get(row)! }))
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
const byPath = new Set(percussion.map((s) => s.url))
export function isBundledHit(url: string) {
  return byPath.has(url)
}
export function bundledSource(s: Sound) {
  if (!byPath.has(s.url)) throw Error('Unknown percussion sample.')
  const [length, values] = metadata[s.id as keyof typeof metadata] as [number, number[]]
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
      level: categories[row] === 'Hi-hat' || categories[row] === 'Cymbal' ? 0.57 : row === 36 ? 0.95 : 0.8,
    })),
  }
}
