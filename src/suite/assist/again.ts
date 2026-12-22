import { clamp } from '../model'
import type { Operation } from './protocol'
import type { Again } from './words'

/** What was applied last, so “a bit more” has something to be more of. */
export type Asked = { actions: Operation[]; selection: string[] }

function scaled(a: Operation, k: number): Operation | undefined {
  if (a.op === 'look' && a.values && !a.preset) {
    const values = Object.fromEntries(
      Object.entries(a.values).map(([key, v]) => [key, typeof v === 'number' ? v * k : v]),
    )
    return { op: 'look', values, relative: true }
  }
  if (a.op === 'move')
    return {
      op: 'move',
      ...(a.x !== undefined ? { x: a.x * k } : {}),
      ...(a.y !== undefined ? { y: a.y * k } : {}),
      ...(a.rotate !== undefined ? { rotate: a.rotate * k } : {}),
      ...(a.scale !== undefined ? { scale: a.scale ** k } : {}),
    }
  if (a.op === 'effect' && !a.remove && a.name !== 'all')
    return {
      ...a,
      target: undefined,
      amount: clamp((a.amount ?? 0.5) * (k > 0 ? 1.4 : 0.6), 0.05, 1),
      ...(a.size !== undefined ? { size: clamp(a.size * (k > 0 ? 1.4 : 0.6), 0, 1000) } : {}),
    }
  if (a.op === 'animate')
    return {
      ...a,
      target: undefined,
      amount: clamp((a.amount ?? 0.18) * (k > 0 ? 1.5 : 0.5), 0.01, 5),
    }
  if (a.op === 'transition')
    return {
      ...a,
      target: undefined,
      seconds: clamp((a.seconds ?? 0.6) * (k > 0 ? 1.5 : 0.6), 0.05, 10),
    }
}
/** The last request, done again, further, or partly taken back. Nothing when that has no meaning. */
export function repeatLast(last: Asked | undefined, how: Again): Operation[] | undefined {
  if (!last?.actions.length) return
  if (how === 'same') return last.actions.map((a) => ('target' in a ? { ...a, target: undefined } : a))
  const next = last.actions.map((a) => scaled(a, how === 'more' ? 1 : -0.5))
  return next.every((a) => a) ? (next as Operation[]) : undefined
}

const opposites = [
  ['louder', 'quieter'],
  ['higher', 'lower'],
  ['up', 'down'],
  ['faster', 'slower'],
  ['brighter', 'darker'],
  ['busier', 'simpler'],
  ['more', 'less'],
  ['harder', 'softer'],
  ['bigger', 'smaller'],
  ['looser', 'tighter'],
  ['warmer', 'colder'],
  ['wider', 'narrower'],
  ['drier', 'wetter'],
  ['boost', 'cut'],
  ['raise', 'reduce'],
  ['increase', 'decrease'],
]
/** The same idea in the wording of a command, for Music: “busier” again, or back by half. */
export function repeatRequest(last: string | undefined, how: Again): string | undefined {
  if (!last) return
  if (how === 'same') return last
  const words = new Map(opposites.flatMap(([a, b]) => [[a, b] as const, [b, a] as const]))
  const re = new RegExp('\\b(?:' + [...words.keys()].join('|') + ')\\b', 'gi')
  if (!re.test(last)) return
  if (how === 'more') return last
  return last
    .replace(re, (w) => words.get(w.toLowerCase())!)
    .replace(/\b\d+(?:\.\d+)?\b(?= ?(?:%|db|decibels?|semitones?|bpm))/gi, (n) =>
      String(Math.max(1, Math.round(Number(n) / 2))),
    )
    .replace(/\b(?:much|a lot|way|really|very) (?=\w)/gi, 'a bit ')
}
