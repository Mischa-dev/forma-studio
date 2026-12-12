import { meter } from './conductor'
import { makeTrack } from './music'
import { uid, type Project, type Track, type Instrument } from './model'
import { suites, parts, perform } from './scores'
import { sounds } from './patches'

export interface Preset {
  id: string
  name: string
  pack: string
  category: string
  instrument: Instrument
  tags: string[]
}
export interface Loop extends Preset {
  bpm: number
  key: string
  bars: number
}

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
const patchById = new Map<string, Partial<Track>>()
export const presets: Preset[] = sounds.map(({ name, pack, instrument, category, tags, patch }) => {
  const id = 'preset-' + slug(name)
  patchById.set(id, patch)
  const oscillator = ['lead', 'bass', 'pad', 'pluck'].includes(instrument)
  const terms = oscillator ? ['synth', 'synthesizer', patch.wave!] : []
  return {
    id,
    name,
    pack,
    instrument,
    category,
    tags: [...tags, ...terms, instrument, category.toLowerCase()],
  }
})
export function presetTrack(preset: Preset, index = 0): Track {
  const patch = patchById.get(preset.id)
  if (!patch) throw new Error('Unknown instrument preset')
  return { ...makeTrack(preset.instrument, index), ...patch, name: preset.name }
}

const scores = new Map<string, { suite: (typeof suites)[number]; part: number; sound: Preset }>()
export const loops: Loop[] = suites.flatMap((suite) =>
  parts.map(([category, instrument, role, tags], part) => {
    const id = slug('midi-' + suite.name + '-' + role)
    const sound = presets.filter((p) => p.instrument === instrument)[suite.patch[part]]
    const tone = sound.tags.filter((t) =>
      [
        'electric',
        'nylon',
        'acoustic',
        'synth',
        '808',
        'muted',
        'slap',
        'sub',
        'upright',
        'felt',
        'distorted',
        'fuzz',
        'picked',
        'tape',
        'organ',
        'glassy',
        'bell',
      ].includes(t),
    )
    scores.set(id, { suite, part, sound })
    return {
      id,
      name: suite.titles[part],
      pack: suite.name,
      category,
      instrument,
      tags: [
        ...new Set([
          suite.genre,
          ...suite.tags,
          ...tags.split(' '),
          role,
          instrument,
          ...tone,
          sound.name,
          'MIDI',
        ]),
      ],
      bpm: suite.bpm,
      key: suite.key,
      bars: suite.chords.length,
    }
  }),
)
export function loopTrack(loop: Loop, project: Project, start: number): Track {
  const score = scores.get(loop.id)
  if (!score) throw new Error('Unknown MIDI loop')
  const { suite, part, sound } = score
  const track = presetTrack(sound, project.tracks.length)
  const grid = meter(project),
    first = grid.barsAt(start)
  const at = (time: number) => grid.beatAt(first + time / 4) - start
  const notes = perform(suite, part, project.key || loop.key, 4).map((n) => {
    const begin = at(n.start)
    return { ...n, start: begin, duration: at(n.start + n.duration) - begin }
  })
  return {
    ...track,
    name: loop.name,
    clips: [{ id: uid(), name: loop.name, start, duration: at(loop.bars * 4), notes }],
  }
}
