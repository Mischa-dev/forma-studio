import { type Doc, type Item, type Lyrics, type Lane, nano, clamp, round, lane } from '../suite/model'
import { words, wordTimes, syncText } from '../suite/karaoke'
import { end, frame, sorted, unlocked, caption } from './timeline'
import type { Section } from './alignment'
import type { Resources } from '../suite/media'
import { mix, type Held } from './mix'

export const presets = ['Studio', 'Subtitles', 'Headline', 'Pulse', 'Ballad', 'Typewriter'] as const
export type CaptionPreset = (typeof presets)[number]
export type Mode = 'Lines' | 'Words'
export function captionStyle(d: Doc, preset: CaptionPreset): Partial<Item> {
  const h = Math.min(d.height, d.width * 1.25)
  const shadow = { shadow: round(h * 0.009), shadowColor: '#000000', shadowY: h * 0.003 }
  const base = {
    ...shadow,
    weight: 650,
    outline: h * 0.0045,
    strokeColor: '#000000',
    color: '#ffffff',
    x: d.width / 2,
    y: d.height * 0.84,
    w: d.width * 0.88,
    h: h * 0.19,
    font: 'Inter Variable' as const,
    size: h * 0.049,
    textBox: undefined,
    radius: 0,
    tracking: 0,
    align: 'center' as const,
  }
  const accent = d.style?.accent || '#ceff4f'
  const paint = (mode: Lyrics['mode'], color = accent) => ({ mode, color })
  if (preset === 'Studio')
    return {
      ...base,
      color: d.style?.ink || base.color,
      font: d.style?.display || 'Space Grotesk Variable',
      weight: d.style?.weight || 680,
      lyrics: paint('Word'),
    }
  if (preset === 'Subtitles') return { ...base, lyrics: paint('Plain') }
  if (preset === 'Headline')
    return {
      ...base,
      font: 'Anton',
      weight: 400,
      y: d.height * 0.63,
      size: h * 0.084,
      h: h * 0.32,
      outline: h * 0.006,
      lyrics: paint('Trail', '#ffd579'),
    }
  if (preset === 'Ballad')
    return {
      ...base,
      font: 'Bodoni Moda Variable',
      color: '#fff7ed',
      weight: 590,
      size: h * 0.061,
      h: h * 0.26,
      outline: h * 0.003,
      y: d.height * 0.8,
      lyrics: paint('Sweep', '#ffa67d'),
    }
  if (preset === 'Typewriter')
    return {
      ...base,
      font: 'IBM Plex Mono',
      weight: 500,
      size: h * 0.043,
      textBox: '#16161a',
      radius: h * 0.009,
      outline: 0,
      h: h * 0.165,
      lyrics: paint('Reveal', '#ffffff'),
    }
  return {
    ...base,
    font: 'Space Grotesk Variable',
    weight: 720,
    size: h * 0.064,
    h: h * 0.26,
    tracking: -h * 0.0013,
    y: d.height * 0.78,
    lyrics: paint('Word', '#78f2ff'),
  }
}
export function applyCaptionStyle(i: Item, style: Partial<Item>) {
  const next = { ...i, ...style }
  if (style.lyrics) next.lyrics = { ...i.lyrics, ...style.lyrics }
  if (next.size) next.size = clamp(next.size, 1, 8192)
  return next
}
export const weight = (s: string) => Math.sqrt(Math.max(1, s.length)) + (/[,.!?…:;]$/.test(s) ? 0.8 : 0)
export function parseLines(text: string) {
  const list = text
    .trim()
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!list.length) throw Error('Enter one or more lines first.')
  if (list.some((x) => x.length > 2000))
    throw Error('Split long lines into phrases of 2,000 characters or less.')
  if (list.length > 3000) throw Error('Add up to 3,000 lines at a time.')
  return list
}
function fractions(times: number[], start: number, duration: number) {
  return times.map((v) => round(clamp((v - start) / duration, 0, 1), 7))
}
export function retime(cue: Item, start: number, stop: number) {
  if (start < 0 || stop > 86400 || stop - start < 0.001)
    throw Error('Each line needs a valid start and end time.')
  const duration = round(stop - start, 7)
  const stretch = duration / cue.duration
  const keys = cue.keys?.map((k) => ({ ...k, at: clamp(k.at * stretch, 0, 86400) }))
  return {
    ...cue,
    start: round(start, 7),
    duration,
    keys,
    fadeIn: cue.fadeIn && Math.min(duration, cue.fadeIn),
    fadeOut: cue.fadeOut && Math.min(duration, cue.fadeOut),
  }
}
export function distribute(
  d: Doc,
  track: string,
  lines: string[],
  a: number,
  b: number,
  mode: 'Even' | 'Phrasing' | 'Beats' | 'Pauses',
  every: number,
  sections?: Section[],
) {
  const weights = lines.map((s) => (mode === 'Even' ? 1 : words(s).reduce((v, n) => v + weight(n.text), 0)))
  const unit = (b - a) / weights.reduce((v, n) => v + n, 0)
  let next = a
  if (b <= a || a < 0 || b > 86400) throw Error('Choose a valid time range.')
  return lines.map((text, k) => {
    const mark = sections?.[k]
    const start = frame(mark ? a + mark.a : next, d.fps)
    next += mode === 'Beats' ? (60 * every) / d.bpm : weights[k] * unit
    const stop = frame(mark ? a + mark.b : next, d.fps)
    if (stop > 86400 || stop - start < 0.8 / d.fps) throw Error('Choose a longer range or use fewer lines.')
    const cue = caption(d, track, text, start, round(stop - start, 7))
    if (mark)
      cue.lyrics = {
        mode: 'Word',
        color: d.style?.accent || '#ccff61',
        times: fractions(
          mark.words.map((t) => t + a),
          start,
          cue.duration,
        ),
      }
    return cue
  })
}
export function onTrack(d: Doc, id: string) {
  return sorted(d.items.filter((i) => i.type === 'caption' && i.lane === id))
}
export function cueTracks(d: Doc) {
  const ids = new Set(d.items.filter((i) => i.type === 'caption').map((i) => i.lane))
  return d.lanes.filter((l) => ids.has(l.id))
}
export function addCues(d: Doc, items: Item[], track?: Lane, name = 'Lyrics', replace = false) {
  if (!items.length) throw Error('Add a line of text first.')
  if (track?.locked) throw Error('Unlock the track first.')
  const target = track || lane('title', name.slice(0, 70).trim() || 'Lyrics', '#ffbc84')
  const removing = (i: Item) => replace && i.lane === target.id && i.type === 'caption'
  if (d.items.some((i) => removing(i) && !unlocked(d, i))) throw Error('Unlock the caption clips first.')
  if (!track && d.lanes.length >= 64) throw Error('Remove an empty track first.')
  const retained = d.items.filter((i) => !removing(i))
  if (retained.length + items.length > 3000) throw Error('A sequence can contain up to 3,000 clips.')
  return {
    target,
    doc: {
      ...d,
      lanes: track ? d.lanes : [target, ...d.lanes],
      items: [...retained, ...items.map((c) => ({ ...c, lane: target.id }))],
    },
  }
}

export function tapList(cues: Item[], mode: Mode) {
  return cues.flatMap((cue, k) => {
    const tokens = words(cue.text || '')
    return mode === 'Words'
      ? tokens.map((token, j) => ({ cue: k, word: j, text: token.text }))
      : [{ cue: k, word: 0, text: cue.text || '' }]
  })
}
export function perform(cues: Item[], taps: number[], mode: Mode, stop: number, fps: number) {
  const marks = tapList(cues, mode),
    times = taps.map((t) => frame(t, fps))
  if (!marks.length || taps.length !== marks.length)
    throw Error('Tap each ' + (mode === 'Words' ? 'word' : 'line') + ' before applying.')
  if (times.some((v, k) => v < 0 || !Number.isFinite(v) || (k && v <= times[k - 1])))
    throw Error('Taps must move forward by at least one frame.')
  if (stop < times.at(-1)! + 0.5 / fps) throw Error('The last tap must come before the end.')
  const grouped: number[][] = cues.map(() => [])
  marks.forEach((m, k) => grouped[m.cue].push(times[k]))
  if (grouped.some((t) => !t.length)) throw Error('Remove empty phrases before tapping.')
  return cues.map((cue, k) => {
    const a = grouped[k][0],
      b = grouped[k + 1]?.[0] ?? frame(stop, fps)
    const next = retime(cue, a, b)
    if (mode === 'Words')
      next.lyrics = {
        color: cue.lyrics?.color || '#ccff61',
        mode: !cue.lyrics || cue.lyrics.mode === 'Plain' ? 'Word' : cue.lyrics.mode,
        times: fractions(grouped[k], a, b - a),
      }
    return next
  })
}
export function splitCaption(cue: Item, cursor: number, at: number, fps: number) {
  const text = cue.text || '',
    parts = words(text)
  if (parts.length < 2) throw Error('Add at least two words to split the line.')
  const stamps = wordTimes(cue, parts)
  const pick = Math.round(parts.length * 0.5)
  let idx =
    cursor > 0 && cursor < text.length
      ? parts.findIndex((p) => p.from >= cursor)
      : at > cue.start && at < end(cue)
        ? stamps.findIndex((t) => t >= at - 0.45 / fps)
        : pick
  if (idx < 1 || idx >= parts.length) idx = pick
  const cut = frame(at > cue.start && at < end(cue) ? at : stamps[idx], fps)
  if (cut - cue.start < 0.5 / fps || end(cue) - cut < 0.5 / fps)
    throw Error('Move the playhead inside this line.')
  const arr = [
    syncText(retime(cue, cue.start, cut), text.slice(0, parts[idx].from).trim()),
    { ...syncText(retime(cue, cut, end(cue)), text.slice(parts[idx].from).trim()), id: nano() },
  ]
  if (cue.lyrics?.times)
    for (const [k, c] of arr.entries()) {
      c.lyrics = {
        ...cue.lyrics,
        span: undefined,
        done: undefined,
        times: fractions(k ? stamps.slice(idx) : stamps.slice(0, idx), c.start, c.duration),
      }
    }
  return arr
}
export function joinCaption(a: Item, b: Item) {
  const str = [a.text, b.text].filter(Boolean).join(' ')
  if (str.length > 4000) throw Error('Keep lines below 4,000 characters.')
  const next = syncText(retime(a, a.start, Math.max(end(a), end(b))), str)
  if (a.lyrics || b.lyrics) {
    const times = [...wordTimes(a), ...wordTimes(b)]
    next.lyrics = {
      ...(a.lyrics || b.lyrics!),
      span: undefined,
        done: undefined,
      times: fractions(times, next.start, next.duration),
    }
  }
  return next
}
export async function speechPCM(
  d: Doc,
  r: Resources,
  a: number,
  b: number,
  track: string,
  signal: AbortSignal,
  progress?: (n: number) => void,
) {
  const length = b - a
  if (length <= 0 || length > 600) throw Error('Choose an audio range up to 10 minutes long.')
  const music = track
    ? { ...d, lanes: d.lanes.map((l) => ({ ...l, solo: l.id === track, mute: l.id !== track })) }
    : d
  const mono = new Float32Array(Math.ceil(length * 16000))
  const held: Held = new Map()
  for (let k = 0; k < length; k += 20) {
    signal.throwIfAborted()
    progress?.(k / length)
    const buffer = await mix(r, music, a + k, Math.min(20, length - k), signal, held)
    const x = buffer.getChannelData(0),
      y = buffer.getChannelData(1)
    for (let i = 0; i + 2 < buffer.length; i += 3)
      mono[k * 16000 + i / 3] = (x[i] + x[i + 1] + x[i + 2] + y[i] + y[i + 1] + y[i + 2]) / 6
  }
  return mono
}
export async function alignAudio(
  d: Doc,
  r: Resources,
  a: number,
  b: number,
  track: string,
  lines: string[],
  signal: AbortSignal,
  gate = 0,
) {
  const mono = await speechPCM(d, r, a, b, track, signal)
  const groups = lines.map((s) => words(s).map((w) => weight(w.text)))
  return new Promise<Section[]>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./alignment.worker.ts', import.meta.url), { type: 'module' })
    const abort = () => {
      stop()
      reject(signal.reason)
    }
    function stop() {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    worker.onmessage = (e) => {
      stop()
      if (!e.data.length) reject(Error('No voice or audio detected in this range.'))
      else resolve(e.data)
    }
    worker.onerror = () => {
      stop()
      reject(Error('Could not analyze this track. Try Phrasing or Beats.'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.postMessage([mono, 16000, groups, gate], [mono.buffer])
  })
}
