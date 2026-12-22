import { type Segment } from '../speech/models'

/** What was found in one file. Rebuilt when it is missing or from an older version. */
export type Found = {
  version: 1
  /** One entry for each moment looked at, with 512 numbers from -127 to 127. */
  shown?: { times: number[]; every: number; data: Int8Array; stills: (Blob | undefined)[] }
  said?: Segment[]
}
export type Moment = {
  source: string
  /** Seconds into the file. */
  from: number
  to: number
  /** The clearest moment in between. */
  at: number
  score: number
  still?: Blob
  /** The words, when they were spoken. */
  text?: string
}
export const depth = 512
/** Only the direction matters, so each picture uses the full range. */
export function pack(v: ArrayLike<number>) {
  let most = 1e-9
  for (let k = 0; k < v.length; k++) most = Math.max(most, Math.abs(v[k]))
  return Int8Array.from(v, (n) => Math.round((n / most) * 127))
}
/** Words that fit any picture. A search has to fit better than these. */
export const plain = ['a photo of', 'a photo', 'a picture of something']
export const sentence = (query: string) => 'a photo of ' + query.trim()
// Tried with 20 searches on 24 varied photos: right answers were 0.027 or more
// above the plain words. Things that weren't there usually stay below 0.02, but
// a long description of something absent reached 0.031, so weak finds can be wrong.
export const enough = 0.026

const dot = (a: Int8Array, k: number, b: ArrayLike<number>) => {
  let n = 0,
    size = 0
  for (let j = 0; j < depth; j++) {
    const v = a[k * depth + j]
    n += v * b[j]
    size += v * v
  }
  return size ? n / Math.sqrt(size) : 0
}
/** Moments that look like the words, best first. Neighbouring pictures become one moment. */
export function shownMoments(
  source: string,
  length: number,
  shown: NonNullable<Found['shown']>,
  words: Float32Array,
  common: Float32Array[],
): Moment[] {
  const { times, data, every, stills } = shown
  const scores = times.map((_, k) => {
    const usual = common.reduce((n, c) => n + dot(data, k, c), 0) / Math.max(1, common.length)
    return dot(data, k, words) - usual
  })
  const list: Moment[] = []
  let best = -1
  scores.forEach((score, k) => {
    if (score < enough) return
    const from = Math.max(0, times[k] - every / 2),
      to = length ? Math.min(length, times[k] + every / 2) : 0
    const last = list.at(-1)
    if (last && best >= 0 && from <= last.to + 0.01 && scores[k - 1] >= enough) {
      last.to = to
      if (score > last.score) Object.assign(last, { score, at: times[k], still: stills[k] })
    } else list.push({ source, from, to, at: times[k], score, still: stills[k] })
    best = k
  })
  return list
}
const plainWords = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .match(/[\p{L}\p{N}]+/gu) || []
/** Moments where the words were said. Each word may be cut short, and all must be near each other. */
export function saidMoments(
  source: string,
  said: Segment[],
  query: string,
  still?: (at: number) => Blob | undefined,
) {
  const wanted = plainWords(query)
  if (!wanted.length) return []
  const phrase = wanted.join(' ')
  const list: Moment[] = []
  const lines = said.map((s) => plainWords(s.text))
  lines.forEach((words, k) => {
    const has = (row: string[], w: string) => row.some((v) => (w.length < 3 ? v === w : v.startsWith(w)))
    if (!wanted.some((w) => has(words, w))) return
    const alone = wanted.every((w) => has(words, w))
    // A sentence can run on into the next line.
    const next = lines[k + 1] || []
    const both =
      !alone && said[k + 1]?.start - said[k].end < 1.5 && wanted.every((w) => has(words, w) || has(next, w))
    if (!alone && !both) return
    const end = both ? k + 1 : k
    const text = said
      .slice(k, end + 1)
      .map((s) => s.text.trim())
      .join(' ')
    const exact = plainWords(text).join(' ').includes(phrase)
    list.push({
      source,
      from: said[k].start,
      to: said[end].end,
      at: said[k].start,
      score: exact ? 1 : 0.6,
      text,
      still: still?.(said[k].start),
    })
  })
  return list
}
/** The picture that was kept closest to a moment. */
export function stillAt(shown: Found['shown'], at: number) {
  if (!shown) return
  let best: Blob | undefined,
    gap = Infinity
  shown.times.forEach((t, k) => {
    if (shown.stills[k] && Math.abs(t - at) < gap) {
      gap = Math.abs(t - at)
      best = shown.stills[k]
    }
  })
  return best
}
