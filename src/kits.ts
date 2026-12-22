import { passLength } from './regionLoops'
import { kit, drums } from './rhythm'
import { type DrumPad, type SampleSource, type Clip, type Track } from './model'
import { defaultPad } from './drumVoice'
import { getSounds, fetchSound, type Sound } from './soundSources'
import { readProject, writeProject, importAudio } from './media'
import { blank, makeTrack } from './music'
import { sourceMap } from './tempoEdits'
import type { Entry } from './browse'

import {
  basicKits,
  bundledKit,
  bundledSource,
  isBundledHit,
  categories,
  mappedKit,
  drumPrograms,
  matchesPad,
} from './percussion'
export { categories }
export const presets = [
  'Synth kit',
  ...drumPrograms,
  'House Core',
  'Fugue State',
  'Studio Hits',
  'Rust & Wood',
  'Chamber Drums',
  'Sonic Pi',
  'World Percussion',
  'Neon glitch',
  'Found objects',
] as const
export const kitGroups = [
  {
    title: 'Recorded drums',
    kits: ['Big Studio', 'Jazz Club', 'Indie Garage', 'Soft Brushes', 'Dusty Tape'],
  },
  {
    title: 'Drum machines',
    kits: ['Studio 808', 'Club 909', 'Trap Night', 'Hyperpop', 'House Core', 'Synth kit'],
  },
  {
    title: 'Sound packs',
    kits: presets.filter((p) => !drumPrograms.includes(p) && p !== 'House Core' && p !== 'Synth kit'),
  },
  { title: 'Basic General MIDI', kits: basicKits },
]
export const primary = [49, 51, 53, 56, 41, 43, 45, 48, 37, 39, 40, 44, 36, 38, 42, 46]
export const secondary = kit.filter((n) => !primary.includes(n))

export function soundList(bank: Sound[], name: string) {
  // Fill gaps in a pack with a kit of the same character.
  const machine = ['House Core', 'Fugue State', 'Sonic Pi', 'Neon glitch'].includes(name)
  const standard = mappedKit(machine ? 'Club 909' : name)
  if (drumPrograms.includes(name)) return standard
  const used = new Set<string>()
  const choices = [...primary]
    .sort((a, b) => kit.indexOf(a) - kit.indexOf(b))
    .flatMap((row, i) => {
      let from = name,
        category = categories[row]
      if (name === 'Neon glitch') {
        from = 'Fugue State'
        if (row === 36 || row === 38 || row === 39) from = 'Microlag'
        else if (row === 56 || row === 53) {
          from = 'Micro Clicks'
          category = 'FX'
        } else if (row === 51 || row === 49) {
          from = 'Vocal Cues'
          category = 'Vocals'
        } else if (category === 'Tom') {
          from = 'Arcade Stings'
          category = 'Synth'
        }
      } else if (name === 'Found objects') {
        from = [36, 38, 41, 43].includes(row) ? 'Impact Foley' : i % 2 ? 'Tabletop Foley' : 'Room Foley'
        category = 'Foley'
      }
      const options = bank.filter(
        (q) => q.pack === from && q.kind === 'sample' && q.category === category && !used.has(q.id),
      )
      if (!options.length) return []
      const creative = ['Found objects', 'Neon glitch', 'World Percussion'].includes(name)
      const sample =
        options.find((q) => matchesPad(row, q.name)) ??
        (creative && categories[row] !== 'Hi-hat' ? options[0] : undefined)
      if (!sample) return []
      used.add(sample.id)
      return [{ row, sample }]
    })
  return standard.map((hit) => choices.find((x) => x.row === hit.row) ?? hit)
}
export function padSource(c: Clip, bpm: number): SampleSource {
  if (!c.audio) throw Error('Choose an audio file or sample.')
  const length = sourceMap(c, bpm).seconds(passLength(c))
  if (length > 30.00001) throw Error('Trim the hit to 30 seconds or less first.')
  return {
    name: c.name,
    audio: c.audio,
    length: Math.min(length, 30),
    offset: c.offset || 0,
    peaks: c.peaks?.length ? c.peaks : [0],
    origin: c.origin,
  }
}
export async function padSample(source: Sound | File) {
  if ('url' in source && isBundledHit(source.url)) return bundledSource(source)
  const file = 'url' in source ? await fetchSound(source) : source
  if (file.size > 12 * 1024 * 1024) throw Error('Choose a one-shot up to 12 MB.')
  const data = padSource(await importAudio(file, source.name, 120, 0), 120)
  if ('url' in source)
    data.origin = [source.pack, source.credit, source.license, source.source]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 2048)
  return data
}
export async function droppedSample(entry: Entry) {
  const file = entry.local || entry.sample
  if (!file) throw Error('Drop a sample from Sounds or choose an audio file.')
  return padSample(file)
}
export async function buildKit(name: string) {
  if (!presets.some((v) => name === v)) throw Error('Choose a kit.')
  if (name === 'Synth kit') return { pads: undefined, kitName: undefined }
  if (drumPrograms.includes(name)) return bundledKit(name)
  const list = soundList(await getSounds(), name)
  const pads: DrumPad[] = []
  // Keep offline decoders bounded on small devices.
  for (let i = 0; i < list.length; i += 3) {
    const batch = await Promise.all(
      list.slice(i, i + 3).map(async ({ row, sample: s }) => {
        const sample = await padSample(s)
        return {
          ...defaultPad(row),
          sample,
          choke: categories[row] === 'Hi-hat' ? 1 : 0,
          level:
            categories[row] === 'Hi-hat' || categories[row] === 'Cymbal' ? 0.57 : row === 36 ? 0.95 : 0.8,
        }
      }),
    )
    pads.push(...batch)
  }
  if (!pads.length) throw Error('This sound pack couldn’t be loaded. Check your connection, or choose another pack.')
  return { pads, kitName: name }
}
export function kitProject(track: Track) {
  const name = track.kitName || 'Custom kit'
  const next = { ...makeTrack('drums'), pads: track.pads, kitName: name, name }
  return writeProject({ ...blank(), name, tracks: [next] })
}
export async function importedKit(file: File) {
  if (file.size > 200 * 1024 * 1024) throw Error('Choose a kit or Forma project under 200 MB.')
  const p = readProject(await file.text())
  const track =
    p.tracks.find((t) => t.instrument === 'drums' && t.pads?.length) ||
    p.tracks.find((t) => t.instrument === 'drums')
  if (!track) throw Error('Choose a project with a drum track.')
  return { pads: track.pads, kitName: track.kitName || track.name }
}
export function padSummary(t: Track) {
  return (t.pads || []).map((p) => ({
    drum: drums[+p.id],
    sample: p.sample?.name,
    tune: p.tune,
    level: p.level,
    pan: p.pan,
    mute: p.mute,
  }))
}
