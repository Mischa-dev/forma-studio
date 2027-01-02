// Photo, Video and Boards in code form. `readDoc` turns what the code said into real
// layers and clips. `docCode` in printDoc.ts goes the other way, from the same starting points.
import svgPath from 'svgpath'
import { caption } from '../video/timedText'
import { mapCurves, curveBounds } from '../vector/curves'
import { parseD } from '../vector/svgPaths'
import { makeVector } from '../vector/shapes'
import { newEffect } from '../suite/effectModel'
import { fields as jobFields } from '../board/planner/jobs'
import type { Job } from '../board/planner/schema'
import { kits } from '../suite/identity'
import {
  clamp, colorHexOf, docSchema, effectNames, fit, item, lane as newLane,
  type Contour, type Doc, type Ink, type Item, type Lane, type Source,
} from '../suite/model'
import { digest, type Labels } from './ids'
import { isObject } from './merge'
import { fillIds, hint, type Problem } from './schema'
import { pngFile, wavFile, wavPeaks } from './media'
import { colorFor, overlay } from './song'
import type { NewFile } from './index'

type Obj = Record<string, unknown>
export type Stage = { kind: Doc['kind']; width: number; height: number }

const text = (v: unknown) => (typeof v === 'string' ? v : '')
/**
 * What a layer looks like before the code says anything about it. It depends only
 * on the stage and the layer's own words, so that reading and printing agree.
 */
export function layerBase(row: Obj, stage: Stage, source?: Source, order = 1): Obj {
  const { width: W, height: H, kind } = stage
  const type = row.type as Item['type'],
    n = Math.min(W, H)
  const { id: _, name: __, ...base } = item(type, '', { x: W / 2, y: H / 2, w: W * 0.4, h: H * 0.4 }) as Obj & { id: string; name: string }
  const words = text(row.text),
    lines = words.split('\n').length
  if (type === 'text') {
    const size = Math.round(clamp(Math.min((W * 1.25) / Math.max(4, words.length), n * 0.12), 1, 600))
    Object.assign(base, {
      w: Math.round(W * 0.86), h: Math.round(((row.size as number) ?? size) * ((row.leading as number) || 1.14) * lines * 1.08), size,
      font: 'Space Grotesk Variable', weight: 650, color: '#faf8f1', align: 'center',
    })
  } else if (type === 'caption') {
    const { id: _, name: __, lane: ___, text: ____, ...look } = caption({ width: W, height: H } as Doc, '', '', 0)
    Object.assign(base, look)
  } else if (type === 'path' && row.from) Object.assign(base, { x: 0, y: 0, w: 400, h: 300, color: '#c4ceea', arrow: true, outline: 4 })
  else if (type === 'shape') Object.assign(base, { color: '#a392ff', shape: 'box' })
  else if (type === 'adjust' || type === 'draw') Object.assign(base, { w: W, h: H })
  else if (type === 'motion') {
    const full = ['particles', 'ribbon'].includes(text(row.motion))
    Object.assign(base, { w: full ? W : W * 0.53, h: full ? H : H * 0.17, color: '#ccff77', motion: 'spectrum', density: 64 })
  } else if (type === 'note') Object.assign(base, { w: 424, h: 282, color: '#ffc49f', size: 24 })
  else if (type === 'tasks') {
    const count = Array.isArray(row.jobs) ? row.jobs.length : lines
    Object.assign(base, { w: 490, h: 135 + count * 50, color: '#30343c', size: 22 })
  } else if (type === 'palette') Object.assign(base, { w: 670, h: 185, color: '#30343c' })
  else if (type === 'link') Object.assign(base, { w: 440, h: 150, color: '#30343c' })
  else if (type === 'frame') Object.assign(base, { w: 800, h: 450, order })
  else if (type === 'smart' && isObject(row.smart)) Object.assign(base, { w: row.smart.width, h: row.smart.height })
  if (source && (type === 'image' || type === 'video')) {
    Object.assign(base, fit(source.width || W, source.height || H, W, H))
    if (row.w !== undefined && row.h === undefined) base.h = ((row.w as number) * (base.h as number)) / (base.w as number)
    if (row.h !== undefined && row.w === undefined) base.w = ((row.h as number) * (base.w as number)) / (base.h as number)
  }
  if (source && kind !== 'photo' && (type === 'video' || type === 'audio') && source.duration)
    base.duration = Math.max(0.001, (source.duration - ((row.offset as number) || 0)) / ((row.speed as number) || 1))
  // Footage that plays at another speed keeps its pitch unless it says otherwise.
  if ((type === 'video' || type === 'audio') && ((row.speed ?? 1) !== 1 || row.ramp)) base.holdPitch = true
  return base
}
export const windowBase = { shape: 'Ellipse', effect: 'Blur', strength: 1, feather: 0.2 }
export const windowKeyBase = { at: 0, x: 0.5, y: 0.5, w: 0.5, h: 0.5, angle: 0 }
export const strokeBase = { color: '#ffffff', size: 24, opacity: 1, softness: 0, mode: 'paint' }
export const repairBase = { channel: 'Stereo', low: 0, high: 20000, amount: 0, sensitivity: 0, edge: 0 }

/** Which track of the timeline a clip belongs on when the code doesn't say. */
export function laneFor(type: string, lanes: Pick<Lane, 'id' | 'type' | 'name'>[]) {
  const of = (t: Lane['type']) => lanes.filter((l) => l.type === t)
  if (type === 'audio') return of('audio')[0]
  if (type === 'video' || type === 'image') return of('picture').at(-1) ?? of('title')[0]
  if (type === 'smart' || type === 'adjust' || type === 'draw') return of('picture')[0] ?? of('title')[0]
  return of('title')[0] ?? of('picture')[0]
}

function bytesDigest(name: string, bytes: Uint8Array) {
  let a = 1,
    b = 0,
    c = 0
  for (const x of bytes) {
    a = Math.imul(a ^ x, 0x01000193)
    b = Math.imul(b + x, 0x5bd1e995) ^ (a >>> 15)
    c = (c + (b ^ a)) | 0
  }
  return digest([name, bytes.length, a, b, c].join(':'))
}
/** Colors can be written any way that CSS allows short ones. */
function colors(v: unknown): void {
  if (v === null || typeof v !== 'object') return
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'string' && /color$|^(light|shade|paper|ink|accent|secondary|key|background)$/i.test(k)) (v as Obj)[k] = colorHexOf(x) ?? x
    else if (k !== 'points' && k !== 'contours') colors(x)
  }
}

export async function readDoc(tree: Obj, blobs: Uint8Array[], doc: Doc, prefix: string) {
  const problems: Problem[] = []
  const labels: Labels = new WeakMap()
  const files: NewFile[] = []
  const bad = (where: string, message: string) => void problems.push({ where, message })
  const id = (seed: string) => digest(prefix + seed)
  const out: Obj = { ...tree }
  const list = (key: string) => {
    const v = tree[key]
    if (v === undefined) return []
    if (Array.isArray(v) && v.every(isObject)) return v.map((r) => ({ ...r }) as Obj)
    bad(key, 'must be a list.')
    return []
  }
  const label = (row: Obj, kind: string) => {
    if (row.id === undefined) return
    labels.set(row, kind + ':' + row.id)
    row.id = id(kind + ':' + row.id)
  }
  const stage: Stage = { kind: doc.kind, width: (tree.width as number) ?? doc.width, height: (tree.height as number) ?? doc.height }

  const sources: Source[] = []
  const drawn = new Map<unknown, Source>()
  const sourceOf = (value: unknown, where: string, need?: 'image' | 'video' | 'audio'): Source | undefined => {
    if (isObject(value) && (typeof value.pixels === 'string' || typeof value.wave === 'string')) {
      if (drawn.has(value.blob)) return drawn.get(value.blob)
      const picture = typeof value.pixels === 'string'
      const v = value as { blob: number; w: number; h: number; rate: number; channels: number; seconds: number }
      const name = String(value.pixels ?? value.wave)
      const bytes = picture ? pngFile(blobs[v.blob], v.w, v.h) : wavFile(blobs[v.blob], v.rate, v.channels)
      const source: Source = {
        id: bytesDigest(name, bytes), name: name + (picture ? '.png' : '.wav'), mime: picture ? 'image/png' : 'audio/wav', bytes: bytes.length,
        width: picture ? v.w : 0, height: picture ? v.h : 0, duration: picture ? 0 : v.seconds,
        ...(picture ? {} : { hasAudio: true, peaks: wavPeaks(blobs[v.blob], v.rate, v.channels).slice(0, 4096) }),
      }
      drawn.set(v.blob, source)
      if (!sources.some((s) => s.id === source.id)) {
        sources.push(source)
        files.push({ source, bytes })
      }
      return source
    }
    const want = text(value)
    const plain = (s: string) => s.replace(/\.\w{2,5}$/, '').toLowerCase()
    const found = doc.sources.find((s) => s.id === want) ?? doc.sources.find((s) => s.name === want) ?? doc.sources.find((s) => plain(s.name) === plain(want))
    if (!found) {
      const have = doc.sources.filter((s) => s.mime.startsWith(need || '')).map((s) => s.name)
      bad(where, 'uses the file ' + JSON.stringify(value) + ', which isn’t in this project.' + (hint(want, have) || (have.length ? ' It has ' + have.slice(0, 20).map((n) => JSON.stringify(n)).join(', ') + '.' : ' Add the file to the project first, or draw one with pixels() or wave().')))
    }
    return found
  }

  const lanes = list('lanes').map((l) => {
    label(l, 'lanes')
    const base = newLane((l.type as Lane['type']) ?? 'picture', String(l.name))
    const { id: _, ...rest } = base
    return Object.assign(l, { ...rest, ...l })
  })
  const markers = list('markers').map((m) => Object.assign(m, { color: m.color ?? colorFor(String(m.name)) }))
  if (tree.markers !== undefined) out.markers = markers
  if (isObject(tree.style)) {
    const { name, paper, ink, accent, secondary, display, detail, weight } = kits[0]
    out.style = { name, paper, ink, accent, secondary, display, detail, weight, ...tree.style }
    colors(out.style)
  }

  // A board with no positions lays its cards out in rows, in the order they were made.
  const flow = { x: 0, y: 0, tall: 0 }
  const place = (q: Obj, given: Obj, on: Stage) => {
    if (on.kind !== 'board' || given.x !== undefined || given.y !== undefined || q.from) return
    const w = q.w as number,
      h = q.h as number
    if (flow.x && flow.x + w > on.width) Object.assign(flow, { x: 0, y: flow.y + flow.tall + 64, tall: 0 })
    q.x = 80 + flow.x + w / 2
    q.y = 80 + flow.y + h / 2
    flow.x += w + 64
    flow.tall = Math.max(flow.tall, h)
  }
  let frames = 0
  const groupsNow = new Set(doc.items.flatMap((i) => [i.group, ...(i.nest || []).map((g) => g.id)]))
  const readItem = (given: Obj, on: Stage, inside: string): Obj => {
    const { d, view, matrix, stroke, smartId, ...row } = given
    const where = inside + 'layer “' + row.name + '”'
    let source: Source | undefined
    const type = row.type as Item['type']
    if (row.source !== undefined && row.source !== null) {
      source = sourceOf(row.source, where, type === 'image' || type === 'video' || type === 'audio' ? type : undefined)
      row.source = source?.id
    } else if (['image', 'video', 'audio'].includes(type)) bad(where, 'needs a file. Name one from the project, or draw one with pixels() or wave().')
    if (row.maskSource) row.maskSource = sourceOf(row.maskSource, where, 'image')?.id
    if (type === 'frame') frames++
    let q = overlay(layerBase(row, on, source, frames), row)
    if (type === 'video' && source && !source.mime.startsWith('video/') && source.mime.startsWith('image/')) q.type = 'image'
    if (d !== undefined) {
      try {
        let line = String(d)
        if (Array.isArray(matrix)) line = svgPath(line).matrix(matrix as [number, number, number, number, number, number]).toString()
        q = drawPath(q, row, parseD(line), view as [number, number] | undefined)
      } catch (e) {
        bad(where, 'has a path Forma can’t read. ' + (e as Error).message)
      }
    } else if (type === 'path' && !row.contours && !row.path && !row.from) bad(where, 'needs a path, such as path("Name", "M0 0L100 100").')
    if (stroke !== undefined) bad(where, 'has a stroke Forma can’t read. Use stroke: "#rrggbb" and strokeWidth.')
    for (const key of ['ink', 'strokeInk'] as const) if (isObject(q[key])) q[key] = inkOf(q[key] as Obj, q.w as number, q.h as number)
    if (Array.isArray(q.keys)) q.keys = q.keys.map((k: Obj) => ({ ease: 'smooth', values: {}, ...k }) as Obj).sort((a, b) => Number(a.at) - Number(b.at))
    if (Array.isArray(q.windows))
      q.windows = q.windows.map((m: Obj, i) => {
        const { x, y, w, h, angle, ...rest } = m
        const at = Object.fromEntries(Object.entries({ x, y, w, h, angle }).filter(([, v]) => v !== undefined))
        return {
          ...windowBase, name: 'Mask ' + (i + 1), ...rest,
          keys: ((m.keys as Obj[]) ?? [{}]).map((k) => ({ ...windowKeyBase, ...at, ...k })),
          ...(m.matte ? { matte: sourceOf(m.matte, where)?.id } : {}),
        }
      })
    if (Array.isArray(q.strokes) && !doc.items.some((i) => i.strokes === q.strokes))
      q.strokes = q.strokes.map((s: Obj) => (s.id ? s : { ...strokeBase, ...s, points: ((s.points as unknown[]) || []).map((p) => (Array.isArray(p) ? Object.fromEntries(['x', 'y', 'p', 't', 'a'].flatMap((k, i) => (p[i] === undefined ? [] : [[k, p[i]]]))) : p)) }))
    if (Array.isArray(q.path)) q.path = q.path.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1], ...(p[2] === undefined ? {} : { p: p[2] }) } : p))
    if (Array.isArray(q.ramp)) q.ramp = q.ramp.map((r: Obj) => ({ ease: 'smooth', ...r }))
    if (Array.isArray(q.repair)) q.repair = q.repair.map((r: Obj) => ({ ...repairBase, ...r }))
    if (Array.isArray(q.looks)) q.looks = q.looks.map((l) => (typeof l === 'string' ? { type: l, amount: 0.5 } : l))
    if (Array.isArray(q.jobs)) {
      q.jobs = q.jobs.map((j) => ({ stage: 'To do', ...(typeof j === 'string' ? { name: j } : j) }))
      fillIds(docSchema, { items: [{ name: q.name, jobs: q.jobs }] }, id)
      Object.assign(q, jobFields(q.jobs as Job[]))
    }
    if (isObject(q.effects)) {
      const effects = { ...q.effects }
      for (const key of effectNames) {
        const e = effects[key]
        if (e === true || isObject(e)) effects[key] = { ...newEffect(key, q as unknown as Item), ...(e === true ? {} : e) }
        else if (e === false || e === null) delete effects[key]
      }
      q.effects = effects
    }
    if (isObject(q.develop) && q.develop.negative) q.develop = { ...q.develop, negative: sourceOf(q.develop.negative, where, 'image')?.id }
    if (isObject(q.smart)) {
      const s = q.smart as Obj & { items: Obj[] }
      const on: Stage = { kind: 'photo', width: s.width as number, height: s.height as number }
      q.smart = {
        id: smartId ?? id('smart:' + where), width: s.width, height: s.height,
        ...(s.background ? { background: s.background } : {}),
        items: (s.items || []).map((i) => readItem(i, on, where + ' › ')),
      }
    }
    for (const g of [q, ...((q.nest as Obj[]) || [])]) {
      const key = g === q ? 'group' : 'id'
      if (g[key] && !groupsNow.has(g[key] as string)) g[key] = id('group:' + g[key])
    }
    if (doc.kind === 'video' && !inside) {
      const all = [...lanes, ...(doc.lanes as unknown as Obj[])]
      const want = q.lane
      const track = want === undefined
        ? (laneFor(q.type as string, lanes as unknown as Lane[]) ?? laneFor(q.type as string, doc.lanes))
        : (lanes.find((l) => labels.get(l) === 'lanes:' + want) ?? all.find((l) => l.id === want) ?? all.find((l) => l.name === want))
      if (!track) bad(where, want === undefined ? 'has no track to go on. Make one with lane("Audio", "audio").' : 'is on the track ' + JSON.stringify(want) + ', which isn’t there.' + hint(String(want), all.map((l) => String(l.name))))
      q.lane = track ?? undefined
    }
    if (type === 'shape' && q.fill === true) delete q.fill
    if (!inside) place(q, row, on)
    colors(q)
    if (row.id === undefined) delete q.id
    else label(q, 'items')
    return q
  }
  const items = list('items').map((i) => readItem(i, stage, ''))
  if (tree.lanes !== undefined || lanes.length) out.lanes = lanes
  if (tree.items !== undefined) out.items = items
  if (tree.artboards !== undefined)
    out.artboards = list('artboards').map((a) => {
      label(a, 'artboards')
      const row = Object.assign(a, { x: 0, y: 0, w: stage.width, h: stage.height, ...a })
      if (typeof row.background === 'string') row.background = colorHexOf(row.background) ?? row.background
      return row
    })
  fillIds(docSchema, out, id)

  // Names that point to other layers. Tracks were kept whole until they had an id.
  const every = items.flatMap(function all(i): Obj[] {
    return [i, ...(((i.smart as Obj)?.items as Obj[]) || []).flatMap(all)]
  })
  const find = (want: unknown, where: string) => {
    const near = doc.items as unknown as Obj[]
    const row = items.find((i) => labels.get(i) === 'items:' + want) ?? items.find((i) => i.id === want || i.name === want) ?? near.find((i) => i.id === want) ?? near.find((i) => i.name === want)
    if (!row) bad(where, 'points to the layer ' + JSON.stringify(want) + ', which isn’t there.' + hint(String(want), [...items, ...near].map((i) => String(i.name))))
    return row?.id as string | undefined
  }
  for (const i of every) {
    const where = 'layer “' + i.name + '”'
    if (isObject(i.lane)) i.lane = i.lane.id as string
    if (i.from) i.from = find(i.from, where)
    if (i.to) i.to = find(i.to, where)
    if (isObject(i.shotLabel)) i.shotLabel = { ...i.shotLabel, frame: find(i.shotLabel.frame, where) }
  }
  for (const l of lanes)
    if (isObject(l.sound) && l.sound.duckBy) {
      const by = l.sound.duckBy,
        to = lanes.find((x) => labels.get(x) === 'lanes:' + by || x.name === by) ?? doc.lanes.find((x) => x.id === by || x.name === by)
      if (!to) bad('track “' + l.name + '”', 'ducks under ' + JSON.stringify(by) + ', which isn’t there.')
      l.sound = { ...l.sound, duckBy: to?.id as string | undefined }
    }
  if (isObject(out.score)) out.score = { repeat: true, fade: 1, ...out.score, item: find(out.score.item, 'the soundtrack') }
  for (const a of (out.artboards as Obj[]) || [])
    if (Array.isArray(a.stack)) a.stack = a.stack.map((s) => (typeof s === 'string' ? { id: find(s, 'artboard “' + a.name + '”') } : { ...s, id: find(s.id, 'artboard “' + a.name + '”') }))
  if (sources.length) out.sources = sources
  return { value: out, labels, problems, files }
}

/** Lay a drawing where the code wants it. Without a place or size it stays where it was drawn. */
function drawPath(q: Obj, row: Obj, contours: Contour[], view?: [number, number]): Obj {
  if (!contours.length) throw Error('It is empty.')
  const closed = contours.some((c) => c.closed)
  if (row.fill === undefined) q.fill = closed
  if (row.outline === undefined) q.outline = closed ? 0 : 4
  if (view) {
    const w = (row.w as number) ?? view[0],
      h = (row.h as number) ?? view[1]
    const kx = w / view[0],
      ky = h / view[1]
    return { ...q, w, h, closed, contours: kx === 1 && ky === 1 ? contours : mapCurves(contours, (p) => ({ x: p.x * kx, y: p.y * ky })) }
  }
  if (row.w !== undefined || row.h !== undefined) {
    const b = curveBounds(contours, 0)
    const kx = row.w !== undefined ? (row.w as number) / b.w : (row.h as number) / b.h,
      ky = row.h !== undefined ? (row.h as number) / b.h : kx
    contours = mapCurves(contours, (p) => ({ x: p.x * kx, y: p.y * ky }))
  }
  const { x, y, w, h, contours: rows } = makeVector(contours, '', { outline: q.outline as number, join: q.join as Item['join'], rotation: 0 })
  const own = { ...q, x: row.x ?? x, y: row.y ?? y, w, h, closed, contours: rows }
  return own
}
/** Gradients are placed by their ends, from 0 to 1 across the layer. An angle is easier to write. */
export function inkOf(ink: Obj, w: number, h: number): Ink {
  const { angle = 0, a, b, ...rest } = ink as Obj & { angle?: number }
  const p = (v: unknown) => (Array.isArray(v) ? { x: v[0], y: v[1] } : v) as Ink['a']
  if (a && b) return { ...rest, a: p(a), b: p(b) } as Ink
  if (ink.kind === 'Radial') return { ...rest, a: a ? p(a) : { x: 0.5, y: 0.5 }, b: { x: 1, y: 0.5 } } as Ink
  const t = (Number(angle) * Math.PI) / 180,
    x = Math.cos(t),
    y = Math.sin(t),
    r = (Math.abs(x) * w + Math.abs(y) * h) / 2
  return { ...rest, a: { x: 0.5 - (x * r) / w, y: 0.5 - (y * r) / h }, b: { x: 0.5 + (x * r) / w, y: 0.5 + (y * r) / h } } as Ink
}
