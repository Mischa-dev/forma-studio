import { type Doc, type Item, clamp, round } from '../suite/model'
import { syncText, wordTimes, words } from '../suite/karaoke'
import { caption, end, frame } from '../video/timeline'
import type { Heard, Pin } from './align'

/** Lyrics as people paste them, without section names such as [Chorus] or blank lines. */
export function lyricLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) =>
      l
        // Timecodes from an LRC file. The singing is a better guide.
        .replace(/^(\s*\[\d+:\d{1,2}(?:[.:]\d+)?\])+/, '')
        .replace(/<\d+:\d{1,2}(?:[.:]\d+)?>/g, '')
        .trim(),
    )
    .filter(
      (l) =>
        /[\p{L}\p{N}]/u.test(l) &&
        !/^\[[^\]]*\]$/.test(l) &&
        !/^\(?(intro|outro|verse|chorus|pre-?chorus|post-?chorus|bridge|hook|refrain|interlude|instrumental|solo)(\s+\d+)?\)?\s*:?$/i.test(l),
    )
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
    return setLine(
      syncText(base, text),
      rows.map((r) => r.start),
      Math.max(stop, rows.at(-1)!.start + 1 / d.fps),
      d.fps,
    )
  })
}

/** Move one word. Its neighbors stay, so it can only go as far as they are. */
export function moveWord(list: Item[], line: number, word: number, at: number, fps: number): Item {
  const i = list[line],
    times = wordTimes(i)
  const before = word ? times[word - 1] + 0.02 : line ? list[line - 1].start + 1 / fps : 0
  const after = times[word + 1] ?? end(i)
  times[word] = clamp(at, before, Math.max(before, after - 0.02))
  return setLine(i, times, end(i), fps)
}
/** Move a whole line, keeping its rhythm. */
export function moveLine(i: Item, start: number, fps: number): Item {
  const at = Math.max(0, frame(start, fps))
  return { ...i, start: at }
}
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
