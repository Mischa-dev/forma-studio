// Builds projects that use every setting Forma's own rules allow. A setting added
// later shows up here by itself, so the code language can't fall behind without a failing test.
import { inner } from '../src/code/schema'
import { docSchema, blank as blankDoc, type Doc, type Item, type Kind } from '../src/suite/model'
import { projectSchema } from '../src/validate'
import { blank, makeTrack } from '../src/music'
import { bundledSource, percussion } from '../src/percussion'
import { refreshPlayers } from '../src/players/refresh'
import { makeFx } from '../src/fx'
import type { Project } from '../src/model'

type Schema = Parameters<typeof inner>[0]
type Def = Record<string, any>
const hex = (n: number) => (n * 0x9e3779b1 >>> 0).toString(16).padStart(8, '0').repeat(4)
let count = 0
/** One valid value for a rule, chosen away from the usual starting values. */
export function sample(schema: Schema, path: string, known: Record<string, unknown>): any {
  const key = path.split('.').at(-1)!
  // An example only counts where it fits, since the same name means different things in different places.
  for (const k of [path, key])
    if (k in known && (known[k] === undefined || (schema as any).safeParse(known[k]).success)) return structuredClone(known[k])
  const s = inner(schema)
  const d = s._zod.def as Def
  switch (d.type) {
    case 'object':
      return Object.fromEntries(Object.entries(d.shape).map(([k, v]) => [k, sample(v as Schema, path + '.' + k, known)]).filter(([, v]) => v !== undefined))
    case 'array':
      for (let n = 1; ; n++) {
        const rows = Array.from({ length: n }, () => sample(d.element, path + '[]', known))
        if (n === 16 || !(s as any).safeParse(rows).error?.issues.some((i: any) => i.code === 'too_small' && !i.path.length)) return rows
      }
    case 'tuple':
      return d.items.map((x: Schema, i: number) => sample(x, path + '.' + i, known))
    case 'record': {
      const keys = (inner(d.keyType)._zod.def as Def).entries
      return Object.fromEntries((keys ? Object.values(keys) : ['a']).map((k: any) => [k, sample(d.valueType, path + '.' + k, known)]))
    }
    case 'enum':
      return Object.values(d.entries).at(-1)
    case 'literal':
      return d.values.at(-1)
    case 'union':
      return sample(d.options.at(-1), path, known)
    case 'boolean':
      return true
    case 'number': {
      const { minValue, maxValue, isInt } = s as unknown as { minValue: number | null; maxValue: number | null; isInt: boolean }
      const min = Math.max(-1000, minValue ?? -1000),
        max = Math.min(Math.max(1000, min * 2), maxValue ?? 1000)
      const v = min + (max - min) * 0.37
      return isInt ? Math.ceil(v) : Math.round(v * 1000) / 1000
    }
    case 'string': {
      if (key === 'id' && (s as any).safeParse('id-1').success) return 'id-' + ++count
      for (const v of ['#12ab34', 'color(display-p3 0.9 0.2 0.1)', 'Words here', 'a'.repeat(32), '2026-12-22', 'x'])
        if ((s as any).safeParse(v).success) return v
      throw Error('Add an example for ' + path)
    }
    case 'never':
      return undefined
  }
  throw Error('Add an example for ' + path + ' (' + d.type + ')')
}

export function everySong(): Project {
  const hit = bundledSource(percussion[3])
  const p = sample(projectSchema, 'song', {
    scripts: undefined,
    audio: hit.audio,
    peaks: [0.1, 1, 0.4],
    params: undefined,
    notes: [{ id: 'n1', pitch: 61, start: 0.5, duration: 1.25, velocity: 0.7 }],
    loop: 2,
    duration: 4,
    low: 20, high: 90, soft: 10, hard: 100, floor: 5, ceiling: 100,
    end: 900, profile: [1, 2], from: 0.2, to: 0.9,
    fx: [{ ...makeFx('reverb'), id: 'fx1', bypass: true, mix: 0.123 }, { ...makeFx('delay', { feedback: 21 }), id: 'fx2' }, { ...makeFx('compressor', { ratio: 7 }), id: 'fx3' }, { ...makeFx('limiter'), id: 'fx4', exact: undefined }],
    'song.loopStart': 2, 'song.loopEnd': 9,
    pads: [{ id: '36', sample: hit, tune: 2, level: 0.4, pan: 0.2, decay: 0.5, from: 0.1, to: 0.8, reverse: true, choke: 2, mute: true, solo: true }],
    kitName: 'My own kit',
    root: 3, bass: 5, quality: 'm9',
    style: 'motown',
    cycle: Array.from({ length: 128 }, (_, i) => Math.round(Math.sin(i / 20.37) * 1000) / 1000),
    curves: { pan: [{ beat: 0, value: 0.2 }, { beat: 3, value: 0.9 }], cutoff: [{ beat: 1, value: 1 }] },
    color: '#12ab34',
    tracks: undefined, scenes: undefined, buses: undefined, folders: undefined,
  }) as Project
  const { tracks, scenes, buses, folders } = (projectSchema as any).shape
  const known = { fx: p.fx, color: '#12ab34' }
  p.buses = [
    { ...sample(buses, 'buses', known)[0], id: 'group', name: 'Band', kind: 'group' },
    { ...sample(buses, 'buses', known)[0], id: 'aux', name: 'Hall', kind: 'aux' },
  ]
  p.folders = [{ ...sample(folders, 'folders', { ...known, bus: 'group' })[0], id: 'folder', name: 'Rhythm' }]
  const all = (extra: object) => ({
    ...sample(tracks, 'tracks', {
      ...known,
      audio: hit.audio, peaks: [0.1, 1, 0.4],
      notes: [{ id: 'n1', pitch: 61, start: 0.5, duration: 1.25, velocity: 0.7 }], head: [{ id: 'n2', pitch: 61, start: 0.5, duration: 1.25, velocity: 0.7 }],
      loop: 2, duration: 4, low: 20, high: 90, soft: 10, hard: 100, floor: 5, ceiling: 100, length: 0.7,
      end: 900, profile: [1, 2], from: 0.2, to: 0.9, curve: 2,
      pads: [{ id: '36', sample: hit, tune: 2, level: 0.4, pan: 0.2, decay: 0.5, from: 0.1, to: 0.8, reverse: true, choke: 2, mute: true, solo: true }],
      cycle: Array.from({ length: 128 }, (_, i) => Math.round(Math.sin(i / 20.37) * 1000) / 1000),
      settings: 'QUJD',
      style: 'simple', role: 'bass',
      curves: { pan: [{ beat: 0, value: 0.2 }, { beat: 3, value: 0.9 }], cutoff: [{ beat: 1, value: 1 }] },
      sends: [{ id: 'aux', level: 0.4, pre: true }], output: 'group', folder: 'folder',
      duck: { source: 'plain', threshold: -20, ratio: 3, attack: 9, release: 90, depth: 0.4, off: true },
    })[0],
    ...extra,
  })
  p.tracks = [all({ id: 'full', name: 'Everything' }), { ...makeTrack('piano'), id: 'plain', name: 'Plain' }]
  // Session players rewrite their own notes, so the one here keeps to itself.
  const [clip] = p.tracks[0].clips
  p.tracks[0].clips = [
    { ...clip, id: 'c1', name: 'Recording', player: undefined },
    { ...clip, id: 'c2', name: 'Notes', player: undefined, audio: undefined, peaks: undefined },
    { ...clip, id: 'c3', name: 'Player', audio: undefined, peaks: undefined, head: undefined, notes: [] },
  ]
  p.scenes = [{ ...sample(scenes, 'scenes', known)[0], id: 'scene', name: 'Intro', target: 'scene', slots: [{ id: 'full', clip: 'c1', mode: 'once' }] }]
  return refreshPlayers(p)
}

export function everyDoc(kind: Kind): Doc {
  const image = hex(1), video = hex(2), audio = hex(3), matte = hex(4), negative = hex(5)
  const files = [[image, 'Beach.jpg', 'image/jpeg'], [video, 'Walk.mp4', 'video/mp4'], [audio, 'Song.mp3', 'audio/mpeg'], [matte, 'Outline', 'application/x-forma-matte'], [negative, 'Raw.png', 'image/png']]
  const base = blankDoc(kind)
  const shape = (docSchema as any).shape
  const known: Record<string, unknown> = {
    source: image, maskSource: image, negative, matte, develop: undefined,
    group: 'g1', groupName: 'Set', nest: [{ id: 'g2', name: 'Inner' }],
    lane: undefined, 'items[].from': undefined, 'items[].to': undefined, smart: undefined,
    frame: 'frame', duckBy: 'lane-b', font: 'Anton',
    map: 'map', detail: 'detail', slot: '00000001:abc',
    rgb: 'A'.repeat(17 ** 3 * 8), field: 'A'.repeat(4 * Math.ceil((97 * 97 * 4) / 3) - 2) + '==',
    project: undefined, opens: { id: image, kind: 'photo' },
    'items[].contours': undefined, 'items[].path': undefined,
    jobs: undefined, text: 'One\nTwo', checks: [true, false],
    span: [0.1, 0.6], profile: [1, 2], low: 100, high: 900,
    a: { x: 0.1, y: 0.2 }, b: { x: 0.8, y: 0.9 },
    stops: [{ pos: 0.1, color: '#112233', alpha: 0.5 }, { pos: 1, color: '#445566', alpha: 1 }],
    curves: { x: { mode: 'bezier', a: [0.2, 3], b: [0.7, -4] } },
  }
  const all = sample(shape.items, 'items', known)[0] as Item
  all.styles = [{ ...sample((inner(shape.items)._zod.def as Def).element._zod.def.shape.styles, 'styles', known)[0], from: 0, to: 2 }]
  all.repair = [{ ...all.repair![0], from: 0.5, to: 2 }]
  const items: Item[] = [
    { ...all, id: 'image', name: 'Picture', type: 'image' },
    { ...all, id: 'path', name: 'Drawing', type: 'path', source: undefined, group: undefined, groupName: undefined, nest: undefined, contours: [{ closed: true, nodes: [{ x: 1, y: 2 }, { x: 30, y: 4, in: { x: 20, y: 1 }, out: { x: 35, y: 9 } }, { x: 12, y: 40 }] }] },
    { ...all, id: 'pen', name: 'Pen', type: 'path', source: undefined, path: [{ x: 1, y: 2 }, { x: 5, y: 9, p: 0.5 }] },
    { ...all, id: 'smart', name: 'Smart', type: 'smart', source: undefined, smart: { id: 's1', width: 300, height: 200, background: '#123456', items: [{ ...all, id: 'inside', name: 'Inside', type: 'text', source: undefined }] } },
    { ...all, id: 'raw', name: 'Developed', type: 'image', group: undefined, groupName: undefined, nest: undefined, develop: { ...sample(((inner(shape.items)._zod.def as Def).element._zod.def.shape.develop), 'develop', { negative }), } },
  ]
  if (kind === 'video') items.push({ ...all, id: 'clip', name: 'Walk', type: 'video', source: video }, { ...all, id: 'sound', name: 'Song', type: 'audio', source: audio }, { ...all, id: 'cap', name: 'Hello', text: 'Hello', type: 'caption', source: undefined })
  if (kind === 'board')
    items.push(
      { ...all, id: 'frame', name: 'Frame', type: 'frame', source: undefined },
      { ...all, id: 'jobs', name: 'Jobs', type: 'tasks', source: undefined, text: 'A\nB', checks: [true, false], jobs: [{ id: 'j1', name: 'A', stage: 'Done', priority: 'High', due: '2026-12-24', owner: 'Me', notes: 'Soon' }, { id: 'j2', name: 'B', stage: 'To do' }] },
      { ...all, id: 'link', name: 'Connection', type: 'path', source: undefined, from: 'image', to: 'frame' },
    )
  for (const i of items) {
    if (kind !== 'board') for (const j of [i, ...(i.smart?.items || [])]) delete j.shotLabel
    if (kind === 'video') i.lane = i.type === 'audio' ? 'lane-b' : 'lane-a'
  }
  const more = sample(docSchema, 'doc', {
    ...known, scripts: undefined, items: undefined, sources: undefined, lanes: undefined, fonts: undefined, stack: undefined,
    kind, item: 'image', w: 300, h: 200, width: 1200, height: 900,
  })
  const lane = sample(shape.lanes, 'lanes', known)[0]
  return {
    ...base, ...more,
    artboards: more.artboards.map((a: object) => ({ ...a, stack: [{ id: 'image', dx: 3, dy: 4 }] })),
    sources: files.map(([id, name, mime]) => ({ id, name, mime, bytes: 1000, width: 640, height: 360, duration: mime.startsWith('image') ? 0 : 12 })),
    lanes: [{ ...lane, id: 'lane-a', name: 'Titles', type: 'title' }, { ...lane, id: 'lane-b', name: 'Music', type: 'audio', sound: { ...lane.sound, duckBy: undefined } }],
    items,
  }
}
