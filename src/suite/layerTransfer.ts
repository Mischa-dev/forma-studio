import { freshGroups, pathOf, withPath } from './groups'
import { scaleCurves } from '../video/animation/curves'
import { type Doc, type Item, type Source, type Point, nano, lane, clamp, docSchema, allItems } from './model'
import { enclose, bounds, middle, copySections } from './geometry'
import { tween, frame } from '../video/timeline'
import type { Workbench } from './workbench'
import { adoptFonts } from './fonts'
import { Files, load } from './storage'

export type Placement = 'Fit canvas' | 'Center selection' | 'Original size'
export type TransferOptions = {
  mode: Placement
  position?: Point
  at: number
  seconds: number
  group: boolean
  markers: boolean
  masters?: boolean
}
const regular = ['image', 'smart', 'shape', 'path', 'draw', 'text']
export function copyable(source: Doc, target: Doc['kind']) {
  return source.items.filter(
    (i) =>
      !i.hidden &&
      (regular.includes(i.type) ||
        i.type === 'caption' ||
        (target === 'video' &&
          source.kind === 'video' &&
          ['audio', 'video', 'motion', 'adjust'].includes(i.type)) ||
        (target === 'board' &&
          source.kind === 'board' &&
          ['note', 'frame', 'palette', 'tasks', 'audio', 'video'].includes(i.type)) ||
        (target === 'photo' && i.type === 'adjust')),
  )
}
export function selectedFiles(source: Doc, items: Item[], masters = false) {
  const needed = new Set(
    allItems(items).flatMap((i) => [
      i.source,
      i.maskSource,
      masters ? i.develop?.negative : undefined,
      ...(i.windows || []).map((m) => m.matte),
    ]),
  )
  return source.sources.filter((s) => needed.has(s.id))
}
function planLanes(source: Doc, items: Item[]) {
  if (source.kind !== 'video')
    return { lanes: [lane('title', source.name.slice(0, 90), '#f7a679')], map: new Map<string, string>() }
  const used = new Set(items.map((i) => i.lane))
  const selected = source.lanes.filter((l) => used.has(l.id))
  const map = new Map(selected.map((l) => [l.id, nano()]))
  const lanes = selected.map((l) => ({
    ...l,
    id: map.get(l.id)!,
    solo: false,
    locked: false,
    sound: l.sound && { ...l.sound, duckBy: l.sound.duckBy ? map.get(l.sound.duckBy) : undefined },
  }))
  return { lanes, map }
}
export function layerPlan(d: Doc, source: Doc, chosen: string[], options: TransferOptions) {
  const ids = new Set(chosen)
  const list = copyable(source, d.kind).filter((i) => ids.has(i.id))
  if (!list.length) throw Error('Choose at least one layer.')
  if (list.length !== ids.size) throw Error('Some of these layers cannot be copied.')
  const sameTimeline = source.kind === 'video' && d.kind === 'video'
  const masters = d.kind === 'photo' && !!options.masters
  const required = selectedFiles(source, list, masters)
  const existing = new Map(d.sources.map((s) => [s.id, s]))
  const sources: Source[] = [],
    mapping = new Map<string, string>()
  for (const asset of required) {
    const found = existing.get(asset.id)
    if (
      found &&
      (found.bytes !== asset.bytes || found.mime !== asset.mime || found.builtin !== asset.builtin)
    )
      throw Error('These projects use different files with the same ID. Import a rendered copy instead.')
    const builtin = asset.builtin ? d.sources.find((s) => s.builtin === asset.builtin) : undefined
    mapping.set(asset.id, found?.id || builtin?.id || asset.id)
    if (!found && !builtin) sources.push({ ...asset, project: undefined })
  }
  const { lanes, map } =
    d.kind === 'video' ? planLanes(source, list) : { lanes: [], map: new Map<string, string>() }
  const at = frame(options.at, d.fps),
    earliest = Math.min(...list.map((i) => i.start)),
    last = Math.max(...list.map((i) => i.start + i.duration))
  if (d.kind === 'video' && at + (sameTimeline ? last - earliest : options.seconds) > 86400)
    throw Error('This sequence would exceed 24 hours.')
  if (lanes.length + d.lanes.length > 64) throw Error('Choose fewer tracks to stay within 64 tracks.')
  if (list.length + d.items.length > 3000 || sources.length + d.sources.length > 500)
    throw Error('Choose fewer layers or media files.')
  const origin = source.kind === 'video' && !sameTimeline ? list.map((i) => tween(i, i.start)) : list
  if (source.kind === 'video' && !sameTimeline)
    origin.sort(
      (a, b) =>
        source.lanes.findIndex((l) => l.id === b.lane) - source.lanes.findIndex((l) => l.id === a.lane),
    )
  const layout = origin.filter((i) => i.type !== 'adjust' && (i.type !== 'audio' || d.kind === 'board'))
  const canvas = { x: 0, y: 0, w: source.width, h: source.height },
    area = layout.length ? enclose(layout.map(bounds)) : canvas
  const box = options.mode === 'Fit canvas' && source.kind !== 'board' ? canvas : area
  const center = middle(box),
    destination = options.position || { x: d.width / 2, y: d.height / 2 }
  const fit = Math.min(d.width / box.w, d.height / box.h)
  const factor =
    options.mode === 'Original size' ? 1 : options.mode === 'Fit canvas' ? fit : Math.min(0.85 * fit, 1)
  const X = (x: number) => destination.x + (x - center.x) * factor
  const Y = (y: number) => destination.y + (y - center.y) * factor
  const S = (scale: number) => clamp(scale * factor, 0.001, 100)
  const idMap = new Map(list.map((i) => [i.id, nano()]))
  const section = copySections(list, idMap)
  const together = options.group && list.length > 1 && d.kind !== 'video' ? nano() : undefined
  const regroup = freshGroups()
  const components = new Map(list.map((i) => [i.component, nano()]))
  const develop = (i: Item) =>
    i.develop && masters ? { ...i.develop, negative: mapping.get(i.develop.negative)! } : undefined
  // Copies that shared their contents still do, apart from those already here.
  const contents = new Map(allItems(list).map((i) => [i.smart?.id, nano()]))
  const inside = (smart: Item['smart']): Item['smart'] =>
    smart && {
      ...smart,
      id: contents.get(smart.id)!,
      items: smart.items.map((i) => ({
        ...i,
        develop: develop(i),
        source: i.source && mapping.get(i.source),
        maskSource: i.maskSource && mapping.get(i.maskSource),
        smart: inside(i.smart),
      })),
    }
  const items = origin.map((i, j): Item => {
    const next: Item = {
      ...withPath(i, pathOf(i).map(regroup)),
      id: idMap.get(i.id)!,
      component: d.kind === 'photo' && i.component ? components.get(i.component) : undefined,
      section: d.kind === 'board' ? section(i.section) : undefined,
      locked: false,
      ...(together ? withPath({}, [{ id: together, name: source.name }, ...pathOf(i).map(regroup)]) : {}),
      sequence: undefined,
      develop: develop(i),
      smart: inside(i.smart),
      source: i.source ? mapping.get(i.source) : undefined,
      maskSource: i.maskSource ? mapping.get(i.maskSource) : undefined,
      lane: lanes.length ? map.get(i.lane || '') || lanes[0].id : undefined,
      x: X(i.x),
      y: Y(i.y),
      scale: S(i.scale),
      start: d.kind === 'video' ? at + (sameTimeline ? i.start - earliest : 0) : 0,
      duration: sameTimeline || d.kind === 'board' ? i.duration : options.seconds,
      clipBelow:
        i.clipBelow && !!j && ids.has(source.items[source.items.findIndex((q) => q.id === i.id) - 1]?.id),
      keys: sameTimeline
        ? i.keys?.map((k) => ({
            ...k,
            id: nano(),
            curves: scaleCurves(k, { x: factor, y: factor, scale: factor }),
            values: {
              ...k.values,
              x: k.values.x !== undefined ? X(k.values.x) : undefined,
              y: k.values.y !== undefined ? Y(k.values.y) : undefined,
              scale: k.values.scale !== undefined ? S(k.values.scale) : undefined,
            },
          }))
        : undefined,
      shotLabel:
        d.kind === 'board' && i.shotLabel && ids.has(i.shotLabel.frame)
          ? { ...i.shotLabel, frame: idMap.get(i.shotLabel.frame)! }
          : undefined,
      shot: d.kind === 'board' ? i.shot : undefined,
      carry: undefined,
      from: undefined,
      to: undefined,
      url: undefined,
    }
    if (i.type === 'caption' && !sameTimeline) {
      next.type = 'text'
      next.lyrics = undefined
    }
    if (i.type === 'adjust' && !i.maskSource && !i.strokes?.length)
      Object.assign(next, { x: d.width / 2, y: d.height / 2, w: d.width, h: d.height, scale: 1 })
    if (!sameTimeline && d.kind !== 'board') {
      next.fadeIn = next.fadeOut = next.audioIn = next.audioOut = 0
      next.transitionIn = next.transitionOut = undefined
      next.offset = 0
      next.speed = 1
      next.ramp = undefined
      next.looks = undefined
    }
    return next
  })
  const marks =
    sameTimeline && options.markers
      ? source.markers
          .filter((m) => m.at >= earliest && m.at <= last)
          .map((m) => ({ ...m, id: nano(), at: at + m.at - earliest }))
      : []
  const doc = {
    ...d,
    items: [...d.items, ...items],
    sources: [...d.sources, ...sources],
    lanes: [...lanes, ...d.lanes],
    markers: [...d.markers, ...marks],
  }
  if (!docSchema.safeParse(doc).success || new Blob([JSON.stringify(doc)]).size > 12 * 1024 * 1024)
    throw Error('This would exceed the project limits. Choose a smaller selection.')
  return { doc, items, sources, lanes, marks, at, destination }
}
export async function copyLayers(
  w: Workbench,
  id: string,
  revision: number,
  source: Doc,
  ids: string[],
  options: TransferOptions,
  signal: AbortSignal,
) {
  if (id === w.s.id) throw Error('Use Duplicate to copy layers within this project.')
  const latest = await load(id, revision)
  if (latest.revision !== revision)
    throw Error('The source changed. Refresh the project list before copying.')
  signal.throwIfAborted()
  const before = w.d
  const plan = layerPlan(before, source, ids, options)
  await w.s.files.borrow(plan.sources, id, signal)
  if (source.fonts) await adoptFonts(source, new Files(id))
  signal.throwIfAborted()
  if (w.d !== before) throw Error('The destination changed. Try copying the selection again.')
  w.s.edit(plan.doc, 'Copy layers')
  w.s.select(plan.items.map((i) => i.id))
  if (w.d.kind !== 'photo') w.tools?.locate?.({ time: plan.at, point: plan.destination })
  await w.s.flush()
  return plan.items.length
}
