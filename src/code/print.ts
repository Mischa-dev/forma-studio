// Writes a project as code. Running that code again makes the same project.
import { chordName } from '../chords'
import { defaultMap } from '../samplerVoice'
import { defaultPad } from '../drumVoice'
import { bundledKit, drumPrograms } from '../percussion'
import { fxCatalog, hasExact, type Fx } from '../fx'
import { isMastering } from '../master/chain'
import { neutral } from '../performanceMap'
import { duckSettings } from '../routing'
import { instrumentEntries } from '../browse'
import type { Band, Clip, DrumPad, Note, Project, Track } from '../model'
import { Held } from './held'
import { close, isObject } from './merge'
import { bandBase, busBase, colorFor, folderBase, instrumentBase, playerBase, sceneBase, soundBase } from './song'

type Obj = Record<string, unknown>
export type Printed = { code: string; held: Held }

const plain = /^[A-Za-z_$][\w$]*$/
export const num = (n: number) => String(Object.is(n, -0) ? 0 : Math.round(n * 10000) / 10000)
/** Ready-made code inside a value. */
export class Raw {
  constructor(readonly text: string) {}
}
export const text = (s: string) => JSON.stringify(s).replace(/\u2028|\u2029/g, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029'))

/** A value as JavaScript, on one line when it fits. */
export function js(v: unknown, indent = ''): string {
  if (v instanceof Raw) return v.text
  if (typeof v === 'number') return num(v)
  if (typeof v === 'string') return text(v)
  if (Array.isArray(v)) {
    const items = v.map((x) => js(x, indent + '  '))
    const line = '[' + items.join(', ') + ']'
    if (line.length + indent.length <= 108 && !line.includes('\n')) return line
    // Short things such as notes and points share lines.
    if (items.every((x) => x.length < 40 && !x.includes('\n'))) {
      const rows: string[] = []
      for (const x of items) {
        const last = rows.at(-1)
        if (last !== undefined && last.length + x.length + indent.length < 104) rows[rows.length - 1] = last + ', ' + x
        else rows.push(x)
      }
      return '[\n' + rows.map((r) => indent + '  ' + r + ',\n').join('') + indent + ']'
    }
    return '[\n' + items.map((x) => indent + '  ' + x + ',\n').join('') + indent + ']'
  }
  if (isObject(v)) {
    const items = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => (plain.test(k) ? k : text(k)) + ': ' + js(x, indent + '  '))
    if (!items.length) return '{}'
    const line = '{ ' + items.join(', ') + ' }'
    if (line.length + indent.length <= 108 && !line.includes('\n')) return line
    return '{\n' + items.map((x) => indent + '  ' + x + ',\n').join('') + indent + '}'
  }
  return String(v)
}
export function call(name: string, args: unknown[], indent = '') {
  while (args.length && (args.at(-1) === undefined || (isObject(args.at(-1)) && !(args.at(-1) instanceof Raw) && !Object.values(args.at(-1) as Obj).some((x) => x !== undefined)))) args.pop()
  return name + '(' + args.map((a) => js(a, indent)).join(', ') + ')'
}

/** Only what differs from the starting point. `null` stands for something taken away. */
export function differences(value: Obj, base: Obj, skip: string[] = []): Obj {
  const out: Obj = {}
  for (const k of Object.keys(value)) {
    if (skip.includes(k) || value[k] === undefined || close(value[k], base[k])) continue
    out[k] = isObject(value[k]) && isObject(base[k]) ? differences(value[k], base[k]) : value[k]
  }
  for (const k of Object.keys(base)) if (base[k] !== undefined && value[k] === undefined && !skip.includes(k)) out[k] = null
  return out
}
const limits: Record<string, number> = { text: Infinity, keys: 12000, styles: 6000, lyrics: 6000, windows: 6000, jobs: 20000, edits: 6000, automation: 6000, curves: 6000, sequence: 6000, d: 6000, contours: 0 }
/** Set long values aside, but keep looking inside what people and AI may want to change. */
export function shorten(value: unknown, held: Held, name: string, key = ''): unknown {
  if (value === null || typeof value !== 'object') return typeof value === 'string' && value.length > (limits[key] ?? 1500) ? held.hold(value, name + ' ' + key) : value
  if (value instanceof Raw) return value
  if (Array.isArray(value)) {
    if (value.length > 40 || !value.every(isObject))
      return JSON.stringify(value).length > (limits[key] ?? 1500) ? held.hold(value, name + ' ' + key) : value
    const rows = value.map((v) => shorten(v, held, name, key))
    return JSON.stringify(rows).length > (limits[key] ?? 6000) ? held.hold(value, name + ' ' + key) : rows
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorten(v, held, name, k)]))
}
const heldCode = (v: unknown): unknown => {
  if (isObject(v) && !(v instanceof Raw)) {
    const o = v as Obj
    if (typeof o.held === 'string' && Object.keys(o).length === 1) return new Raw('held(' + text(o.held) + ')')
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, heldCode(x)]))
  }
  return Array.isArray(v) && typeof v[0] !== 'number' ? v.map(heldCode) : v
}
export const tidy = (value: Obj, held: Held, name: string) => heldCode(shorten(value, held, name)) as Obj

/** Names for pointing at rows. A name that is used twice doesn't say which one, so that row shows its id. */
export function names(rows: { id: string; name: string }[] = []) {
  const count = new Map<string, number>()
  for (const r of rows) count.set(r.name, (count.get(r.name) || 0) + 1)
  return {
    ref: (id: string) => {
      const r = rows.find((x) => x.id === id)
      return r && r.name && count.get(r.name) === 1 && !rows.some((x) => x.id === r.name) ? r.name : id
    },
    label: (r: { id: string; name: string }) => (!r.name || count.get(r.name)! > 1 || rows.some((x) => x.id === r.name) ? r.id : undefined),
  }
}

const withoutId = <T extends { id?: string }>({ id: _, ...rest }: T) => rest
const fxCode = (list: Fx[]) =>
  list.map(({ id, type, params, mix, bypass, exact, ...rest }) => {
    const spec = fxCatalog[type]
    const changed = Object.fromEntries(Object.entries(params).filter(([k, v]) => !close(v, spec.params[k]?.initial)))
    return new Raw(call('fx', [type, changed, { id: isMastering(id) ? id : undefined, ...rest, mix: close(mix, spec.mix) ? undefined : mix, bypass: bypass || undefined, exact: hasExact(type) && !exact ? false : undefined }]))
  })
const eqCode = (list: Band[]) => list.map((b) => ({ type: b.type, freq: b.freq, ...differences(withoutId(b), bandBase, ['type', 'freq']) }))

/** Pick the starting point that leaves the least to say about a track. */
export function describe(t: Track): { start: Obj; base: Track } {
  const wants: Obj[] = []
  if (t.instrument !== 'audio' && t.instrument !== 'drums' && !t.sampler && !t.plugin) {
    const program = instrumentEntries.find((e) => e.patch === t.program)
    const name = t.monk?.name ?? t.orbit?.name ?? (t.program !== undefined ? program?.name : t.name)
    if (name) {
      const base = soundBase(name)
      if (base && (base.program === t.program || t.program === undefined) && !base.monk === !t.monk && !base.orbit === !t.orbit)
        wants.push({ sound: name })
    }
    if (t.orbit && !wants.length) wants.push({ sound: 'Init' })
  }
  if (t.kitName && drumPrograms.includes(t.kitName)) wants.push({ kit: t.kitName })
  wants.push({ instrument: t.instrument })
  const skip = ['id', 'name', 'color', 'clips', 'fx', 'eq']
  return wants
    .map((start) => {
      const base = start.sound
        ? soundBase(start.sound as string)!
        : ({ ...instrumentBase((start.instrument as Track['instrument']) ?? 'drums'), ...(start.kit ? bundledKit(start.kit as string) : {}) } as Track)
      return { start, base, size: JSON.stringify(differences(t as unknown as Obj, base as unknown as Obj, [...skip, 'pads'])).length + (start.instrument ? 60 : 0) }
    })
    .sort((a, b) => a.size - b.size)[0]
}

const pointsCode = (list: { beat: number; value: number }[]) => list.map((p) => [p.beat, p.value])

export function songCode(p: Project): Printed {
  const held = new Held()
  const lines: string[] = []
  const busNames = names(p.buses),
    folderNames = names(p.folders),
    trackNames = names(p.tracks),
    sceneNames = names(p.scenes)
  const recorded = (audio: string, peaks: number[] | undefined, origin: string | undefined, name: string) =>
    held.hold({ audio, peaks, origin }, name)
  const sample = (s: NonNullable<Track['sampler']>) => {
    const { audio, peaks, origin, offset, ...rest } = s
    return { ...rest, offset: offset || undefined, audio: recorded(audio, peaks, origin, s.name) }
  }
  const notesCode = (notes: Note[], name: string) =>
    notes.length > 2000 ? held.hold(notes, name + ' notes') : notes.map((n) => [n.pitch, n.start, n.duration, n.velocity])
  const { beats, beatUnit = 4, bpm, key, name, master, masterMode, loopStart, loopEnd, eq, eqOff, fx, picture, scripts: _, tempos, meters, chords, markers, buses, folders, tracks, scenes, ...more } = p
  lines.push(
    call('song', [
      {
        name, bpm, key,
        meter: beats + '/' + beatUnit,
        loop: [loopStart, loopEnd],
        master, masterMode, eqOff,
        eq: eq && eqCode(eq),
        fx: fx && fxCode(fx),
        picture,
        ...(tidy(more as Obj, held, 'song') as object),
      },
    ]),
  )
  for (const t of tempos || []) lines.push(call('tempo', [t.beat, t.bpm, { ramp: t.ramp, arrival: t.arrival }]))
  if (meters?.length) lines.push(call('set', [{ meters: meters.map(withoutId) }]))
  if (chords?.length) lines.push(call('chords', [chords.map((c) => [c.beat, c.duration, chordName(c, key)])]))
  for (const m of markers || []) lines.push(call('marker', [m.name, m.beat, m.color]))
  if (buses?.length || folders?.length) lines.push('')
  for (const b of buses || []) {
    const { id: _, name, color, eq, fx, ...rest } = b
    lines.push(call('bus', [name, { id: busNames.label(b), color: color === colorFor(name) ? undefined : color, ...differences(rest, busBase), eq: eq && eqCode(eq), fx: fx && fxCode(fx) }]))
  }
  for (const f of folders || []) {
    const { id: _, name, color, bus, ...rest } = f
    lines.push(call('folder', [name, { id: folderNames.label(f), color: color === colorFor(name) ? undefined : color, ...differences(rest, folderBase), bus: bus && busNames.ref(bus) }]))
  }
  const clipCode = (c: Clip, t: Track, label?: string) => {
    const { id: _, name, notes, head, audio, peaks, origin, player, start, duration, repair, tuning, sourceTempos, ...rest } = c
    const settings: Obj = {
      id: label,
      start, duration,
      ...rest,
      sourceTempos: sourceTempos?.map(withoutId),
      head: head && notesCode(head, name),
      repair: repair?.map(withoutId),
      tuning,
      origin: audio ? undefined : origin,
    }
    const extra = tidy(settings, held, name)
    if (player) {
      const { role, style, ...own } = player
      const base = playerBase(role, style, t.name + name)
      return new Raw(call('player', [name, role, { ...extra, style, ...differences(own as unknown as Obj, base as unknown as Obj, ['role', 'style']) }], '  '))
    }
    if (audio) return new Raw(call('audio', [name, heldCode(recorded(audio, peaks, origin, name)), { ...extra, notes: notes.length ? heldCode(notesCode(notes, name)) : undefined }], '  '))
    return new Raw(call('clip', [name, extra, heldCode(notesCode(notes, name))], '  '))
  }
  const tracksClips = new Map<string, ReturnType<typeof names>>()
  for (const t of tracks) {
    // Clips often share a name. They only need an id when a scene plays one of them.
    const played = new Set(scenes?.flatMap((s) => s.slots.flatMap((q) => (q.id === t.id && q.clip ? [q.clip] : []))))
    const all = names(t.clips)
    tracksClips.set(t.id, { ref: all.ref, label: (c) => (played.has(c.id) ? all.label(c) : undefined) })
    const { start, base } = describe(t)
    const { id: _, name, color, clips, fx, eq, automation, curves, pads, sampler, zones, midiFx, mapping, duck, sends, output, folder, ...own } = t
    const settings: Obj = { id: trackNames.label(t), ...start, color: color === colorFor(name) ? undefined : color, ...differences(own as Obj, base as unknown as Obj, ['id', 'name', 'color', 'clips', 'fx', 'pads', 'mapping', 'instrument']) }
    if (!close(own.instrument, base.instrument)) settings.instrument = own.instrument
    if (output) settings.output = busNames.ref(output)
    if (folder) settings.folder = folderNames.ref(folder)
    if (sampler) settings.sampler = sample(sampler)
    if (mapping) settings.mapping = differences(mapping as unknown as Obj, defaultMap() as unknown as Obj)
    if (mapping && !Object.keys(settings.mapping as Obj).length) settings.mapping = { mode: mapping.mode }
    if (zones) settings.zones = zones.map(({ id: _, sample: s, ...z }) => ({ ...z, sample: sample(s) }))
    if (pads || base.pads) {
      const first = new Map(base.pads?.map((q) => [q.id, q]))
      const rows: Obj = {}
      for (const q of pads || []) {
        const from = first.get(q.id)
        const { sample: s, ...d } = differences(q as unknown as Obj, (from || defaultPad(Number(q.id))) as unknown as Obj, ['id']) as Obj & { sample?: unknown }
        const row: Obj = { ...d, ...(s === undefined ? {} : { sample: s === null ? null : sample((q as DrumPad).sample!) }) }
        if (Object.keys(row).length || !from) rows[q.id] = row
      }
      for (const k of first.keys()) if (!pads?.some((q) => q.id === k)) rows[k] = null
      if (Object.keys(rows).length || !base.pads) settings.pads = rows
    }
    if (midiFx) settings.midiFx = differences({ ...midiFx }, { ...neutral, enabled: true })
    if (duck) {
      const { source, ...d } = duck
      settings.duck = { source: trackNames.ref(source), ...differences(d, duckSettings('')as unknown as Obj, ['source']) }
    }
    const fields = tidy(settings, held, name)
    if (base.fx && !fx) fields.fx = null
    if (fx) fields.fx = fxCode(fx)
    if (eq) fields.eq = eqCode(eq)
    if (sends?.length) fields.sends = sends.map((s) => new Raw(call('send', [busNames.ref(s.id), s.level, { pre: s.pre || undefined }])))
    if (automation) fields.automation = automation.length > 1000 ? heldCode(held.hold(automation, name + ' volume')) : pointsCode(automation)
    if (curves) fields.curves = Object.fromEntries(Object.entries(curves).map(([k, v]) => [k, v!.length > 1000 ? heldCode(held.hold(v, name + ' ' + k)) : pointsCode(v!)]))
    const label = tracksClips.get(t.id)!.label
    lines.push('', call('track', [name, fields, clips.length ? new Raw('[\n' + clips.map((c) => '  ' + clipCode(c, t, label(c)).text + ',\n').join('') + ']') : undefined]))
  }
  if (scenes?.length) lines.push('')
  for (const s of scenes || []) {
    const { id: _, name, color, slots, target, ...rest } = s
    lines.push(
      call('scene', [
        name,
        {
          id: sceneNames.label(s),
          color: color === colorFor(name) ? undefined : color,
          ...differences(rest, sceneBase),
          target: target && sceneNames.ref(target),
          slots: slots.map((q) => ({ track: trackNames.ref(q.id), clip: q.clip && (tracksClips.get(q.id)?.ref(q.clip) ?? q.clip), mode: q.mode })),
        },
      ]),
    )
  }
  return { code: lines.join('\n') + '\n', held }
}
