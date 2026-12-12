import {
  type Doc,
  type Item,
  type Keyframe,
  type Source,
  type Mark,
  type Shot,
  type Lane,
  item,
  nano,
  lane,
  blank,
  clamp,
  round,
} from '../suite/model'
import { swatches, shade } from '../suite/identity'
import { type Brief, type } from './art'

const key = (at: number, values: Keyframe['values'], ease: Keyframe['ease'] = 'smooth'): Keyframe => ({
  id: nano(),
  at,
  values,
  ease,
})
export type Ratio = '9:16' | '16:9' | '1:1'
export function visualizer(
  b: Brief,
  cover: Source,
  mix: Source | undefined,
  length: number,
  marks: Mark[],
  ratio: Ratio,
): Doc {
  const vertical = ratio === '9:16',
    wide = ratio === '16:9'
  const d = blank('video', wide ? 1920 : 1080, vertical ? 1920 : 1080)
  d.name = b.title + ' · ' + (wide ? 'Visualizer' : vertical ? 'Vertical' : 'Square')
  const { width: w, height: h } = d
  const { accent, ink, paper, secondary } = b.style
  d.bpm = b.bpm
  d.style = b.style
  d.background = paper
  const duration = mix ? Math.min(length, mix.duration) : length
  const titles = lane('title', 'Title', ink),
    artist = lane('title', 'Artist', accent),
    bars = lane('title', 'Signal', '#80dce5'),
    light = lane('title', 'Orbit', secondary),
    art = lane('picture', 'Sleeve', '#fcad78'),
    back = lane('picture', 'Atmosphere', '#9984ff'),
    bed = lane('audio', 'Mix', '#72d9ba')
  d.sources = mix ? [cover, mix] : [cover]
  d.lanes = [titles, artist, bars, art, light, back, bed]
  const x = wide ? 508 : w / 2,
    y = vertical ? 735 : wide ? 540 : 380,
    size = wide ? 758 : vertical ? 840 : 594
  const tx = wide ? 1390 : w / 2,
    ty = wide ? 500 : vertical ? 1396 : 841
  const tw = wide ? 813 : 921
  const title = type(b, true),
    sub = type(b)
  const align = wide ? 'left' : 'center'
  const stop = round(Math.min(duration * 0.34, (60 / b.bpm) * 2), 6)
  const move = (n: number) => [key(0, { y: n + 43, opacity: 0.05 }, 'out'), key(stop, { y: n, opacity: 1 })]
  const tracks: Item[] = []
  const place = (source: Item, track: Lane) => tracks.push({ ...source, duration, lane: track.id })
  if (mix)
    place(item('audio', b.title + ' · Mix', { source: mix.id, audioOut: Math.min(duration * 0.1, 0.4) }), bed)
  place(
    item('image', 'Soft focus', {
      x: w / 2,
      y: h / 2,
      w: w * 1.08,
      h: h * 1.08,
      source: cover.id,
      fit: 'cover',
      grade: { blur: 55, mono: 24 },
      opacity: 0.17,
    }),
    back,
  )
  place(
    item('motion', 'Oscillator', {
      motion: b.design === 'Horizon' ? 'ribbon' : 'orbit',
      x,
      y,
      w: size * 1.74,
      h: size * 1.74,
      color: accent,
      outline: 1.3,
      rate: 0.2,
      density: 43,
      opacity: 0.57,
      intensity: 0.82,
    }),
    light,
  )
  place(
    item('image', 'Linked cover', {
      x,
      y,
      w: size,
      h: size,
      source: cover.id,
      shadow: 66,
      shadowY: 22,
      shadowColor: shade(paper, '#000000', 0.8),
      keys: [
        key(0, { scale: 0.92, rotation: -3 }, 'out'),
        key(stop, { scale: 1, rotation: 0 }),
        key(duration, { scale: 1.06, rotation: 2 }),
      ],
    }),
    art,
  )
  place(
    item('motion', 'Live spectrum', {
      motion: 'spectrum',
      x: tx,
      y: wide ? 734 : vertical ? 1592 : 987,
      w: wide ? tw : 820,
      h: wide ? 141 : vertical ? 112 : 76,
      density: 84,
      color: accent,
      intensity: 1.38,
      opacity: 0.96,
    }),
    bars,
  )
  const ay = ty - (wide ? 181 : vertical ? 147 : 101)
  const band = [b.artist.trim(), b.catalog.trim()].filter(Boolean).join('    /    ')
  if (band)
    place(
      sub('Artist', band.toUpperCase(), tx, ay, tw, wide ? 27 : vertical ? 30 : 22, {
        align,
        color: ink,
        tracking: 3.5,
        keys: move(ay),
      }),
      artist,
    )
  place(
    title('Title', b.title, tx, ty, tw, wide ? 142 : vertical ? 143 : 107, { align, keys: move(ty) }),
    titles,
  )
  d.items = tracks
  d.markers = marks.filter((m) => m.at >= 0 && m.at < duration).map((m) => ({ ...m, id: nano() }))
  return d
}
function shotList(b: Brief, cover: Source, measure: number, marks: Mark[]) {
  const cuts = [
    0,
    ...marks
      .map((m) => m.at)
      .filter((v) => v > 0 && v < measure)
      .sort((a, b) => a - b)
      .slice(0, 3),
    measure,
  ]
  const names = ['Texture', 'Widen', 'The hook', 'Cover reveal']
  const end =
    cuts.length === 5 && cuts.every((v, k) => !k || v - cuts[k - 1] > 0.3)
      ? cuts
      : [0, 0.18 * measure, 0.4 * measure, 0.75 * measure, measure]
  const rows: Item[] = []
  for (let k = 0; k < 4; k++) {
    const label = marks.find((m) => Math.abs(m.at - end[k]) < 0.04)?.name || names[k]
    const w = 372,
      h = 209,
      x = 234 + k * 397,
      y = 964
    const fraction = [0.31, 0.55, 0.86, 1][k]
    const action: Shot = {
      framing: (['Detail', 'Close-up', 'Medium', 'Wide'] as const)[k],
      movement: (['Pan right', 'Pull out', 'Push in', 'Static'] as const)[k],
      direction: [
        'Find a texture or silhouette in the cover.',
        'Open up the frame on the next phrase.',
        'Cut on the strongest beat.',
        'Hold the title long enough to read it.',
      ][k],
    }
    const frame = item('frame', label, {
      x,
      y,
      w,
      h,
      order: k + 1,
      duration: clamp(round(end[k + 1] - end[k], 3), 0.05, 3600),
      shot: action,
    })
    const group = nano()
    const img = item('image', label, {
      x,
      y,
      w,
      h,
      source: cover.id,
      fit: k === 3 ? 'contain' : 'cover',
      group,
      groupName: label,
      sourceRect: [(1 - fraction) * (0.22 + k * 0.17), (1 - fraction) * 0.5, fraction, fraction],
    })
    rows.push(frame, item('shape', label + ' · Backdrop', { x, y, w, h, color: b.style.paper, group }), img)
  }
  return rows
}
export function plan(b: Brief, cover: Source, length: number, marks: Mark[]): Doc {
  const d = blank('board', 1660, 1120)
  const title = type(b, true),
    sub = type(b)
  const { accent, ink, paper, secondary } = b.style
  d.style = b.style
  d.name = b.title + ' · Direction'
  d.background = '#202226'
  d.bpm = b.bpm
  d.sources = [cover]
  const size = 613
  const rows = [
    title('Release', b.title, 488, 87, 880, 78, { color: '#f4f4f6', align: 'left' }),
    sub(
      'Info',
      [b.artist.trim(), b.key, b.bpm + ' BPM'].filter(Boolean).join('    /    ').toUpperCase(),
      1292,
      90,
      644,
      23,
      { color: '#c2c3ce', align: 'right' },
    ),
    item('image', 'Linked cover', {
      source: cover.id,
      x: 355,
      y: 472,
      w: size,
      h: size,
      shadow: 32,
      shadowY: 16,
      radius: 12,
    }),
    item('palette', 'Release palette', {
      x: 1156,
      y: 245,
      w: 918,
      h: 158,
      color: '#303238',
      colors: swatches(b.style),
    }),
    item('tasks', 'Release checklist', {
      x: 928,
      y: 568,
      w: 462,
      h: 418,
      size: 23,
      color: '#303238',
      text: 'Review the final mix\nCheck the artwork\nSet the video timing\nReview on a phone\nCheck credits and captions\nExport the final files',
      checks: [],
    }),
    item('note', 'Credits', {
      x: 1402,
      y: 448,
      w: 424,
      h: 179,
      size: 23,
      color: accent,
      text: [b.artist.trim() || 'Artist', b.catalog].filter(Boolean).join('\n'),
    }),
    item('note', 'Feedback', {
      x: 1402,
      y: 673,
      w: 424,
      h: 208,
      size: 23,
      color: shade(secondary, '#ffffff', 0.6),
      text: 'Listen together. What stands out, and what should change?',
    }),
    ...shotList(b, cover, length, marks),
  ]
  d.items = rows
  return d
}
