// AI and people write code, Forma runs it, and the result is an ordinary project:
// tracks, regions, layers and clips that anyone can go on editing by hand.
import type { Project } from '../model'
import type { Doc, Source, Workspace } from '../suite/model'
import { allItems, docSchema, mediaOf } from '../suite/model'
import { projectSchema, validateProject } from '../validate'
import { refreshPlayers } from '../players/refresh'
import { run, CodeError, type Knob, type Knobs, type Output } from './run'
import { align, idsIn, rename, digest, type Aligned, type Renames } from './ids'
import { isObject, merge, type Clash } from './merge'
import { release, type Held } from './held'
import { explainIssues, unknownNames, type Problem } from './schema'
import { readSong, type Made, type SongFiles } from './song'
import { songCode, type Printed } from './print'
import { readDoc } from './doc'
import { docCode } from './printDoc'
import { maxScripts, type Script } from './script'

export { CodeError, type Knob, type Knobs } from './run'
export type { Script } from './script'
export type { Problem } from './schema'
type Obj = Record<string, unknown>
export type Work = Project | Doc
export type Files = SongFiles
/** A file that code drew, to store beside the project. */
export type NewFile = { source: Source; bytes: Uint8Array }

export const isDoc = (p: Work): p is Doc => 'items' in p
export const kindOf = (p: Work): Workspace => (isDoc(p) ? p.kind : 'studio')

const printed = new WeakMap<Work, Printed>()
/** The whole project as code. */
export function codeOf(p: Work): Printed {
  let code = printed.get(p)
  if (!code) printed.set(p, (code = isDoc(p) ? docCode(p) : songCode(p)))
  return code
}

/** Everything the code got wrong, so that whoever wrote it can fix it in one go. */
export class CodeProblems extends CodeError {
  constructor(readonly problems: Problem[]) {
    super(problems.slice(0, 12).map((p) => p.where[0].toUpperCase() + p.where.slice(1) + ' ' + p.message).join('\n') + (problems.length > 12 ? '\nand ' + (problems.length - 12) + ' more.' : ''))
  }
}

type Built = Made & { output: Output; files: NewFile[] }
async function build(p: Work, held: Held, source: string, knobs: Knobs, prefix: string, files: Files): Promise<Built> {
  const output = await run({ kind: kindOf(p), source, knobs })
  const problems: Problem[] = []
  const tree = release(output.tree, held, problems) as Obj
  if (isDoc(p)) {
    const made = await readDoc(tree, output.blobs, p, prefix)
    return { ...made, problems: [...problems, ...made.problems, ...unknownNames(docSchema, made.value)], output }
  }
  const made = await readSong(tree, output.blobs, p, prefix, files)
  return { ...made, problems: [...problems, ...made.problems, ...unknownNames(projectSchema, made.value)], output, files: [] }
}

export type Request = {
  source: string
  knobs?: Knobs
  /** The code that `source` was changed from: the whole project as code. Without it, the code adds to the project. */
  before?: string
  /** The project that `before` was printed from, when people may have edited since. */
  from?: Work
  /** Run a script of this project again, or keep this one in it. */
  script?: { id?: string; name: string }
}
export type Change = { kind: 'Added' | 'Changed' | 'Removed'; what: string }
export type Result<T extends Work = Work> = {
  project: T
  files: NewFile[]
  knobs: Knob[]
  logs: string[]
  changes: Change[]
  /** What the code did to things people had changed by hand. */
  clashes: string[]
  script?: Script
}

const required = (p: Work) => (isDoc(p) ? ['version', 'kind', 'name', 'width', 'height', 'background', 'fps', 'bpm', 'master', 'items', 'lanes', 'markers'] : ['name', 'bpm', 'key', 'beats', 'tracks', 'master', 'loopStart', 'loopEnd'])
/** A song nobody has touched yet has one empty track, which is only in the way. */
const untouched = (p: Work) => !isDoc(p) && p.tracks.length === 1 && !p.tracks[0].clips.length && !p.scripts?.length && !p.buses?.length && !p.tracks[0].fx?.length

export async function apply<T extends Work>(p: T, request: Request, files: Files): Promise<Result<T>> {
  const { source, knobs = {}, before, script } = request
  const { held } = codeOf(p)
  const saved = script?.id ? p.scripts?.find((s) => s.id === script.id) : undefined
  const scriptId = saved?.id ?? script?.id ?? 's' + digest(Math.random() + source).slice(0, 11)
  const prefix = before === undefined ? scriptId : 'w' + digest(String(Math.random())).slice(0, 8)
  if (request.from && request.from !== p) for (const [k, v] of codeOf(request.from).held.values) if (!held.values.has(k)) held.values.set(k, v)

  const next = await build(p, held, source, knobs, prefix, files)
  if (next.problems.length) throw new CodeProblems(next.problems)

  let base: Obj = {}
  let real: Renames | undefined
  if (before !== undefined) {
    const old = await build(p, held, before, {}, prefix, files)
    // The printed code lists everything in the project's own order, so each row's real id is known.
    base = rename(old.value, align(old.value, (request.from ?? p) as unknown as Obj, old.labels, true), old.labels)
    next.value = settle(next, base, p, old.labels)
  } else if (saved) {
    const old = await build(p, held, saved.source, saved.knobs || {}, prefix, files).catch(() => undefined)
    if (old) {
      if (saved.ids) base = rename(old.value, { ids: new Map(Object.entries(saved.ids)), groups: new Map() }, old.labels)
      else base = old.value
      real = new Map()
      next.value = settle(next, base, p, old.labels, real)
    }
  }

  const clashes: Clash[] = []
  let start: T = p
  if (untouched(p) && before === undefined && !saved && (next.value.tracks as unknown[] | undefined)?.length) start = { ...p, tracks: [] }
  for (const key of required(p)) if (next.value[key] === undefined && base[key] !== undefined) next.value[key] = Array.isArray(base[key]) && ['tracks', 'items', 'lanes', 'markers'].includes(key) ? [] : base[key]
  const { sources: drawn = [], ...wanted } = next.value as Obj & { sources?: Source[] }
  const { sources: earlier = [], ...from } = base as Obj & { sources?: Source[] }
  let project = merge(from, wanted, start, [], clashes) as T
  if (isDoc(project) && (drawn.length || earlier.length)) {
    // Files the last run drew go once nothing shows them. Everyone else's files stay.
    const used = new Set(allItems(project.items).flatMap(mediaOf)),
      ours = new Set(earlier.map((s) => s.id))
    const kept = project.sources.filter((s) => !ours.has(s.id) || used.has(s.id))
    const added = drawn.filter((s) => used.has(s.id) && !kept.some((k) => k.id === s.id))
    if (added.length || kept.length !== project.sources.length) project = { ...project, sources: [...kept, ...added] }
  }
  // In an empty project, the tracks the code sets up take the place of the ones it came with.
  if (isDoc(p) && isDoc(project) && before === undefined && !saved && !p.items.length && !p.scripts?.length && (wanted.lanes as unknown[] | undefined)?.length) {
    const used = new Set(project.items.map((i) => i.lane)),
      plain = new Set(p.lanes.map((l) => l.id))
    const lanes = project.lanes.filter((l) => used.has(l.id) || !plain.has(l.id))
    if (lanes.length < project.lanes.length) project = { ...project, lanes }
  }
  if (script) {
    if (!saved && (p.scripts?.length ?? 0) >= maxScripts) throw new CodeError('A project can keep up to ' + maxScripts + ' scripts. Remove one from the Code panel first.')
    const kept: Script = {
      id: scriptId,
      name: script.name.slice(0, 120) || 'Script',
      source,
      ...(Object.keys(knobs).length ? { knobs } : {}),
      ...(real?.size ? { ids: Object.fromEntries(real) } : {}),
    }
    project = { ...project, scripts: saved ? p.scripts!.map((s) => (s.id === scriptId ? kept : s)) : [...(p.scripts || []), kept] }
  }
  project = check(project)
  return {
    project,
    files: next.files.filter((f) => !isDoc(p) || !p.sources.some((s) => s.id === f.source.id)),
    knobs: next.output.knobs,
    logs: next.output.logs,
    changes: compare(p, project),
    clashes: clashes.map(tell),
    script: script ? project.scripts!.find((s) => s.id === scriptId) : undefined,
  }
}

/** Give new rows the ids of the ones they stand for, and new ids where one is taken. */
function settle(next: Built, base: Obj, p: Work, old: WeakMap<object, string>, real?: Renames): Obj {
  const labels = {
    get: (o: object) => next.labels.get(o) ?? old.get(o),
    has: (o: object) => next.labels.has(o) || old.has(o),
  } as WeakMap<object, string>
  const found: Aligned = align(next.value, base, labels)
  const used = idsIn(p, idsIn(base)),
    matched = new Set(found.ids.values()),
    here = idsIn(base)
  const own = isDoc(p) ? new Set(next.files.map((f) => f.source.id)) : undefined
  for (const id of idsIn(next.value)) {
    if (found.ids.has(id) || own?.has(id)) continue
    // Its own id, unless another row goes by it now.
    if ((matched.has(id) && here.has(id)) || (used.has(id) && !here.has(id) && !isFixed(id, p))) found.ids.set(id, isDoc(p) ? digest(id + '+') : 'c' + digest(id + '+').slice(0, 15))
  }
  if (real) for (const [a, b] of found.ids) real.set(a, b)
  return rename(next.value, found, next.labels)
}
/** Sends, slots and pads carry the id of something that is already there. */
const isFixed = (id: string, p: Work) =>
  /^\d+$/.test(id) || (isDoc(p) ? [...p.items, ...p.sources, ...p.lanes] : [...p.tracks, ...(p.buses || []), ...(p.folders || [])]).some((r) => r.id === id)

/** Refuse anything Forma couldn't open again. */
function check<T extends Work>(p: T): T {
  const result = (isDoc(p) ? docSchema : projectSchema).safeParse(p)
  if (!result.success) throw new CodeProblems(explainIssues(result.error, p))
  if (!isDoc(p)) {
    if (p.loopEnd <= p.loopStart) throw new CodeError('The loop must end after it starts.')
    validateProject(p, Infinity, p)
    return refreshPlayers(p) as T
  }
  return p
}

const tell = (c: Clash) => {
  const path = c.path.map((w) => w.replace(/([a-z])([A-Z])/g, '$1 $2'))
  if (c.what === 'removed') return path.join(' › ') + ' had changes made by hand, and the code took it away.'
  if (c.what === 'gone') return path.join(' › ') + ' was deleted by hand, so it stays deleted.'
  return path.join(' › ') + ' was changed by hand. The code’s new value replaced it.'
}

const lists = ['tracks', 'buses', 'folders', 'scenes', 'chords', 'tempos', 'meters', 'items', 'lanes', 'markers', 'artboards', 'sources'] as const
const one: Record<string, string> = { buses: 'bus', items: 'layer', sources: 'file' }
export function compare(a: Work, b: Work): Change[] {
  const out: Change[] = []
  const rowsOf = (p: Work, key: string) => ((p as unknown as Obj)[key] || []) as (Obj & { id: string })[]
  const title = (key: string, r: Obj) => (one[key] ?? key.slice(0, -1)) + (r.name ? ' “' + r.name + '”' : '')
  for (const key of lists) {
    const from = rowsOf(a, key),
      to = rowsOf(b, key)
    if (from === to || (!from.length && !to.length)) continue
    if (['chords', 'tempos', 'meters'].includes(key)) {
      out.push({ kind: from.length ? (to.length ? 'Changed' : 'Removed') : 'Added', what: { chords: 'the chords', tempos: 'the tempo track', meters: 'the time signatures' }[key as 'chords'] })
      continue
    }
    const old = new Map(from.map((r) => [r.id, r])),
      now = new Set(to.map((r) => r.id))
    // A group that comes or goes as a whole is one line, however much is in it.
    const whole = (rows: typeof to, other: typeof to) => {
      const theirs = new Set(other.map((r) => r.group)),
        sizes = new Map<unknown, number>()
      for (const r of rows) if (r.group && !theirs.has(r.group)) sizes.set(r.group, (sizes.get(r.group) || 0) + 1)
      return (r: Obj): string | undefined => {
        const n = sizes.get(r.group)
        if (n === undefined) return title(key, r)
        sizes.set(r.group, 0)
        return n ? 'group “' + (r.groupName || 'Group') + '” with ' + n + (n === 1 ? ' layer' : ' layers') : undefined
      }
    }
    const added = whole(to, from),
      removed = whole(from, to)
    const say = (kind: 'Added' | 'Removed', what?: string) => what && out.push({ kind, what })
    for (const r of to) {
      const was = old.get(r.id)
      if (!was) say('Added', added(r))
      else if (was !== r) {
        const fields = [...new Set([...Object.keys(was), ...Object.keys(r)])].filter((k) => was[k] !== r[k])
        out.push({ kind: 'Changed', what: title(key, r) + ': ' + fields.slice(0, 6).join(', ') + (fields.length > 6 ? '…' : '') })
      }
    }
    for (const r of from) if (!now.has(r.id)) say('Removed', removed(r))
  }
  const x = a as unknown as Obj,
    y = b as unknown as Obj
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
    if (x[k] !== y[k] && !(lists as readonly string[]).includes(k) && k !== 'scripts')
      out.push({ kind: 'Changed', what: k + (isObject(y[k]) || Array.isArray(y[k]) || y[k] === undefined ? '' : ' to ' + String(y[k]).slice(0, 60)) })
  return out
}
