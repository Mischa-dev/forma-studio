import { changeChords } from './chords'
import { type Project, type Clip, type Marker, type AutomationPoint, uid } from './model'
import { editTiming } from './tempoEdits'
import { slices } from './regionLoops'
import { cutCurve, mapCurves, orderedPoints, valueAt } from './automation'
import { lastBeat } from './regions'
const epsilon = 1e-7

function part(c: Clip, start: number, end: number, shift: number, bpm: number) {
  const a = Math.max(start, c.start),
    b = Math.min(end, lastBeat(c))
  if (b - a < epsilon) return []
  const full = Math.abs(c.start - a) < epsilon && Math.abs(b - lastBeat(c)) < epsilon
  const pieces = full ? [c] : slices(c, a - c.start, b - a, bpm)
  return shift ? pieces.map((piece) => ({ ...piece, start: Math.max(0, piece.start + shift) })) : pieces
}
export function loopProject(project: Project): Project {
  const { loopStart: start, loopEnd: end } = project
  return {
    ...project,
    ...editTiming(project, 'loop'),
    ...changeChords(project, 'loop'),
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.clips.flatMap((c) => part(c, start, end, -start, project.bpm)),
      ...mapCurves(t, (curve) => cutCurve(curve, start, end)),
    })),
    loopStart: 0,
    loopEnd: end - start,
    markers: project.markers
      ?.filter((m) => m.beat >= start && m.beat < end)
      .map((m) => ({ ...m, beat: m.beat - start })),
  }
}

export type RangeEdit = 'duplicate' | 'insert' | 'remove' | 'lift' | 'split'
function movePoints(input: AutomationPoint[], op: RangeEdit, a: number, b: number) {
  if (op === 'split' || op === 'lift') return input
  const length = b - a,
    points = orderedPoints(input)
  const inTime = valueAt(points, a),
    outTime = valueAt(points, b)
  const offset = Math.min(0.0001, length / 40)
  const at = (beat: number, value: number) => ({ beat, value })
  const before = (n: number) => points.filter((p) => p.beat < n)
  const after = (n: number, delta: number) =>
    points.filter((p) => p.beat > n).map((p) => at(p.beat + delta, p.value))
  const result =
    op === 'insert'
      ? [...before(a), at(a, inTime), at(b, inTime), ...after(a, length)]
      : op === 'remove'
        ? [
            ...before(a - offset),
            ...(a > 0 ? [at(Math.max(0, a - offset), inTime)] : []),
            at(a, outTime),
            ...after(b, -length),
          ]
        : [
            ...before(b - offset),
            at(b - offset, outTime),
            at(b, inTime),
            ...points.filter((p) => p.beat > a && p.beat < b).map((p) => at(p.beat + length, p.value)),
            at(b + length, outTime),
            ...after(b, length),
          ]
  if (result.length > 16384 || result.at(-1)!.beat > 32768)
    throw Error('Shorten this range. It would exceed the automation limit.')
  return orderedPoints(result)
}
function shiftMarkers(markers: Marker[], op: RangeEdit, a: number, b: number) {
  const length = b - a
  const result = markers
    .flatMap((m) => {
      if (op === 'split' || op === 'lift') return [m]
      if (op === 'remove') {
        if (m.beat >= a && m.beat < b) return []
        return m.beat < b ? [m] : [{ ...m, beat: m.beat - length }]
      }
      if (op === 'duplicate' && m.beat >= a && m.beat < b)
        return [m, { ...m, id: uid(), beat: m.beat + length }]
      return m.beat < a ? [m] : [{ ...m, beat: m.beat + length }]
    })
    .sort((a, b) => a.beat - b.beat)
  if (result.length > 1024 || result.some((m) => m.beat > 32768))
    throw Error('This edit would move markers past the project limit.')
  return result
}
/** Rearrange an exact section across the full project, splitting crossing regions in source time. */
export function editRange(p: Project, op: RangeEdit): Project {
  const { loopStart: a, loopEnd: b } = p,
    length = b - a
  if (length < 0.01) throw Error('Select a range on the ruler first.')
  if (op === 'duplicate' && b + length > 32768) throw Error('Choose a shorter range to duplicate.')
  const tracks = p.tracks.map((t) => {
    const taken = new Set<string>()
    const clips: Clip[] = []
    const add = (pieces: Clip[], duplicate = false) => {
      for (let c of pieces) {
        if (duplicate || taken.has(c.id)) c = { ...c, id: uid() }
        if (lastBeat(c) > 32768 + epsilon) throw Error('This edit would move a region past beat 32,768.')
        taken.add(c.id)
        clips.push(c)
      }
    }
    for (const c of t.clips) {
      if (op === 'insert') {
        add(part(c, 0, a, 0, p.bpm))
        add(part(c, a, Infinity, length, p.bpm))
      } else if (op === 'duplicate') {
        add(part(c, 0, b, 0, p.bpm))
        add(part(c, a, b, length, p.bpm), true)
        add(part(c, b, Infinity, length, p.bpm))
      } else {
        add(part(c, 0, a, 0, p.bpm))
        if (op === 'split') add(part(c, a, b, 0, p.bpm))
        add(part(c, b, Infinity, op === 'remove' ? -length : 0, p.bpm))
      }
    }
    if (clips.length > 2048) throw Error('This edit would create too many regions on one track.')
    clips.sort((x, y) => x.start - y.start)
    return { ...t, clips, ...mapCurves(t, (c) => movePoints(c, op, a, b)) }
  })
  const markers = p.markers && shiftMarkers(p.markers, op, a, b)
  return {
    ...p,
    ...editTiming(p, op),
    ...changeChords(p, op),
    tracks,
    markers,
    loopStart: op === 'duplicate' ? b : a,
    loopEnd: op === 'duplicate' ? b + length : b,
  }
}
