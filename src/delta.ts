import type { Project } from './model'

// A small tree of changed properties. Lists use stable IDs, so edits of
// different rows survive reordering, concurrent inserts and deletions.
type Row = { id: string }
interface RowChanges {
  insert?: Row[]
  remove?: string[]
  update?: [string, Delta][]
  order?: string[]
  unset?: boolean
}
export interface Delta extends RowChanges {
  fields?: Record<string, unknown>
  buses?: RowChanges
  folders?: RowChanges
  sends?: RowChanges
  pads?: RowChanges
  zones?: RowChanges
  eq?: RowChanges
  tempos?: RowChanges
  meters?: RowChanges
  chords?: RowChanges
  scenes?: RowChanges
  slots?: RowChanges
  markers?: RowChanges
  fx?: RowChanges
  params?: Delta
  orbit?: Delta
  monk?: Delta
}

const relations = ['tracks', 'clips', 'notes']
const children = (row: object, key: string) => (row as Record<string, Row[]>)[key]
const leafDepth = relations.length

// Validation recreates arrays and objects, including a sampler that may
// contain a long recording. Compare fields without serializing audio again.
function sameField(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameField(item, b[i]))
  }
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameField((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}

function diffRows(before: Row[] | undefined, after: Row[] | undefined, rowDepth: number) {
  const patch: RowChanges = {}
  const oldRows = before ?? []
  const newRows = after ?? []
  const byId = new Map(oldRows.map((row) => [row.id, row]))
  const ids = newRows.map((row) => row.id)
  const kept = new Set(ids)
  const order: string[] = []
  for (const { id } of oldRows) {
    if (kept.has(id)) order.push(id)
    else (patch.remove ??= []).push(id)
  }
  for (const row of newRows) {
    const prev = byId.get(row.id)
    if (!prev) {
      ;(patch.insert ??= []).push(row)
      order.push(row.id)
    } else {
      const edit = diff(prev, row, rowDepth)
      if (edit) (patch.update ??= []).push([row.id, edit])
    }
  }
  if (order.some((id, index) => id !== ids[index])) patch.order = ids
  if (!after) patch.unset = true
  if (!before || Object.keys(patch).length) return patch
}

function diff(before: object, after: object, depth: number): Delta | undefined {
  if (before === after) return
  const relation = relations[depth]
  const patch: Delta = {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'id') continue
    const prev = (before as Record<string, unknown>)[key]
    const next = (after as Record<string, unknown>)[key]
    if (prev === next) continue
    if (key === relation) {
      Object.assign(patch, diffRows(children(before, key), children(after, key), depth + 1))
    } else if (
      (depth === 0 &&
        (key === 'markers' ||
          key === 'scenes' ||
          key === 'buses' ||
          key === 'folders' ||
          key === 'tempos' ||
          key === 'meters' ||
          key === 'chords')) ||
      (depth === 1 && (key === 'sends' || key === 'pads' || key === 'zones')) ||
      (depth <= 1 && (key === 'fx' || key === 'eq'))
    ) {
      const edit = diffRows(children(before, key), children(after, key), key === 'buses' ? 1 : leafDepth)
      if (edit) patch[key] = edit
    } else if (key === 'slots' && depth === leafDepth) {
      const edit = diffRows(children(before, key), children(after, key), leafDepth + 1)
      if (edit) patch.slots = edit
    } else if ((key === 'orbit' || key === 'monk') && depth === 1 && prev && next) {
      // Changing an oscillator and tweaking the filter on another machine
      // should preserve both edits, without resending the waveform.
      const edit = diff(prev as object, next as object, leafDepth + 1)
      if (edit) patch[key] = edit
    } else if (key === 'params' && depth === leafDepth && prev && next) {
      // Two collaborators can turn different knobs on the same insert.
      const edit = diff(prev as object, next as object, depth + 1)
      if (edit) patch.params = edit
    } else if (!sameField(prev, next)) {
      ;(patch.fields ??= {})[key] = next ?? null
    }
  }
  if (Object.keys(patch).length) return patch
}

function mergeRows(before: Row[] | undefined, patch: RowChanges, rowDepth: number) {
  const byId = new Map((before ?? []).map((row) => [row.id, row]))
  for (const id of patch.remove ?? []) byId.delete(id)
  for (const row of patch.insert ?? []) if (!byId.has(row.id)) byId.set(row.id, row)
  for (const [id, edit] of new Map(patch.update ?? [])) {
    const prev = byId.get(id)
    // A concurrent deletion wins over a stale edit.
    if (prev) byId.set(id, merge(prev, edit, rowDepth))
  }
  const rows: Row[] = []
  for (const id of patch.order ?? []) {
    const row = byId.get(id)
    if (row) rows.push(row)
    byId.delete(id)
  }
  return rows.concat([...byId.values()])
}

function merge<T extends object>(before: T, patch: Delta, depth: number): T {
  const relation = relations[depth]
  const result = { ...before } as Record<string, unknown>
  for (const [key, value] of Object.entries(patch.fields ?? {})) {
    if (key === relation || key === 'id' || Object.hasOwn(Object.prototype, key)) {
      throw new Error('Invalid edit')
    }
    if (value === null) delete result[key]
    else result[key] = value
  }
  if (relation && (patch.insert || patch.remove || patch.update || patch.order)) {
    result[relation] = mergeRows(children(before, relation), patch, depth + 1)
  }
  if (depth <= 1) {
    for (const key of [
      'fx',
      'scenes',
      'markers',
      'tempos',
      'meters',
      'chords',
      'eq',
      'buses',
      'folders',
      'sends',
      'pads',
      'zones',
    ] as const) {
      const edit = patch[key]
      if (
        !edit ||
        (depth !== 0 &&
          (key === 'markers' ||
            key === 'buses' ||
            key === 'folders' ||
            key === 'tempos' ||
            key === 'meters' ||
            key === 'chords')) ||
        (depth !== 1 && (key === 'sends' || key === 'pads' || key === 'zones'))
      )
        continue
      const rows = mergeRows(children(before, key), edit, key === 'buses' ? 1 : leafDepth)
      // An undo that clears the list must retain another musician's additions.
      if (edit.unset && rows.length === 0) delete result[key]
      else result[key] = rows
    }
  }
  if (depth === leafDepth && patch.slots && Array.isArray(result.slots)) {
    result.slots = mergeRows(children(before, 'slots'), patch.slots, leafDepth + 1)
  }
  for (const key of ['orbit', 'monk'] as const) {
    const edit = patch[key],
      synth = result[key]
    if (depth === 1 && edit && synth && typeof synth === 'object')
      result[key] = merge(synth, edit, leafDepth + 1)
  }
  if (depth === leafDepth && patch.params && typeof result.params === 'object' && result.params) {
    result.params = merge(result.params, patch.params, depth + 1)
  }
  return result as T
}

export function projectDelta(before: Project, after: Project) {
  return diff(before, after, 0)
}
export function applyDelta(p: Project, delta?: Delta) {
  return delta ? merge(p, delta, 0) : p
}
