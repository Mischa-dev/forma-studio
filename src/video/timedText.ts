import { type Doc, type Item, clamp, round, getTime, item } from '../suite/model'
import { words, wordTimes } from '../suite/karaoke'
export const formats = ['SRT', 'VTT', 'LRC', 'TXT'] as const
export type TextFormat = (typeof formats)[number]
export const mime = { SRT: 'application/x-subrip', VTT: 'text/vtt', LRC: 'text/plain', TXT: 'text/plain' }
export function parseTime(text: string) {
  const s = text.trim().replace(',', '.')
  if (!/^\d{1,6}(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return NaN
  const parts = s.split(':').map(Number)
  if (parts.slice(1).some((n) => n >= 60)) return NaN
  return parts.reduce((n, v) => n * 60 + v, 0)
}
export function stamp(t: number, format: 'SRT' | 'VTT' | 'LRC' = 'VTT') {
  const ms = Math.max(0, Math.round(t * 1000))
  const h = Math.floor(ms / 3600000),
    m = Math.floor(ms / 60000),
    s = Math.floor(ms / 1000) % 60
  const row = format === 'LRC' ? [m, s] : [h, m % 60, s]
  return (
    row.map((n) => String(n).padStart(2, '0')).join(':') +
    (format === 'SRT' ? ',' : '.') +
    String(ms % 1000).padStart(3, '0')
  )
}
export function caption(d: Doc, track: string, text: string, start: number, duration = 2) {
  const w = d.width * 0.84,
    h = d.height * 0.154,
    // A tall movie is narrow, and phone apps put their own words and buttons along its bottom.
    tall = d.width / d.height < 0.7,
    line = Math.min(d.height, d.width * 1.35)
  return item('caption', text.slice(0, 100) || 'Subtitle', {
    text,
    lane: track,
    start,
    duration,
    x: d.width / 2,
    y: d.height * (tall ? 0.74 : 0.855),
    w,
    h,
    color: '#ffffff',
    size: line * 0.05,
    weight: 650,
    shadow: 8,
    shadowY: 3,
    outline: line * 0.004,
    strokeColor: '#000000',
  })
}
const decode = (s: string) =>
  s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&')
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function timed(d: Doc, track: string, a: number, b: number, line: string, offset: number) {
  let text = ''
  const hints: { at: number; from: number }[] = []
  for (const part of line.split(/(<[^>\n]{1,140}>)/gu)) {
    if (part.length > 2 && part[0] === '<' && part.at(-1) === '>') {
      const at = parseTime(part.slice(1, -1))
      if (Number.isFinite(at)) hints.push({ at, from: text.length })
    } else text += decode(part)
  }
  if (!text.trim() || a + offset < 0 || b - a < 0.001 || b + offset > 86400) return
  text = text.slice(0, 4000).trimEnd()
  const cue = caption(d, track, text.trim(), round(a + offset, 6), round(b - a, 6))
  if (hints.length) {
    const tokens = words(text)
    const times = tokens.map((w) => hints.findLast((h) => h.from <= w.from)?.at ?? a)
    if (times.length && times.every((v, k) => !k || v >= times[k - 1])) {
      cue.lyrics = {
        mode: 'Word',
        color: d.style?.accent || '#ccff61',
        times: times.map((v) => round(clamp((v - a) / (b - a), 0, 1), 7)),
      }
    }
  }
  return cue
}
export function captions(input: string, d: Doc, track: string, offset = 0) {
  const result: Item[] = []
  const all = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  if (!all.includes('-->')) {
    const shift = Number(all.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000
    const rows: { at: number; body: string }[] = []
    for (const line of all.split('\n')) {
      const body = line.replace(/^(?:\s*\[\d+:\d{1,2}(?:\.\d+)?\])+/, '').trim()
      for (const stamp of line.slice(0, line.length - body.length).matchAll(/\[(\d+:\d{1,2}(?:\.\d+)?)\]/g)) {
        const at = parseTime(stamp[1])
        if (Number.isFinite(at)) rows.push({ at, body })
        if (rows.length > 6000) throw Error('Choose a lyric file with at most 3,000 lines.')
      }
    }
    rows.sort((a, b) => a.at - b.at)
    const last = getTime(d) - offset - shift
    for (const [n, { at, body }] of rows.entries()) {
      if (!body) continue
      const b = rows[n + 1]?.at ?? (last > at ? Math.min(last, at + 5) : at + 3)
      const c = timed(d, track, at, b, body, offset + shift)
      if (c) result.push(c)
    }
    return result
  }
  for (const block of all.split(/\n[ \t]*\n/)) {
    if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue
    const lines = block.split('\n')
    const j = lines.findIndex((l) => l.includes('-->'))
    if (j < 0) continue
    const [a, b] = lines[j].split('-->').map((s) => parseTime(s.trim().split(/\s/)[0]))
    if (!Number.isFinite(a + b) || a < 0 || b <= a) continue
    const c = timed(d, track, a, b, lines.slice(j + 1).join('\n'), offset)
    if (c) result.push(c)
    if (result.length > 3000) throw Error('Choose at most 3,000 subtitle cues.')
  }
  return result.sort((a, b) => a.start - b.start)
}
function enhanced(i: Item, mode: 'LRC' | 'VTT') {
  const s = i.text || '',
    tokens = words(s),
    times = wordTimes(i, tokens)
  const body = mode === 'LRC' ? s.replace(/\n/g, ' ') : s
  if (!tokens.length || !i.lyrics?.times?.length) return escape(body)
  let str = '',
    before = 0,
    last = mode === 'LRC' ? -1 : i.start
  tokens.forEach((word, j) => {
    str += escape(body.slice(before, word.from))
    const at = times[j]
    if (at > last + 0.00051 && at < i.start + i.duration - 0.00051) {
      str += '<' + stamp(at, mode) + '>'
      last = at
    }
    str += escape(word.text)
    before = word.to
  })
  return str + escape(body.slice(before))
}
export function exportText(items: Item[], format: TextFormat) {
  const rows = items.filter((i) => i.type === 'caption' && i.text?.trim()).sort((a, b) => a.start - b.start)
  if (!rows.length) return ''
  if (format === 'TXT') return rows.map((i) => i.text).join('\n') + '\n'
  if (format === 'LRC')
    return (
      rows
        .map((i, k) => {
          const stop = i.start + i.duration
          const separate = !rows[k + 1] || rows[k + 1].start > stop + 0.00051
          return (
            '[' +
            stamp(i.start, format) +
            ']' +
            enhanced(i, format) +
            (separate ? '\n[' + stamp(stop, format) + ']' : '')
          )
        })
        .join('\n') + '\n'
    )
  return (
    (format === 'VTT' ? 'WEBVTT\n\n' : '') +
    rows
      .map(
        (i, n) =>
          (format === 'SRT' ? n + 1 + '\n' : '') +
          stamp(i.start, format) +
          ' --> ' +
          stamp(i.start + i.duration, format) +
          '\n' +
          (format === 'SRT' ? i.text : enhanced(i, format)) +
          '\n',
      )
      .join('\n')
  )
}
export function subtitles(d: Doc, format: TextFormat = 'SRT') {
  const solo = d.lanes.some((l) => l.solo)
  return exportText(
    d.items.filter((i) => !i.hidden && d.lanes.some((l) => l.id === i.lane && !l.mute && (l.solo || !solo))),
    format,
  )
}
