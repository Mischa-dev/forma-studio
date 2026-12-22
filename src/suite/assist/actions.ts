import { placeAsset } from '../creative'
import { editRange } from '../../video/edits'
import { cuts, join } from '../../video/joins'
import { type RampShape, follow, setRamp, shapeRamp, sourceEnd } from '../../video/speed'
import { makeTitle } from '../../video/titles'
import { transitionName } from '../../video/transitions'
import { canWrap, releaseItems, wrapItems } from '../../photo/smart'
import { effectLabels, newEffect } from '../effectModel'
import { change as changeJob, work } from '../../board/planner/work'
import { rows as tasks } from '../../board/planner/jobs'
import { shapeAll, channelNames } from '../../video/animation/keys'
import { track } from '../../video/animation/curves'
import { lines as checklist } from '../../board/planner/jobs'
import {
  type Doc,
  type Item,
  type Grade,
  type Keyframe,
  type ClipEffect,
  type EffectName,
  clipEffects,
  effectNames,
  item,
  docSchema,
  addedFonts,
  isBuiltinFont,
  nano,
  clamp,
  getTime,
  timecode,
} from '../model'
import {
  alignItems,
  enclose,
  bounds,
  move,
  resizeDoc,
  reorder,
  replaceItems,
  sized,
  copyItems,
  repeatItems,
} from '../geometry'
import { type Target, type Operation, type Props, type Plan, visualPlan } from './protocol'
import { looks } from '../grade'
import { restyleAll, retext } from '../richText'
import {
  caption,
  changeSpeed,
  ensureLane,
  modify,
  removeClips,
  setKey,
  split,
  trim,
  unlocked,
  end,
  frame,
} from '../../video/timeline'

type Add = Extract<Operation, { op: 'add' }>
type Animate = Extract<Operation, { op: 'animate' }>
export type Change = {
  doc: Doc
  steps: string[]
  selection: string[]
  time: number
}
const boardTypes = new Set(['note', 'tasks', 'frame', 'palette'])
const videoTypes = new Set(['caption', 'motion'])
const videoOps = new Set([
  'transition',
  'ramp',
  'title',
  'ease',
  'split',
  'trim',
  'speed',
  'marker',
  'sequence',
  'key',
  'animate',
  'lane',
])
const titles: Record<Add['type'], string> = {
  text: 'Title',
  shape: 'Shape',
  path: 'Vector',
  note: 'Note',
  tasks: 'Checklist',
  frame: 'Shot',
  palette: 'Palette',
  motion: 'Motion',
  caption: 'Caption',
  adjust: 'Adjustment',
}
export function newItem(d: Doc, op: Add, at: number, offset: number) {
  const { type, props: p = {} } = op
  const video = d.kind === 'video',
    board = d.kind === 'board'
  if (boardTypes.has(type) && !board) throw Error('Open Boards for notes, checklists, palettes and frames.')
  if (videoTypes.has(type) && !video) throw Error('Open Video for captions and motion layers.')
  if (type === 'adjust' && board) throw Error('Select an image on the board to change its color.')
  const { width: w, height: h } = d
  const base = { x: w / 2, y: h / 2, w: w * 0.52, h: h * 0.46 }
  const start = p.start ?? at
  const name = (p.name || p.text?.split('\n')[0]?.slice(0, 64) || titles[type]).slice(0, 200)
  let layer = item(type, name, base)
  const text = p.text || 'Title'
  if (type === 'text')
    Object.assign(layer, {
      w: w * 0.86,
      h: h * 0.38,
      text,
      font: 'Space Grotesk Variable',
      size: clamp(Math.min((w * 1.25) / Math.max(4, text.length), h * 0.19), 1, 600),
      weight: 650,
      color: '#faf8f1',
      align: 'center',
    })
  if (type === 'path') {
    if (!p.contours?.length && (!p.path || p.path.length < 2))
      throw Error('Supply at least two points or a cubic contour.')
    const closed = p.contours?.some((c) => c.closed) ?? !!p.closed
    Object.assign(layer, { closed, fill: closed, outline: closed ? 0 : 4 })
  }
  if (type === 'shape')
    Object.assign(layer, {
      w: w * 0.34,
      h: h * 0.34,
      color: '#a392ff',
      shape: 'box',
    })
  if (type === 'adjust') Object.assign(layer, { w, h })
  if (type === 'motion') {
    const full = ['particles', 'ribbon'].includes(p.motion || '')
    Object.assign(layer, {
      w: full ? w : w * 0.53,
      h: full ? h : h * 0.17,
      y: full ? h / 2 : h * 0.78,
      color: '#ccff77',
      motion: 'spectrum',
      density: 64,
      duration: Math.max(0.1, getTime(d) - start) || 4,
    })
  }
  if (board) {
    const live = d.items.filter((i) => !i.hidden && !i.from)
    const boundsAll = live.length ? enclose(live.map(bounds)) : { x: 0, y: 0, w: 0, h: 0 }
    if (type === 'note')
      Object.assign(layer, {
        w: 424,
        h: 282,
        color: '#ffc49f',
        text: p.text || 'Idea',
        size: 24,
      })
    if (type === 'tasks') {
      const lines = (p.text || 'First step').split('\n')
      Object.assign(layer, {
        w: 490,
        h: 135 + lines.length * 50,
        color: '#30343c',
        text: lines.join('\n'),
        size: 22,
        name: p.name || 'Checklist',
        checks: lines.map(() => false),
      })
    }
    if (type === 'palette')
      Object.assign(layer, {
        w: 670,
        h: 185,
        color: '#30343c',
        colors: ['#342844', '#8e4f8d', '#f49986', '#ffcf84', '#fef6d9'],
      })
    if (type === 'frame')
      Object.assign(layer, {
        w: 800,
        h: 450,
        order: 1 + Math.max(0, ...d.items.map((i) => i.order || 0)),
      })
    const x = live.length ? boundsAll.x + boundsAll.w + (p.w || layer.w) / 2 + 64 : w / 2
    layer.x = x
    layer.y = live.length ? boundsAll.y + (p.h || layer.h) / 2 : h / 2
  } else if (video) {
    const lane = ensureLane(d, 'title')
    d = lane.d
    if (type === 'caption') layer = caption(d, lane.track.id, text, start, p.duration)
    Object.assign(layer, { lane: lane.track.id, start })
  } else if (offset && type === 'text') layer.y = clamp(layer.y + offset * h * 0.14, 0, h)
  const next = { ...layer, ...p }
  return { doc: { ...d, items: [...d.items, next] }, row: next }
}

function animate(i: Item, op: Animate, fps: number) {
  const { style, amount: a = 0.18 } = op
  if (i.type === 'audio') throw Error('Select a visual clip to add motion.')
  const x = i.x,
    y = i.y,
    w = i.w * i.scale,
    h = i.h * i.scale,
    k = i.scale
  let rows: [number, Keyframe['values']][]
  if (style === 'fade')
    return {
      ...i,
      fadeIn: Math.min(i.duration * 0.35, 0.65),
      transitionIn: 'fade' as const,
      fadeOut: Math.min(i.duration * 0.35, 0.65),
      transitionOut: 'fade' as const,
    }
  if (style === 'zoom in')
    rows = [
      [0, { scale: k }],
      [1, { scale: k * (1 + a) }],
    ]
  else if (style === 'zoom out')
    rows = [
      [0, { scale: k * (1 + a) }],
      [1, { scale: k }],
    ]
  else if (style === 'pulse')
    rows = [
      [0, { scale: k }],
      [0.5, { scale: k * (1 + a) }],
      [1, { scale: k }],
    ]
  else if (style === 'spin')
    rows = [
      [0, { rotation: i.rotation }],
      [1, { rotation: i.rotation + 360 }],
    ]
  else if (style === 'bounce')
    rows = [
      [0, { y }],
      [0.3, { y: y - h * a }],
      [0.55, { y }],
      [0.78, { y: y - h * a * 0.4 }],
      [1, { y }],
    ]
  else if (style === 'slide up')
    rows = [
      [0, { y: y + h * a * 1.9, opacity: 0 }],
      [0.25, { y, opacity: i.opacity }],
      [1, { y }],
    ]
  else if (style === 'drift')
    rows = [
      [0, { x: x - w * a * 0.2, y: y - h * a * 0.25, scale: k * (1 + a) }],
      [1, { x: x + w * a * 0.35, y: y + h * a * 0.22, scale: k * (1 + a) }],
    ]
  else {
    const dx = w * a * (style === 'pan left' ? 1 : -1) * 0.4
    rows = [
      [0, { x: x + dx, scale: k * (1 + a) }],
      [1, { x: x - dx, scale: k * (1 + a) }],
    ]
  }
  // Replace only the animated axes. Existing opacity or volume automation survives a new zoom.
  const axes = new Set(rows.flatMap(([, values]) => Object.keys(values)))
  const keys = (i.keys || [])
    .map((key) => ({
      ...key,
      values: Object.fromEntries(Object.entries(key.values).filter(([axis]) => !axes.has(axis))),
    }))
    .filter((k) => Object.keys(k.values).length)
  return rows.reduce<Item>(
    (layer, [ratio, values]) =>
      setKey(layer, i.start + ratio * i.duration, fps, values, style === 'spin' ? 'linear' : 'smooth'),
    { ...i, keys },
  )
}

const words = (id: string) => id.replaceAll('-', ' ')
function withEffect(d: Doc, i: Item, op: Extract<Operation, { op: 'effect' }>): Item {
  const { name, remove, amount } = op
  if (name === 'all') {
    if (!remove) throw Error('Name one effect to add, for example a glow or an outline.')
    return d.kind === 'video' ? { ...i, looks: undefined } : { ...i, effects: undefined, shadow: 0 }
  }
  if (d.kind === 'video') {
    if (!(clipEffects as readonly string[]).includes(name))
      throw Error('That effect is for pictures in Photo. In Video, try glow, glitch, shake, film or tape.')
    const type = name as ClipEffect
    if (i.type === 'audio') throw Error('Choose a picture, a clip or a title for this effect.')
    const rest = (i.looks || []).filter((e) => e.type !== type)
    const old = i.looks?.find((e) => e.type === type)
    const looks = remove ? rest : [...rest, { ...old, type, amount: amount ?? old?.amount ?? 0.5 }]
    return { ...i, looks: looks.length ? looks : undefined }
  }
  if (d.kind !== 'photo') throw Error('Open the picture in Photo to add effects to it.')
  if (!(effectNames as readonly string[]).includes(name))
    throw Error('That effect is for clips in Video. In Photo, try an outline, glow, bevel or gradient.')
  if (i.type === 'adjust') throw Error('Choose a picture, a shape or text for this effect.')
  const key = name as EffectName
  if (remove) {
    const { [key]: _gone, ...effects } = i.effects || {}
    return { ...i, effects: Object.keys(effects).length ? effects : undefined }
  }
  const next: Record<string, unknown> = {
    ...(i.effects?.[key] ?? newEffect(key, i)),
    off: undefined,
  }
  if (op.size !== undefined && 'size' in next) next.size = op.size
  if (amount !== undefined) next[key === 'bevel' ? 'lightOpacity' : 'opacity'] = amount
  if (op.color) next[key === 'bevel' ? 'light' : 'color'] = op.color
  if (key === 'gradient') {
    const colors = op.colors ?? (op.color ? [i.color, op.color] : undefined)
    if (colors)
      next.stops = colors.map((color, n) => ({
        pos: n / (colors.length - 1),
        color,
        alpha: 1,
      }))
    delete next.color
  }
  return { ...i, effects: { ...i.effects, hidden: undefined, [key]: next } }
}
const plain: Record<string, string> = {
  strokeColor: 'outline color',
  fadeIn: 'fade in',
  fadeOut: 'fade out',
  audioIn: 'sound fades in',
  audioOut: 'sound fades out',
  w: 'width',
  h: 'height',
  flipX: 'mirror',
  flipY: 'upside-down mirror',
  leading: 'line spacing',
  tracking: 'letter spacing',
  textBox: 'text background',
  fade: 'faded film',
  mono: 'black and white',
  split: 'color split',
  invert: 'negative',
}
const readable = (key: string) =>
  plain[key] ?? key.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase()).replace(/ x$| y$/, '')
/** What a color change does, in words and signed amounts. */
function lookText(a: Extract<Operation, { op: 'look' }>) {
  const parts = Object.entries(a.values || {}).map(([k, v]) =>
    typeof v === 'number'
      ? readable(k) +
        (['mono', 'invert'].includes(k) && v === 100
          ? ''
          : ' ' + (a.relative && v > 0 ? '+' : '') + Number(v.toFixed(2)))
      : readable(k),
  )
  const text = [a.preset && a.preset + ' look', ...parts].filter(Boolean).join(', ') || 'Color grade'
  return text[0].toUpperCase() + text.slice(1)
}
function propsText(props: Props) {
  const entries = Object.entries(props).filter(
    ([k, v]) =>
      v !== undefined &&
      !(props.shadow !== undefined && /^shadow./.test(k)) &&
      !(props.fadeIn && k === 'transitionIn' && v === 'fade') &&
      !(props.fadeOut && k === 'transitionOut' && v === 'fade') &&
      !(k === 'audioIn' && v === props.fadeIn) &&
      !(k === 'audioOut' && v === props.fadeOut),
  )
  return (
    'Set ' +
    entries
      .map(([k, v]) => {
        if (k === 'text') return 'the words to “' + String(v).slice(0, 60) + '”'
        if (v === true) return readable(k) + ' on'
        if (v === false) return readable(k) + ' off'
        if (k === 'opacity' || k === 'volume') return k + ' to ' + Math.round(Number(v) * 100) + '%'
        const seconds = /^(?:fade|audio)(?:In|Out)$/.test(k) || k === 'duration' || k === 'start'
        const value = typeof v === 'object' ? '' : ' to ' + String(v).slice(0, 35)
        return readable(k) + value + (seconds ? ' s' : '')
      })
      .join(', ')
  )
}
/** The cuts that a request for a transition means. */
function chosenCuts(d: Doc, picked: Item[], all: boolean | undefined, time: number) {
  const every = d.lanes.flatMap((l) => cuts(d, l.id)),
    pictures = every.filter(([a, b]) => [a, b].some((i) => i.type === 'video' || i.type === 'image'))
  // “All the clips” means the pictures, not the titles above them.
  const list = all && pictures.length ? pictures : every
  if (all || !list.length) return list
  const ids = new Set(picked.map((i) => i.id))
  if (ids.size > 1) return list.filter(([a, b]) => ids.has(a.id) && ids.has(b.id))
  if (ids.size) {
    const after = list.find(([a]) => ids.has(a.id))
    return after ? [after] : list.filter(([, b]) => ids.has(b.id)).slice(0, 1)
  }
  return [...list].sort((p, q) => Math.abs(p[1].start - time) - Math.abs(q[1].start - time)).slice(0, 1)
}

function gradeFor(i: Item, op: Extract<Operation, { op: 'look' }>) {
  const key = op.preset && Object.keys(looks).find((k) => k.toLowerCase() === op.preset!.toLowerCase())
  if (op.preset && !key) throw Error('Unknown color preset. Try Daybreak, Noir, Cobalt or Super 8.')
  const grade: Grade = { ...(key ? looks[key] : i.grade) }
  for (const [k, value] of Object.entries(op.values || {})) {
    const old = grade[k as keyof Grade]
    Object.assign(grade, {
      [k]: op.relative && typeof value === 'number' && typeof old === 'number' ? old + value : value,
    })
  }
  return { ...i, grade }
}

function properties(d: Doc, i: Item, props: Props & Pick<Item, 'styles'>, time: number) {
  if (props.text != null && !['text', 'caption', 'note', 'tasks'].includes(i.type))
    throw Error('Select editable text or ask to add a new title.')
  if (
    d.kind !== 'video' &&
    Object.keys(props).some((k) =>
      [
        'start',
        'offset',
        'volume',
        'pan',
        'muted',
        'audioIn',
        'audioOut',
        'transitionIn',
        'transitionOut',
      ].includes(k),
    )
  )
    throw Error('Choose a clip in Video for time and audio changes.')
  if (i.source && d.kind === 'video') {
    const src = d.sources.find((x) => x.id === i.source)
    if (
      src?.duration &&
      sourceEnd({
        ...i,
        offset: props.offset ?? i.offset,
        duration: props.duration ?? i.duration,
      }) >
        src.duration + 0.02
    )
      throw Error(
        'That would extend a clip past its source. Choose a shorter duration or use a speed change.',
      )
  }
  let out = i
  if (i.styles && i.type === 'text') {
    const { text, ...look } = props
    props = { ...props, ...restyleAll(i, look as Partial<Item>) }
    if (text !== undefined) props.styles = retext({ ...i, styles: props.styles }, text)
  }
  if (props.w || props.h) out = sized(i, props.w || i.w, props.h || i.h, false)
  out = d.kind === 'video' ? modify(out, props, time, d.fps, false) : { ...out, ...props }
  if (props.text !== undefined && i.shotLabel) out.shotLabel = undefined
  if (i.type === 'tasks' && props.text !== undefined) Object.assign(out, checklist(i, props.text, nano))
  return out
}
function storyboard(d: Doc, shots: string[], duration = 3) {
  const visible = d.items.filter((i) => !i.hidden && !i.from)
  const area = visible.length ? enclose(visible.map(bounds)) : { x: 0, y: -100, w: 0, h: 0 }
  const begin = 1 + Math.max(0, ...d.items.map((i) => i.order || 0))
  const rows = shots.flatMap((text, k) => {
    const pos = {
      x: area.x + 400 + (k % 3) * 864,
      y: area.y + area.h + 325 + Math.floor(k / 3) * 555,
    }
    const count = String(k + begin).padStart(2, '0'),
      color = ['#ffb08a', '#bfafff', '#a6e6d2', '#f9d787'][k % 4]
    const name = 'Shot ' + count
    const group = nano()
    return [
      item('frame', name, {
        ...pos,
        w: 800,
        h: 450,
        order: k + begin,
        duration,
        shot: { direction: text.slice(0, 4000) },
      }),
      item('shape', name + ' background', {
        ...pos,
        group,
        w: 800,
        h: 450,
        color: '#282932',
        shape: 'box',
      }),
      item('text', name + ' number', {
        x: pos.x - 280,
        y: pos.y - 141,
        w: 135,
        h: 57,
        group,
        font: 'IBM Plex Mono',
        align: 'left',
        size: 30,
        weight: 500,
        text: count + '  /',
        color,
      }),
      item('text', name + ' direction', {
        ...pos,
        group,
        w: 697,
        h: 250,
        font: 'Space Grotesk Variable',
        weight: 600,
        align: 'left',
        size: clamp(1600 / Math.max(10, text.length), 21, 64),
        text: text.slice(0, 500),
        color: '#fff5e3',
      }),
      item('shape', name + ' line', {
        x: pos.x - 237,
        y: pos.y + 172,
        group,
        w: 220,
        h: 5,
        color,
        shape: 'box',
      }),
    ]
  })
  return rows
}
function targets(source: Doc, d: Doc, value: Target, selected: string[]) {
  const key = value ?? 'selection'
  if (key === 'all') return d.items
  if (key === 'text') return d.items.filter((i) => i.type === 'text' || i.type === 'caption')
  if (key === 'images') return d.items.filter((i) => i.type === 'image')
  if (key === 'footage') return d.items.filter((i) => i.type === 'video')
  if (key === 'audio') return d.items.filter((i) => i.type === 'audio')
  if (key === 'selection') return d.items.filter((i) => selected.includes(i.id))
  const ids = (Array.isArray(key) ? key : [key]).map((n) => source.items[n - 1]?.id)
  return d.items.filter((i) => ids.includes(i.id))
}
export function planChanges(source: Doc, initial: string[], playhead: number, plan: Plan): Change {
  const parsed = visualPlan.safeParse(plan)
  if (!parsed.success)
    throw Error(
      'That plan contains an unsupported value. Try a smaller adjustment or describe it differently.',
    )
  let d = source,
    selection = initial,
    time = playhead
  const steps: string[] = []
  const select = (rows: Item[]) => {
    selection = rows.map((i) => i.id)
  }
  let count = 0
  for (const a of parsed.data.actions) {
    const face =
      'font' in a ? a.font : 'props' in a && a.props && 'font' in a.props ? a.props.font : undefined
    if (face && !isBuiltinFont(face) && !addedFonts(d).has(face))
      throw Error('“' + face + '” isn’t in this project yet. Choose it for a text layer first.')
    if (d.kind !== 'video' && videoOps.has(a.op)) throw Error('Open Video to make timeline edits.')
    if (a.op === 'background') {
      d = { ...d, background: a.color }
      steps.push('Set the background to ' + a.color)
      continue
    }
    if (a.op === 'resize') {
      d = resizeDoc(d, a.width, a.height, a.fit || 'contain')
      steps.push('Resize to ' + a.width + ' × ' + a.height + ' · ' + (a.fit || 'contain'))
      continue
    }
    if (a.op === 'artboard') {
      if (d.kind !== 'photo') throw Error('Create an artboard in Photo.')
      const { op, ...rect } = a
      d = {
        ...d,
        artboards: [...(d.artboards || []), { ...rect, id: nano() }],
      }
      steps.push('Create artboard · ' + a.name)
      continue
    }
    if (a.op === 'asset') {
      const result = placeAsset(d, time, a)
      d = result.doc
      select(result.rows)
      steps.push('Place ' + result.asset.name + ' · ' + result.rows.length + ' layers')
      continue
    }
    if (a.op === 'range') {
      if (d.kind !== 'video' || a.to > getTime(d) + 1 / d.fps)
        throw Error('Choose a range on the video timeline.')
      const edit = editRange(d, frame(a.from, d.fps), frame(a.to, d.fps), a.mode)
      d = edit.doc
      selection = edit.selected
      time = a.mode === 'Keep' ? 0 : Math.min(a.from, getTime(d))
      steps.push(a.mode + ' ' + a.from + '–' + a.to + ' s across unlocked lanes')
      continue
    }
    if (a.op === 'add') {
      const { doc, row } = newItem(d, a, time, count++)
      d = doc
      select([row])
      steps.push('Add ' + row.type + ' · ' + row.name)
      continue
    }
    if (a.op === 'story') {
      if (d.kind !== 'board') throw Error('Create a storyboard in Boards.')
      const shots = storyboard(d, a.shots, a.duration)
      d = { ...d, items: [...d.items, ...shots] }
      select(shots.filter((i) => i.type === 'frame'))
      steps.push('Create ' + a.shots.length + ' storyboard frames with editable titles')
      continue
    }
    if (a.op === 'idea') {
      const ref = source.items[a.from - 1],
        card = ref && d.items.find((i) => i.id === ref.id)
      if (d.kind !== 'board' || !card || card.hidden || card.from)
        throw Error('Choose a visible source card for this idea.')
      const b = bounds(card)
      const x =
        Math.max(
          ...d.items
            .filter((i) => !i.from && !i.hidden)
            .map((i) => {
              const r = bounds(i)
              return r.x + r.w
            }),
        ) + 240
      const note = item('note', a.name, {
        text: a.text,
        x,
        y: b.y + b.h / 2,
        w: 360,
        h: 300,
        color: '#c6e9ff',
        size: 19,
      })
      const link = item('path', 'Idea source', {
        from: card.id,
        to: note.id,
        color: '#a2d7f2',
        arrow: true,
        outline: 4,
      })
      d = { ...d, items: [...d.items, link, note] }
      select([note])
      steps.push('Connect idea “' + a.name + '” to ' + card.name)
      continue
    }
    if (a.op === 'connect') {
      if (d.kind !== 'board') throw Error('Connections are available in Boards.')
      const from = source.items[a.from - 1],
        to = source.items[a.to - 1]
      if (!from || !to || from === to || ![from, to].every((q) => d.items.some((i) => i.id === q.id)))
        throw Error('Choose two different cards to connect.')
      const connector = item('path', 'Connection', {
        from: from.id,
        to: to.id,
        color: a.color || '#c4ceea',
        arrow: true,
        outline: 4,
      })
      d = { ...d, items: [...d.items, connector] }
      select([connector])
      steps.push('Connect ' + from.name + ' to ' + to.name)
      continue
    }
    if (a.op === 'lane') {
      const lane = d.lanes[a.number - 1]
      if (!lane || lane.locked) throw Error('Choose an unlocked track in this timeline.')
      const { op, number, ...settings } = a
      d = {
        ...d,
        lanes: d.lanes.map((l) => (l === lane ? { ...l, ...settings } : l)),
      }
      steps.push('Adjust ' + Object.keys(settings).join(', ') + ' on ' + lane.name)
      continue
    }
    if (a.op === 'marker') {
      const at = frame(a.at ?? time, d.fps)
      d = {
        ...d,
        markers: [...d.markers, { id: nano(), name: a.name, at, color: a.color || '#ecb877' }].sort(
          (p, q) => p.at - q.at,
        ),
      }
      steps.push('Add “' + a.name + '” at ' + timecode(at, d.fps))
      continue
    }
    if (a.op === 'sequence') {
      const { op, ...settings } = a
      d = { ...d, ...settings }
      steps.push('Update sequence ' + Object.keys(settings).join(', '))
      continue
    }
    if (a.op === 'title') {
      const lane = ensureLane(d, 'title')
      const rows = makeTitle(lane.d, a.style, frame(a.at ?? time, d.fps), lane.track.id)
      const lines = rows.filter((i) => i.type === 'text')
      // The largest line is the one that people mean by “the title”.
      const main = lines.reduce((p, q) => ((q.size || 0) > (p.size || 0) ? q : p))
      if (a.text) main.text = a.text
      const second = lines.find((i) => i !== main)
      if (second && a.subtitle) second.text = a.subtitle
      d = { ...lane.d, items: [...lane.d.items, ...rows] }
      select(rows)
      time = main.start + Math.min(1.5, main.duration / 2)
      steps.push(
        'Add ' + a.style.toLowerCase() + ' title “' + (main.text || '').split('\n')[0].slice(0, 60) + '”',
      )
      continue
    }
    if (a.op === 'transition') {
      const picked =
        a.target && a.target !== 'selection'
          ? targets(source, d, a.target, selection)
          : d.items.filter((i) => selection.includes(i.id))
      const pairs = chosenCuts(d, picked, a.all, time)
      if (!pairs.length)
        throw Error('A transition needs two clips that touch on the same track. Move them together first.')
      let moved = 0
      for (const [before, after] of pairs) {
        const next = join(d, before.id, after.id, a.style, a.seconds ?? 0.6)
        d = next.doc
        moved += next.moved
      }
      const at = d.items.find((i) => i.id === pairs[0][1].id)!
      select([at])
      time = at.start + (at.fadeIn || 0) / 2
      steps.push(
        (a.style === 'none' ? 'Remove the transition' : transitionName(a.style)) +
          (pairs.length > 1
            ? ' on ' + pairs.length + ' cuts'
            : ' between “' + pairs[0][0].name + '” and “' + pairs[0][1].name + '”') +
          (moved > 0.01 ? ' · later clips move ' + moved.toFixed(1) + ' s earlier' : ''),
      )
      continue
    }
    const list = targets(source, d, a.target, selection)
    let rows = list.filter((i) => unlocked(d, i))
    if (a.op === 'look') {
      rows = rows.filter((i) => i.type !== 'audio' && i.type !== 'frame' && !i.from)
      // A locked picture stays as it is. Its new color goes on a layer right above it.
      const under = rows.length ? undefined : list.filter((i) => i.type !== 'audio' && !i.from).at(-1)
      if (!rows.length && (under || !a.target || a.target === 'selection') && d.kind !== 'board') {
        const { doc, row } = newItem(
          d,
          {
            op: 'add',
            type: 'adjust',
            props: { name: a.preset || 'Color adjustment' },
          },
          time,
          0,
        )
        rows = [row]
        d = doc
        if (under && d.kind === 'photo') {
          const rest = d.items.filter((i) => i !== row)
          rest.splice(rest.findIndex((i) => i.id === under.id) + 1, 0, row)
          d = { ...d, items: rest }
        }
      }
    }
    if (!rows.length)
      throw Error(
        list.length
          ? 'That is locked, or this change doesn’t suit it. Unlock it or choose something else first.'
          : 'Choose a layer or card first, then try again.',
      )
    select(rows)
    const label = rows.length === 1 ? '“' + rows[0].name + '”' : rows.length + ' items'
    const change = (fn: (i: Item) => Item, what: string) => {
      const updated = rows.map(fn)
      d = replaceItems(d, updated)
      steps.push(what + ' · ' + label)
    }
    switch (a.op) {
      case 'effect': {
        const name = a.name === 'all' ? 'all effects' : (effectLabels[a.name as EffectName] ?? words(a.name))
        const label = d.kind === 'video' ? words(a.name === 'all' ? 'all effects' : a.name) : name
        change((i) => withEffect(d, i, a), (a.remove ? 'Remove ' : 'Add ') + label.toLowerCase())
        break
      }
      case 'smart': {
        if (d.kind !== 'photo') throw Error('Open the picture in Photo to use smart objects.')
        if (a.release) {
          const packed = rows.filter((i) => i.smart)
          if (!packed.length) throw Error('Choose a smart object to release.')
          const freed: Item[] = []
          for (const i of packed) {
            const result = releaseItems(d, i)
            d = result.doc
            freed.push(...result.items)
          }
          select(freed)
          steps.push('Release smart object · ' + label)
        } else {
          if (!canWrap(rows)) throw Error('Choose unlocked layers. Adjustment layers stay outside.')
          const result = wrapItems(d, selection)
          d = result.doc
          select([result.layer])
          steps.push('Make a smart object · ' + label)
        }
        break
      }
      case 'ramp': {
        const clips = rows.filter((i) => i.type === 'video' || i.type === 'audio')
        if (!clips.length) throw Error('Choose a video clip for a speed ramp.')
        for (const { id } of clips) {
          const i = d.items.find((q) => q.id === id)!
          const next = setRamp(i, a.shape === 'None' ? undefined : shapeRamp(i, a.shape as RampShape, nano))
          if (end(next) > 86400) throw Error('That would make the clip too long.')
          const doc = d
          d = {
            ...doc,
            items: follow(doc.items, i, next, (q) => unlocked(doc, q)),
          }
        }
        select(d.items.filter((i) => clips.some((c) => c.id === i.id)))
        steps.push(
          (a.shape === 'None' ? 'Remove the speed ramp' : 'Speed ramp “' + a.shape + '”') + ' · ' + label,
        )
        break
      }
      case 'schedule': {
        const card = rows[0]
        if (d.kind !== 'board' || rows.length !== 1 || !['tasks', 'frame'].includes(card.type))
          throw Error('Select one checklist or storyboard frame.')
        const id = card.type === 'frame' ? 'shot' : a.line ? tasks(card)[a.line - 1]?.id : undefined
        const job = work(d).find((j) => j.card === card.id && j.id === id)
        if (!job) throw Error('Choose a nonempty task by line number, for example “Assign task 2 to Sam”.')
        const { op, target, line, ...changes } = a
        if (!Object.keys(changes).length) throw Error('Specify an assignee, due date, priority or stage.')
        d = changeJob(d, job, changes)
        steps.push(job.label + ' · ' + Object.values(changes).join(' · '))
        break
      }
      case 'ease':
        change(
          (i) => {
            if (track(i, a.channel).length < 2)
              throw Error('Create at least two ' + channelNames[a.channel] + ' keys first.')
            return { ...i, keys: shapeAll(i, a.channel, a.style) }
          },
          channelNames[a.channel] + ' · ' + a.style,
        )
        break
      case 'look':
        change((i) => gradeFor(i, a), lookText(a))
        break
      case 'set':
        change((i) => properties(d, i, a.props, time), propsText(a.props))
        break
      case 'move':
        change(
          (i) =>
            properties(
              d,
              move(i, a.x || 0, a.y || 0),
              {
                ...(a.rotate ? { rotation: i.rotation + a.rotate } : {}),
                ...(a.scale ? { scale: i.scale * a.scale } : {}),
              },
              time,
            ),
          [
            a.x || a.y ? 'Move ' + (a.x || 0) + ', ' + (a.y || 0) + ' px' : '',
            a.scale ? 'Scale ' + Math.round(a.scale * 100) + '%' : '',
            a.rotate ? 'Rotate ' + a.rotate + '°' : '',
          ]
            .filter(Boolean)
            .join(', '),
        )
        break
      case 'align': {
        const reference = rows.length === 1 ? { x: 0, y: 0, w: d.width, h: d.height } : undefined
        const updated =
          a.how === 'both'
            ? alignItems(alignItems(rows, 'center', reference), 'middle', reference)
            : alignItems(rows, a.how, reference)
        d = replaceItems(d, updated)
        steps.push('Align ' + a.how + ' · ' + label)
        break
      }
      case 'order':
        d = { ...d, items: reorder(d.items, selection, a.how) }
        steps.push('Move ' + label + ' ' + a.how)
        break
      case 'group': {
        const group = a.release ? undefined : nano()
        change((i) => ({ ...i, group }), a.release ? 'Ungroup' : 'Group')
        break
      }
      case 'grid': {
        const cols = a.columns || Math.ceil(Math.sqrt(rows.length)),
          gap = a.gap ?? 32
        const boxes = rows.map(bounds)
        const b = enclose(boxes)
        const width = Math.max(...boxes.map((x) => x.w)),
          height = Math.max(...boxes.map((x) => x.h))
        let k = 0
        change(
          (i) => {
            const col = k % cols,
              row = Math.floor(k / cols)
            k++
            return move(
              i,
              b.x + col * (width + gap) + width / 2 - i.x,
              b.y + row * (height + gap) + height / 2 - i.y,
            )
          },
          'Arrange in ' + cols + ' columns',
        )
        break
      }
      case 'repeat': {
        const copies = repeatItems(d, rows, a)
        d = { ...d, items: [...d.items, ...copies] }
        select(copies)
        steps.push('Repeat ' + label + ' × ' + a.copies)
        break
      }
      case 'duplicate': {
        const video = d.kind === 'video'
        const width = video ? Math.max(...rows.map(end)) - Math.min(...rows.map((i) => i.start)) : 0
        const copies = copyItems(rows, a.x ?? (video ? 0 : 26), a.y ?? (video ? 0 : 26)).map((i) => ({
          ...i,
          start: i.start + width,
        }))
        d = { ...d, items: [...d.items, ...copies] }
        select(copies)
        steps.push('Duplicate ' + label)
        break
      }
      case 'remove':
        d =
          d.kind === 'video'
            ? removeClips(d, selection, a.ripple)
            : {
                ...d,
                items: d.items.filter(
                  (i) =>
                    !selection.includes(i.id) &&
                    !(i.from && selection.includes(i.from)) &&
                    !(i.to && selection.includes(i.to)),
                ),
              }
        selection = []
        steps.push('Remove ' + label)
        break
      case 'split': {
        const at = frame(a.at ?? time, d.fps)
        const cut = split(d, selection, at)
        if (!cut.ids.length) throw Error('Place the cut inside a selected clip.')
        d = cut.doc
        selection = cut.ids
        time = at
        steps.push('Split ' + label + ' at ' + timecode(at, d.fps))
        break
      }
      case 'trim':
        change((i) => {
          const from = a.from === undefined ? i.start : frame(a.from, d.fps),
            to = a.to === undefined ? end(i) : frame(a.to, d.fps)
          if (from >= to) throw Error('The trim end must come after its start.')
          return trim(
            i,
            from,
            to,
            d.fps,
            d.sources.find((s) => s.id === i.source),
          )
        }, 'Trim clip')
        break
      case 'speed':
        change((i) => changeSpeed(i, a.value), 'Change speed to ' + a.value + '×')
        break
      case 'key':
        change(
          (i) => {
            if (a.at < i.start || a.at > end(i)) throw Error('Set the keyframe inside the selected clip.')
            return setKey(i, a.at, d.fps, a.values, a.ease)
          },
          'Keyframe at ' + timecode(a.at, d.fps),
        )
        time = a.at
        break
      case 'animate':
        change((i) => animate(i, a, d.fps), 'Animate ' + a.style)
        break
    }
    if (d.items.length > 3000) throw Error('That would exceed the project layer limit.')
  }
  if (d !== source) {
    const check = docSchema.safeParse(d)
    if (!check.success)
      throw Error(
        'The proposed ' +
          String(check.error.issues[0].path.at(-1) || 'edit') +
          ' is outside the supported range. Try a smaller edit.',
      )
    const selected = d.items.find((i) => selection.includes(i.id))
    if (selected && d.kind === 'video' && (selected.start > time || end(selected) <= time))
      time = selected.start
  }
  return { doc: d, selection, steps, time }
}
