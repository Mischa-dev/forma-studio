import { type Doc, type Item, docSchema, nano, lane } from '../suite/model'
import { words, wordTimes } from '../suite/karaoke'
import { copyItems } from '../suite/geometry'
import { trim, end, unlocked, frame, enabled } from './timeline'
import { editRange } from './edits'

type Span = { start: number; end: number }
export type Cue = Span & { key: string; clip: string; text: string; word?: number }
const eps = 1e-6
function checked(doc: Doc) {
  if (
    doc.kind !== 'video' ||
    doc.items.some((i) => end(i) > 86400 + eps) ||
    !docSchema.safeParse(doc).success
  )
    throw Error('This change exceeds the clip, track or duration limit. Use a shorter selection.')
  return doc
}
// Never guess word boundaries. Partial or untimed captions are selectable as
// whole phrases; accept word-level cuts only at authored attack times.
export function transcript(d: Doc, includeHidden = false) {
  const result: Cue[] = []
  for (const i of d.items) {
    if (i.type !== 'caption' || !unlocked(d, i) || (!includeHidden && i.hidden) || !i.text?.trim()) continue
    const parts = words(i.text)
    const authored = i.lyrics?.times
    const span = i.lyrics?.span
    const times = wordTimes(i, parts)
    if (
      authored?.length === parts.length &&
      parts.length > 1 &&
      (!span || (span[0] === 0 && span[1] === 1)) &&
      authored.every(
        (v, k) => (!k || v > authored[k - 1]) && ((authored[k + 1] ?? 1) - v) * i.duration >= 1 / d.fps - eps,
      )
    ) {
      parts.forEach((p, k) =>
        result.push({
          key: i.id + ':' + k,
          clip: i.id,
          word: k,
          text: p.text,
          start: k ? times[k] : i.start,
          end: times[k + 1] ?? end(i),
        }),
      )
    } else result.push({ key: i.id, clip: i.id, text: i.text, start: i.start, end: end(i) })
  }
  return result.sort((a, b) => a.start - b.start || a.end - b.end)
}

export function cutTranscript(doc: Doc, chosen: string[], mode: 'Extract' | 'Lift') {
  const wanted = new Set(chosen),
    rows = transcript(doc, true),
    selected = rows.filter((c) => wanted.has(c.key))
  if (!selected.length || selected.length !== wanted.size)
    throw Error('Choose current, unlocked words or captions.')
  const cuts: Span[] = []
  for (const c of selected) {
    const last = cuts.at(-1)
    if (last && c.start <= last.end + eps) last.end = Math.max(last.end, c.end)
    else cuts.push({ start: c.start, end: c.end })
  }
  if (cuts.length > 250) throw Error('Select at most 250 separate edits per pass.')
  if (cuts.some((c) => c.end - c.start < 1 / doc.fps - eps))
    throw Error('Each cut must last at least one frame.')
  const groups = new Map<string, Cue[]>()
  for (const c of rows) {
    if (!groups.has(c.clip)) groups.set(c.clip, [])
    groups.get(c.clip)!.push(c)
  }
  // Build the surviving text runs first. trimLyrics alone retains the full
  // string for karaoke continuation and would repeat a deleted word twice.
  const next: Item[] = []
  for (const i of doc.items) {
    if (
      i.type !== 'caption' ||
      !unlocked(doc, i) ||
      !cuts.some((c) => c.start < end(i) - eps && c.end > i.start + eps)
    ) {
      next.push(i)
      continue
    }
    const group = groups.get(i.id)
    if (
      !group ||
      group.some(
        (r) => !wanted.has(r.key) && cuts.some((c) => c.start < r.end - eps && c.end > r.start + eps),
      )
    )
      throw Error(
        i.hidden
          ? 'The selection overlaps a hidden caption. Include hidden captions and select it, or lock its track.'
          : 'The selection overlaps another caption. Include it or lock its track before cutting.',
      )
    const parts = words(i.text || ''),
      times = wordTimes(i, parts)
    let keepID = true
    for (let n = 0; n < group.length;) {
      if (wanted.has(group[n].key)) {
        n++
        continue
      }
      const first = n
      while (n < group.length && !wanted.has(group[n].key)) n++
      const a = group[first].start,
        b = group[n - 1].end
      const text = i.text!.slice(parts[first].from, parts[n - 1].to)
      const clip = trim(i, a, b, doc.fps)
      next.push({
        ...clip,
        ...(first > 0 ? { transitionIn: 'none' as const, fadeIn: 0 } : {}),
        ...(n < group.length ? { transitionOut: 'none' as const, fadeOut: 0 } : {}),
        id: keepID ? i.id : nano(),
        name: text.slice(0, 100),
        text,
        lyrics: {
          mode: i.lyrics!.mode,
          color: i.lyrics!.color,
          times: times.slice(first, n).map((t) => Math.min(1, Math.max(0, (t - a) / (b - a)))),
        },
      })
      keepID = false
    }
  }
  let d = { ...doc, items: next }
  for (const cut of [...cuts].reverse()) d = editRange(d, cut.start, cut.end, mode).doc
  return { doc: checked(d), cuts }
}

export type Switch = { at: number; id: string }
export function angles(doc: Doc) {
  const visible = new Set(
    enabled(doc)
      .filter((l) => l.type === 'picture')
      .map((l) => l.id),
  )
  return doc.items.filter(
    (i) =>
      i.type === 'video' && !!i.source && !!i.lane && visible.has(i.lane) && !i.hidden && unlocked(doc, i),
  )
}
export function programCut(doc: Doc, requests: Switch[], stop: number) {
  if (!requests.length || requests.length > 500 || !Number.isFinite(stop))
    throw Error('Choose 1 to 500 shots and the end time.')
  if (doc.lanes.some((l) => l.solo)) throw Error('Clear track solos first so the program can be seen.')
  const sources = new Map(angles(doc).map((i) => [i.id, i]))
  const switches = requests.map((q) => ({ ...q, at: frame(q.at, doc.fps) })).sort((a, b) => a.at - b.at)
  const target = lane('picture', 'Camera program')
  const shots = switches.map((q, k) => {
    const i = sources.get(q.id),
      to = switches[k + 1]?.at ?? stop
    if (
      !i ||
      !Number.isFinite(q.at) ||
      q.at < i.start - eps ||
      to > end(i) + eps ||
      to - q.at < 1 / doc.fps - eps
    )
      throw Error('Shot ' + (k + 1) + ' needs a full frame within its camera clip. Check switch times.')
    const media = doc.sources.find((s) => s.id === i.source)
    if (!media || !media.duration) throw Error('A camera’s original video is missing. Use File → Replace media to choose it again.')
    const shot = trim(i, q.at, to, doc.fps, media)
    if (Math.abs(shot.start - q.at) > eps || Math.abs(end(shot) - to) > eps)
      throw Error('Shot ' + (k + 1) + ' runs past the recorded footage.')
    return {
      ...shot,
      id: nano(),
      name: ('Cam ' + (k + 1) + ' · ' + i.name).slice(0, 245),
      lane: target.id,
      muted: true,
      transitionIn: 'none' as const,
      transitionOut: 'none' as const,
      fadeIn: 0,
      fadeOut: 0,
      group: undefined,
      groupName: undefined,
      nest: undefined,
      sequence: undefined,
    }
  })
  const lanes = doc.lanes.slice()
  const first = lanes.findIndex((q) => q.type === 'picture')
  lanes.splice(first < 0 ? 0 : first, 0, target)
  return { doc: checked({ ...doc, items: [...doc.items, ...shots], lanes }), shots }
}

export function nests(d: Doc) {
  const groups = new Map<string, { id: string; name: string; items: Item[] }>()
  for (const i of d.items)
    for (const node of i.sequence || []) {
      if (!groups.has(node.id)) groups.set(node.id, { ...node, items: [] })
      groups.get(node.id)!.items.push(i)
    }
  return [...groups.values()]
}
export function nest(doc: Doc, ids: string[], name: string) {
  const picked = new Set(ids)
  const rows = doc.items.filter((i) => picked.has(i.id))
  if (!name.trim() || name.trim().length > 80) throw Error('Give the sequence a name up to 80 characters.')
  if (rows.length < 2 || rows.length !== picked.size || rows.some((i) => !unlocked(doc, i)))
    throw Error('Choose at least two current unlocked clips.')
  if (nests(doc).some((g) => g.items.some((i) => picked.has(i.id)) && g.items.some((i) => !picked.has(i.id))))
    throw Error('Include every clip in an existing sequence, or unnest it first.')
  const node = { id: nano(), name: name.trim() }
  return checked({
    ...doc,
    items: doc.items.map((i) => (picked.has(i.id) ? { ...i, sequence: [node, ...(i.sequence || [])] } : i)),
  })
}
// Non-destructive, expanded nests. Playback and export see original clips
// and lanes, not a flattened movie. Each clip keeps its own gain and keys.
export function arrangeNest(doc: Doc, id: string, action: 'Move' | 'Copy' | 'Unnest', at: number) {
  const group = nests(doc).find((g) => g.id === id)
  if (!group || group.items.some((i) => !unlocked(doc, i)))
    throw Error('Unlock every clip and track in this sequence first.')
  if (action === 'Unnest')
    return checked({
      ...doc,
      items: doc.items.map((i) => {
        if (!group.items.includes(i)) return i
        const sequence = i.sequence!.filter((q) => q.id !== id)
        return { ...i, sequence: sequence.length ? sequence : undefined }
      }),
    })
  if (!Number.isFinite(at) || at < 0) throw Error('Choose a nonnegative timeline position.')
  const delta = frame(at, doc.fps) - Math.min(...group.items.map((i) => i.start))
  const shifted = group.items.map((i) => ({ ...i, start: Math.max(0, i.start + delta) }))
  if (action === 'Move') {
    const next = new Map(shifted.map((i) => [i.id, i]))
    return checked({ ...doc, items: doc.items.map((i) => next.get(i.id) ?? i) })
  }
  // Copying an inner sequence starts a new independent root.
  const copy = copyItems(
    shifted.map((i) => ({ ...i, sequence: i.sequence!.slice(i.sequence!.findIndex((x) => x.id === id)) })),
    0,
    0,
  )
  return checked({ ...doc, items: [...doc.items, ...copy] })
}
