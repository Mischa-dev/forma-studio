import { pathD } from '../vector/curves'
import { parseD } from '../vector/svgPaths'
import { pathOf, type Folder } from '../suite/groups'
import { lane as newLane, type Contour, type Doc, type Ink, type Item, type Source } from '../suite/model'
import { Held } from './held'
import { call, differences, js, names, num, Raw, text, tidy, type Printed } from './print'
import { close } from './merge'
import { colorFor } from './song'
import { laneFor, layerBase, repairBase, strokeBase, windowBase, windowKeyBase, type Stage } from './doc'

type Obj = Record<string, unknown>
const withoutId = <T extends { id?: string }>({ id: _, ...rest }: T) => rest
const shapeCalls: Record<string, string> = { box: 'rect', ellipse: 'ellipse', star: 'star', triangle: 'triangle', diamond: 'diamond', polygon: 'polygon' }
const typeCalls: Record<string, string> = { image: 'image', video: 'footage', audio: 'sound', adjust: 'adjust', motion: 'motion', note: 'note', tasks: 'tasks', palette: 'palette', link: 'link', frame: 'frame', text: 'text' }

const inkCode = (ink: Ink) => {
  const even = ink.stops.every((s, i) => s.alpha === 1 && close(s.pos, i / (ink.stops.length - 1)))
  const stops = even ? ink.stops.map((s) => s.color) : ink.stops.map((s) => [s.pos, s.color, ...(s.alpha === 1 ? [] : [s.alpha])])
  return new Raw(call(ink.kind === 'Linear' ? 'linear' : 'radial', [stops, { a: [ink.a.x, ink.a.y], b: [ink.b.x, ink.b.y] }]))
}
/** Path text only says what a curve looks like. Keep the points themselves when that would lose something. */
function pathCode(contours: Contour[]) {
  const d = pathD(contours)
  if (d.length > 6000) return
  const bare = (rows: Contour[]) => rows.map((c) => ({ closed: c.closed, nodes: c.nodes.map(({ smooth: _, ...n }) => n) }))
  try {
    return close(bare(parseD(d)), bare(contours)) ? d : undefined
  } catch {
    return
  }
}

export function docCode(d: Doc): Printed {
  const held = new Held()
  const { version: _, kind, name, width, height, background, fps, bpm, master, items, sources, fonts: __, lanes, markers, artboards, style, score, scripts: ___, ...more } = d
  const files = names(sources)
  const layers = names(items)
  const tracks = names(lanes)
  const pointed = new Set([
    ...items.flatMap((i) => [i.from, i.to, i.shotLabel?.frame]),
    ...(artboards || []).flatMap((a) => (a.stack || []).map((s) => s.id)),
    score?.item,
  ])
  const lines: string[] = []
  const shown = sources.filter((s) => s.mime !== 'application/x-forma-matte')
  if (shown.length) {
    const about = (s: Source) =>
      [s.mime.split('/')[0], s.width ? s.width + ' × ' + s.height : '', s.duration ? num(Math.round(s.duration * 100) / 100) + ' s' : ''].filter(Boolean).join(', ')
    lines.push('// Files: ' + shown.slice(0, 60).map((s) => files.ref(s.id).replace(/\s+/g, ' ') + ' (' + about(s) + ')').join(' · ') + (shown.length > 60 ? ' and ' + (shown.length - 60) + ' more' : ''))
  }
  lines.push(call('canvas', [{ name, width, height, background, ...(kind === 'video' ? { fps, bpm, master } : { fps: fps === 30 ? undefined : fps, bpm: bpm === 120 ? undefined : bpm, master: master === 1 ? undefined : master }), score: score && { ...score, item: layers.ref(score.item) }, ...tidy(more as Obj, held, 'canvas') }]))
  if (style) lines.push(call('style', [style]))
  for (const m of markers) lines.push(call('marker', [m.name, m.at, m.color === colorFor(m.name) ? undefined : m.color]))
  for (const l of lanes) {
    const { id: _, name, type, sound, ...rest } = l
    lines.push(call('lane', [name, type, { id: tracks.label(l), ...differences(rest, newLane(type, name) as unknown as Obj, ['id', 'name', 'type']), sound: sound && { ...sound, duckBy: sound.duckBy && tracks.ref(sound.duckBy) } }]))
  }
  const smarts = new Map<string, number>()
  const countSmarts = (rows: Item[]) => {
    for (const i of rows) if (i.smart) {
      smarts.set(i.smart.id, (smarts.get(i.smart.id) || 0) + 1)
      countSmarts(i.smart.items)
    }
  }
  countSmarts(items)
  let frames = 0
  const source = (id: string) => files.ref(id)

  const itemCode = (i: Item, stage: Stage, top: boolean, indent: string, raw: boolean): string => {
    if (i.type === 'frame') frames++
    const { id: _, name, type, contours, ink, strokeInk, group, groupName, nest, smart, windows, strokes, jobs, repair, ramp, keys, sequence, develop, source: from, maskSource, lane, ...own } = i
    const row = i as unknown as Obj
    const base = layerBase(row, stage, sources.find((s) => s.id === from), frames)
    const settings: Obj = { ...own }
    if (jobs) for (const k of ['text', 'checks']) delete settings[k]
    const props = differences(settings, base, ['type', ...(type === 'shape' ? ['shape'] : []), ...(jobs ? ['text', 'checks'] : [])])
    // Boards lay out cards that have no place of their own.
    if (stage.kind === 'board') Object.assign(props, { x: i.x, y: i.y })
    if (isMedia(type)) for (const k of ['w', 'h'] as const) if (props[k] !== undefined) Object.assign(props, { w: i.w, h: i.h })
    if (type === 'shape' && i.fill) props.fill = undefined
    if (contours) {
      const line = pathCode(contours)
      const closed = contours.some((c) => c.closed)
      Object.assign(props, { x: i.x, y: i.y, w: i.w, h: i.h, closed: undefined })
      props.fill = (i.fill ?? closed) === closed ? undefined : i.fill
      props.outline = (i.outline ?? 0) === (closed ? 0 : 4) ? undefined : (i.outline ?? 0)
      if (line === undefined) {
        props.contours = held.hold(contours, name + ' path')
        Object.assign(props, { closed: i.closed, fill: i.fill, outline: i.outline })
      } else {
        props.d = line
        props.view = [i.w, i.h]
      }
    }
    const before: Obj = { id: top && (pointed.has(i.id) ? layers.label(i) : undefined) || undefined }
    if (raw && group) Object.assign(before, { group, groupName, nest })
    if (stage.kind === 'video' && top && lane && laneFor(type, lanes)?.id !== lane) before.lane = tracks.ref(lane)
    if (from && !isMedia(type)) before.source = source(from)
    if (maskSource) before.maskSource = source(maskSource)
    if (i.from) props.from = layers.ref(i.from)
    if (i.to) props.to = layers.ref(i.to)
    if (i.shotLabel) props.shotLabel = { ...i.shotLabel, frame: layers.ref(i.shotLabel.frame) }
    if (ink) props.ink = undefined
    if (windows)
      props.windows = windows.map(({ id: _, keys, matte, ...w }, n) => ({
        name: w.name === 'Mask ' + (n + 1) ? undefined : w.name,
        ...differences(w, windowBase, ['name']),
        ...(matte ? { matte: source(matte) } : {}),
        keys: keys.map((k) => differences(k, windowKeyBase)),
      }))
    if (strokes)
      props.strokes = strokes.length && JSON.stringify(strokes).length > 6000
        ? held.hold(strokes, name + ' strokes')
        : strokes.map((s) => ({ ...differences(withoutId(s) as Obj, strokeBase), points: s.points.map((p) => (p.t === undefined && p.a === undefined ? [p.x, p.y, ...(p.p === undefined ? [] : [p.p])] : p)) }))
    if (jobs) props.jobs = jobs.map((j) => (j.stage === 'To do' && Object.keys(j).length === 3 ? j.name : withoutId(j)))
    if (repair) props.repair = repair.map((r) => differences(withoutId(r), repairBase))
    if (ramp) props.ramp = ramp.map(({ id: _, ease, ...r }) => ({ ...r, ease: ease === 'smooth' ? undefined : ease }))
    if (sequence) props.sequence = sequence
    if (develop) props.develop = { ...develop, negative: source(develop.negative) }
    const fields = { ...before, ...tidy(props, held, name) }
    if (keys)
      fields.keys = JSON.stringify(keys).length > 16000
        ? new Raw('held(' + text(held.hold(keys, name + ' keys').held) + ')')
        : keys.map(({ id: _, at, values, ease, ...k }) => (Object.keys(k).length ? { at, ease, values, ...k } : new Raw(call('key', [at, values, ease === 'smooth' ? undefined : ease]))))
    if (ink) fields.ink = inkCode(ink)
    if (strokeInk) fields.strokeInk = inkCode(strokeInk)
    const more = (skip: string[]) => Object.fromEntries(Object.entries(fields).filter(([k]) => !skip.includes(k)))
    if (type === 'smart' && smart) {
      const inner: Stage = { kind: 'photo', width: smart.width, height: smart.height }
      const body = block(smart.items, inner, false, indent + '  ')
      return 'smart(' + text(name) + ', ' + js({ width: smart.width, height: smart.height, background: smart.background, smartId: smarts.get(smart.id)! > 1 ? smart.id : undefined, ...fields }, indent) + ', () => {\n' + body + indent + '})'
    }
    if (type === 'shape' && shapeCalls[i.shape || 'box']) return call(shapeCalls[i.shape || 'box'], [name, fields], indent)
    if (type === 'path' && i.from && i.to && name === 'Connection') return call('connect', [layers.ref(i.from), layers.ref(i.to), more(['from', 'to'])], indent)
    if (type === 'path' && fields.d !== undefined) return call('path', [name, fields.d, more(['d'])], indent)
    if (type === 'caption' && name === (i.text || '').slice(0, 60)) return call('caption', [i.text, i.start, i.duration, more(['text', 'start', 'duration'])], indent)
    const fn = typeCalls[type]
    if (!fn) return call('layer', [type, name, { ...(type === 'shape' ? { shape: i.shape } : {}), ...fields }], indent)
    const [key, value] =
      type === 'image' || type === 'video' || type === 'audio' ? ['source', source(from || '')]
      : type === 'adjust' ? ['grade', fields.grade ?? {}]
      : type === 'motion' ? ['motion', i.motion ?? 'spectrum']
      : type === 'note' || type === 'text' ? ['text', i.text === undefined ? '' : fields.text ?? i.text]
      : type === 'tasks' ? (jobs ? ['jobs', fields.jobs] : ['text', i.text ?? ''])
      : type === 'palette' ? ['colors', fields.colors ?? []]
      : type === 'link' ? ['url', i.url ?? '']
      : ['', undefined]
    return call(fn, [name, ...(key ? [value] : []), more([key as string])], indent)
  }

  /** Layers of the same group are written inside one group() call. */
  function block(rows: Item[], stage: Stage, top: boolean, indent = ''): string {
    let out = ''
    const open: Folder[] = [],
      done = new Set<string>()
    const pad = () => indent + '  '.repeat(open.length)
    const closeTo = (n: number) => {
      while (open.length > n) {
        done.add(open.pop()!.id)
        out += pad() + '})\n'
      }
    }
    for (const i of rows) {
      const path = pathOf(i)
      // A group with other layers in between can't be one call, so its layers name it themselves.
      const raw = path.some((g) => done.has(g.id))
      let n = 0
      if (!raw) while (n < open.length && open[n].id === path[n]?.id) n++
      closeTo(raw ? 0 : n)
      if (!raw)
        for (const g of path.slice(n)) {
          out += pad() + 'group(' + text(g.name) + ', () => {\n'
          open.push(g)
        }
      out += pad() + itemCode(i, stage, top, pad(), raw) + '\n'
    }
    closeTo(0)
    return out
  }
  const body = block(items, { kind, width, height }, true)
  if (body) lines.push('', body.trimEnd())
  if (artboards?.length) lines.push('')
  for (const a of artboards || []) lines.push(call('artboard', [a.name, { x: a.x, y: a.y, w: a.w, h: a.h, background: a.background, stack: a.stack?.map((s) => (s.dx || s.dy ? { ...s, id: layers.ref(s.id) } : layers.ref(s.id))) }]))
  return { code: lines.join('\n') + '\n', held }
}
const isMedia = (type: string) => type === 'image' || type === 'video' || type === 'audio'
