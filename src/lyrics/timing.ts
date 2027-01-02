import { type Doc, type Item, clamp, round } from '../suite/model'
import { syncText, wordTimes, words } from '../suite/karaoke'
import { caption, end, frame } from '../video/timeline'
import type { Heard, Pin } from './align'

const section =
  /^(intro|outro|verse|chorus|pre-?chorus|post-?chorus|bridge|hook|refrain|interlude|instrumental|solo)(\s+\d+)?(\s*[([]?\s*(x\s?\d+|\d+\s?x)\s*[)\]]?)?\s*:?$/i
/** A name for a part of the song, and not something sung. A bare word counts only where a heading would stand. */
function heading(l: string, before = '', after = '') {
  const inside = l.match(/^\((.*)\)$/)?.[1] ?? l
  if (!section.test(inside)) return false
  return inside !== l || /[\d:]/.test(l) || (!before && !!after)
}
/** The lyrics ask for something to be repeated, which Forma can't do by itself. */
export const hasRepeats = (text: string) => /(^|[\s([])(x\s?\d+|\d+\s?x)\s*[)\]]?\s*:?\s*$/im.test(text)
/** Lyrics as people paste them, without section names such as [Chorus] or blank lines. */
export function lyricLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) =>
      l
        // Timecodes from an LRC file. The singing is a better guide.
        .replace(/^(\s*\[\d+:\d{1,2}(?:[.:]\d+)?\])+/, '')
        .replace(/<\d+:\d{1,2}(?:[.:]\d+)?>/g, '')
        // Names in brackets, and how often to repeat a line.
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\s*\(\s*(x\s?\d+|\d+\s?x)\s*\)\s*$/i, '')
        .trim(),
    )
    .filter((l, k, all) => /[\p{L}\p{N}]/u.test(l) && !heading(l, all[k - 1], all[k + 1]))
}
export const wordsOf = (text = '') => words(text).map((w) => w.text)

const rate = 16000
/** Held notes carry on after the last letter was heard, so follow the voice until it stops. */
export function voiceEnds(voice: Float32Array) {
  const size = rate / 50
  const level = new Float32Array(Math.floor(voice.length / size))
  for (let k = 0; k < level.length; k++) {
    let sum = 0
    for (let i = k * size; i < (k + 1) * size; i++) sum += voice[i] ** 2
    level[k] = Math.sqrt(sum / size)
  }
  const loud = level.slice().sort()[Math.floor(level.length * 0.92)] || 0
  return (from: number, limit: number) => {
    let quiet = 0,
      k = Math.round(from * 50)
    const last = Math.min(level.length, Math.round(limit * 50))
    for (; k < last && quiet < 6; k++) quiet = level[k] < loud * 0.09 ? quiet + 1 : 0
    return clamp((k - quiet) / 50, from, Math.max(from, limit))
  }
}

/** Put a line's words at these times. The line itself runs from its first word to where the voice stops. */
export function setLine(i: Item, starts: number[], stop: number, fps: number): Item {
  const start = Math.max(0, Math.floor(starts[0] * fps + 0.001) / fps)
  const last = Math.max(start + 1 / fps, frame(stop, fps))
  const duration = round(last - start, 7)
  return {
    ...i,
    start: round(start, 7),
    duration,
    lyrics: {
      mode: i.lyrics?.mode || 'Word',
      color: i.lyrics?.color || '#ffffff',
      times: starts.map((t) => round(clamp((t - start) / duration, 0, 1), 7)),
    },
  }
}
export function makeLines(
  d: Doc,
  track: string,
  lines: string[],
  heard: Heard[],
  ends: (from: number, limit: number) => number,
  old?: Item[],
  /** Lines whose end was set by hand. */
  held: ReadonlySet<string> = new Set(),
) {
  let n = 0
  return lines.map((text, k) => {
    const count = wordsOf(text).length
    const rows = heard.slice(n, n + count)
    n += count
    const next = heard[n]?.start ?? Infinity
    const from = Math.max(rows.at(-1)!.end, rows.at(-1)!.start + 0.1)
    const stop = Math.min(next, ends(Math.min(from, next), Math.min(next, from + 8)))
    const base = old?.[k] || caption(d, track, text, rows[0].start, 1)
    const kept = held.has(base.id + ':end') ? Math.min(next, end(base)) : stop
    return setLine(
      syncText(base, text),
      rows.map((r) => r.start),
      Math.max(kept, rows.at(-1)!.start + 1 / d.fps),
      d.fps,
    )
  })
}

/**
 * Move one word. Its neighbors stay, so it can only go as far as they are. The
 * last word takes the end of the line along. One past the last word is that end.
 */
export function moveWord(list: Item[], line: number, word: number, at: number, fps: number, length = Infinity): Item {
  const i = list[line],
    times = wordTimes(i)
  const limit = Math.max(end(i), Math.min(list[line + 1]?.start ?? length, length))
  if (word === times.length) return setLine(i, times, clamp(at, times.at(-1)! + 0.1, limit), fps)
  const before = word ? times[word - 1] + 0.02 : line ? list[line - 1].start + 1 / fps : 0
  const after = times[word + 1] ?? limit - 0.08
  times[word] = clamp(at, before, Math.max(before, after - 0.02))
  const last = times.at(-1)! + 0.1
  return setLine(i, times, last > end(i) ? Math.min(limit, last + 0.1) : end(i), fps)
}
/** Which word of the old text each word of the new text is. New and changed words have none. */
export function sameWords(before: string[], after: string[]) {
  const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const a = before.map(plain),
    b = after.map(plain)
  if (a.length === b.length) return b.map((_, k) => k)
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  const out = b.map(() => -1)
  for (let i = 0, j = 0; i < a.length && j < b.length; )
    if (a[i] === b[j]) out[j++] = i++
    else if (best[i + 1][j] >= best[i][j + 1]) i++
    else j++
  return out
}
/** Correct the words of a line. Words that were there before keep their times, and new ones share the time between them. */
export function rewordLine(i: Item, text: string, fps: number): Item {
  const next = wordsOf(text),
    old = wordTimes(i)
  const from = sameWords(wordsOf(i.text), next)
  const times = from.map((k) => (k < 0 ? NaN : old[k]))
  for (let a = 0; a < times.length; a++) {
    if (!Number.isNaN(times[a])) continue
    let b = a
    while (b < times.length && Number.isNaN(times[b])) b++
    const right = times[b] ?? end(i)
    if (!a) times[a] = b < times.length ? Math.max(0, right - 0.25 * b) : i.start
    const left = times[a ? a - 1 : 0],
      first = a ? a : 1
    for (let k = first; k < b; k++) times[k] = left + ((right - left) * (k - first + 1)) / (b - first + 1)
    a = b
  }
  const named = syncText(i, text)
  return next.length === old.length ? named : setLine(named, times, end(i), fps)
}
/** How a hand-placed word is remembered. One past the last word is the end of the line. */
export const placeKey = (line: Item, word: number) => line.id + ':' + (word < wordsOf(line.text).length ? word : 'end')
/** Hand-placed words, numbered through the song. Keys are line id and word number. */
export function pinsOf(list: Item[], fixed: ReadonlySet<string>): Pin[] {
  let n = 0
  return list.flatMap((i) => {
    const first = n,
      times = wordTimes(i)
    n += times.length
    return times.flatMap((at, k) => (fixed.has(i.id + ':' + k) ? [{ word: first + k, at }] : []))
  })
}
