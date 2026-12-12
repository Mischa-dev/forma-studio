import { type Note, type Project, clamp, noteName } from '../model'
import { chordName } from '../chords'
import { drumName, kitRow } from '../rhythm'
import {
  type Bar,
  type Signature,
  type Clef,
  type Quant,
  type NoteTime,
  beat,
  tick,
  slices,
  symbols,
  spellPitch,
  pitchAt,
} from './events'

export type SheetClef = Clef | 'Percussion'
export type Staff = { top: number; origin: number; bass: boolean; drums: boolean }
export type Layout = { staffs: Staff[]; height: number }
export type Hit = { x: number; y: number; note: Note; line: number; staff: Staff }
export type Style = { ink: string; rule: string; muted: string; chord: string; accent: string; guide: string }
export type Context = {
  p: Project
  key: Signature
  clef: SheetClef
  layout: Layout
  quant: Quant
  style: Style
  labels?: boolean
  selected?: string
}
type G = CanvasRenderingContext2D
const percuss = new Map<number, number>([
  [36, 31],
  [41, 32],
  [43, 32],
  [45, 33],
  [38, 35],
  [40, 35],
  [37, 35],
  [39, 36],
  [47, 36],
  [48, 37],
  [50, 38],
  [42, 39],
  [44, 29],
  [46, 40],
  [49, 41],
  [57, 41],
  [51, 38],
  [53, 37],
  [52, 42],
  [55, 40],
  [56, 37],
  [59, 38],
])
const symbolsForDrums = [44, 36, 36, 41, 45, 38, 38, 47, 48, 51, 42, 46, 49, 52]
export const lineFor = (pitch: number, staff: Staff, key: Signature) =>
  staff.drums ? percuss.get(kitRow(pitch)) || 39 : spellPitch(pitch, key).line
export const pitchFor = (line: number, staff: Staff, key: Signature, alter = 0) =>
  staff.drums ? symbolsForDrums[clamp(line - 29, 0, 13)] : pitchAt(line, key, alter)
export const yFor = (line: number, staff: Staff) => staff.top + (staff.origin - line) * 5
export const lineAt = (y: number, staff: Staff) => staff.origin + Math.round((staff.top - y) / 5)
export const closestStaff = (y: number, layout: Layout) =>
  layout.staffs.length > 1 && y > (layout.staffs[0].top + 40 + layout.staffs[1].top) / 2
    ? layout.staffs[1]
    : layout.staffs[0]
export function systemLayout(clef: SheetClef, notes: Note[], key: Signature, labels = false): Layout {
  const grand = clef === 'Grand'
  const staves: Staff[] = []
  for (const bass of grand ? [false, true] : [clef === 'Bass']) {
    const origin = bass ? 26 : 38
    staves.push({ top: 0, origin, bass, drums: clef === 'Percussion' })
  }
  let height = 0
  for (const [j, staff] of staves.entries()) {
    let hi = 0,
      lo = 40
    for (const n of notes) {
      if (grand && n.pitch < 60 !== staff.bass) continue
      const y = yFor(lineFor(n.pitch, staff, key), staff)
      hi = Math.min(hi, y)
      lo = Math.max(lo, y)
    }
    staff.top = Math.ceil(height + (j ? 22 : 55) - hi)
    height = staff.top + lo + (j < staves.length - 1 ? 25 : labels ? 41 : 30)
  }
  return { staffs: staves, height }
}
export function metrics(b: Bar, ctx: Context, heading: boolean, signature = heading) {
  const left = heading ? 50 + (ctx.clef === 'Percussion' ? 0 : Math.abs(ctx.key.fifths) * 9) : 7
  const indent = left + (signature ? (b.beats > 9 || b.unit > 9 ? 32 : 23) : 0) + 22
  const positions = new Set(b.notes.flatMap((n) => [Math.max(n.start, b.start), Math.min(b.end, n.end)]))
  const density = Math.min(144, (positions.size * 23) / beat(b.end - b.start))
  const span = Math.max(100, Math.max(70, density) * beat(b.end - b.start))
  return { left, indent, span, width: indent + span + 10, heading, signature }
}
export type Measure = ReturnType<typeof metrics>
export const across = (b: Bar, m: Measure, at: number) =>
  m.indent + ((at - b.start) / (b.end - b.start)) * m.span
export const timeAt = (b: Bar, m: Measure, x: number) =>
  beat(b.start + ((x - m.indent) / m.span) * (b.end - b.start))

function rule(g: G, x: number, y: number, a: number, b: number, stroke: string, thickness = 1) {
  g.strokeStyle = stroke
  g.lineWidth = thickness
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(a, b)
  g.stroke()
}
function glyph(g: G, char: number, x: number, y: number, ink: string, size = 40) {
  g.fillStyle = ink
  g.font = size + 'px Bravura'
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.fillText(String.fromCodePoint(char), x, y)
}
function text(
  g: G,
  value: string,
  x: number,
  y: number,
  color: string,
  size = 12,
  center = false,
  maxWidth = 260,
) {
  g.fillStyle = color
  g.textAlign = center ? 'center' : 'left'
  g.font = '560 ' + size + 'px "Inter Variable", sans-serif'
  g.textBaseline = 'alphabetic'
  g.fillText(value, x, y, maxWidth)
}
function timeDigit(g: G, n: number, x: number, y: number, color: string) {
  const str = String(n)
  Array.from(str).forEach((c, j) => glyph(g, 0xe080 + Number(c), x + 14 * j - str.length * 7, y, color))
}
function staff(g: G, b: Bar, m: Measure, ctx: Context, st: Staff) {
  const { ink, rule: color } = ctx.style
  const { top, bass, drums } = st
  for (let k = 0; k < 5; k++) rule(g, 0, top + k * 10, m.width, top + k * 10, color, 0.95)
  if (m.heading) {
    glyph(g, drums ? 0xe069 : bass ? 0xe062 : 0xe050, 9, top + (drums ? 20 : bass ? 10 : 30), ink)
    const n = ctx.key.fifths
    if (!drums)
      for (let j = 0; j < Math.abs(n); j++) {
        const y = (n > 0 ? [0, 3, -1, 2, 5, 1, 4] : [4, 1, 5, 2, 6, 3, 7])[j] + (bass ? 2 : 0)
        glyph(g, n > 0 ? 0xe262 : 0xe260, 44 + j * 9, top + y * 5, ink, 34)
      }
  }
  if (m.signature) {
    const x = m.left + (b.beats > 9 || b.unit > 9 ? 15 : 9)
    timeDigit(g, b.beats, x, top + 10, ink)
    timeDigit(g, b.unit, x, top + 30, ink)
  }
}
type Rendered = ReturnType<typeof symbols>[number] & {
  x: number
  positions: { note: NoteTime; line: number; y: number }[]
  center: number
}
function lineSymbols(b: Bar, ctx: Context, st: Staff, m: Measure) {
  const notes = ctx.clef === 'Grand' ? b.notes.filter((q) => st.bass === q.note.pitch < 60) : b.notes
  return slices(b, notes)
    .flatMap((event) => symbols(b, event, ctx.quant === 'Auto' || ctx.quant.endsWith('T')))
    .map((row) => {
      const positions = row.notes
        .map((note) => {
          const line = lineFor(note.note.pitch, st, ctx.key)
          return { note, line, y: yFor(line, st) }
        })
        .sort((a, b) => a.y - b.y)
      return {
        ...row,
        x: across(b, m, row.at),
        positions,
        center: positions.length ? (positions[0].y + positions.at(-1)!.y) / 2 : st.top + 20,
      }
    })
}
function accidental(g: G, alter: number, x: number, y: number, ink: string) {
  glyph(g, alter === 0 ? 0xe261 : alter > 0 ? 0xe262 : 0xe260, x, y, ink, 36)
}
function tie(g: G, x: number, y: number, stop: number, up: boolean, ink: string) {
  if (stop < x + 2) return
  const d = up ? 1 : -1
  const mid = (x + stop) / 2,
    base = y + d * 6,
    curve = clamp((stop - x) * 0.32, 5, 11) * d
  g.fillStyle = ink
  g.beginPath()
  g.moveTo(x, base)
  g.quadraticCurveTo(mid, base + curve, stop, base)
  g.quadraticCurveTo(mid, base + curve + d * 4, x, base)
  g.fill()
}
function rest(g: G, row: Rendered, st: Staff, m: Measure, b: Bar, ink: string) {
  const v = row.value
  const middle = st.top + 20
  const empty = row.length === b.end - b.start
  const x = empty ? m.indent + m.span * 0.5 : row.x
  glyph(
    g,
    v.type === 'whole' ? 0xe4e3 : v.type === 'half' ? 0xe4e4 : 0xe4e5 + v.flags,
    x - 5,
    middle + (v.type === 'whole' ? -10 : 0),
    ink,
  )
  if (v.dotted) glyph(g, 0xe1e7, x + 10, middle - 5, ink)
}
function heads(
  g: G,
  row: Rendered,
  st: Staff,
  ctx: Context,
  b: Bar,
  m: Measure,
  up: boolean,
  accidentals: Map<number, number>,
  hits: Hit[],
) {
  const { style, key, selected } = ctx
  let prev = -1e5,
    stagger = false,
    sign = -1e5,
    accidentalsColumn = 0
  const labels: string[] = []
  const dotted = new Set<number>()
  for (const q of row.positions) {
    const { note: n, line, y } = q
    const active = n.note.id === selected
    const ink = active ? style.accent : style.ink
    stagger = y - prev < 8 && !stagger
    prev = y
    const x = row.x + (stagger ? (up ? 10 : -10) : 0)
    for (let j = st.top - 10; j >= y; j -= 10) rule(g, x - 10, j, x + 10, j, style.rule, 1.1)
    for (let j = st.top + 50; j <= y; j += 10) rule(g, x - 10, j, x + 10, j, style.rule, 1.1)
    if (!st.drums) {
      const { alter, step, octave } = spellPitch(n.note.pitch, key)
      if (ctx.labels && n.start === row.at)
        labels.push(step + (alter > 0 ? '♯' : alter < 0 ? '♭' : '') + octave)
      const previous = accidentals.get(line) ?? key.signs[((line % 7) + 7) % 7]
      if (alter !== previous && n.start >= row.at) {
        accidentalsColumn = y - sign < 23 ? (accidentalsColumn + 1) % 3 : 0
        accidental(g, alter, Math.min(row.x, x) - 17 - accidentalsColumn * 9, y, ink)
        sign = y
      }
      accidentals.set(line, alter)
    } else if (ctx.labels) labels.push(drumName(n.note.pitch))
    const crossed = st.drums && [42, 44, 46, 49, 51, 52, 53, 55, 56, 57, 59].includes(kitRow(n.note.pitch))
    const whole = row.value.type === 'whole'
    if (active) {
      g.fillStyle = style.accent
      g.globalAlpha = 0.18
      g.beginPath()
      g.arc(x, y, 13, 0, Math.PI * 2)
      g.fill()
      g.globalAlpha = 1
    }
    glyph(
      g,
      crossed ? 0xe0a9 : whole ? 0xe0a2 : row.value.type === 'half' ? 0xe0a3 : 0xe0a4,
      x - (whole ? 8 : 6),
      y,
      ink,
    )
    const dotY = y - ((y - st.top) % 10 === 0 ? 5 : 0)
    if (row.value.dotted && !dotted.has(dotY)) {
      glyph(g, 0xe1e7, x + 11, dotY, ink)
      dotted.add(dotY)
    }
    if (n.start < b.start && row.at === b.start) tie(g, row.x - 24, y, x - 5, up, ink)
    if (n.end > row.at + row.length)
      tie(
        g,
        x + 4,
        y,
        row.at + row.length === b.end ? m.width - 3 : across(b, m, row.at + row.length) - 5,
        up,
        ink,
      )
    hits.push({ x, y, note: n.note, line, staff: st })
  }
  if (labels.length && ctx.labels && st === ctx.layout.staffs.at(-1))
    text(
      g,
      labels.slice(0, 3).join(' '),
      row.x,
      ctx.layout.height - 9,
      style.muted,
      10,
      true,
      Math.max(20, Math.min(64, (m.span * row.length) / (b.end - b.start) - 1)),
    )
}

function stems(
  g: G,
  items: Rendered[],
  st: Staff,
  ctx: Context,
  b: Bar,
  m: Measure,
  hits: Hit[],
  signs: Map<number, number>,
) {
  const first = items[0],
    last = items.at(-1)!
  const up = items.reduce((s, n) => s + n.center, 0) / items.length >= st.top + 20
  const { ink } = ctx.style
  for (const row of items) heads(g, row, st, ctx, b, m, up, signs, hits)
  if (first.value.type === 'whole') return
  const d = up ? -1 : 1
  const start = (r: Rendered) => (up ? r.positions.at(-1)!.y : r.positions[0].y)
  const far = (r: Rendered) => (up ? r.positions[0].y : r.positions.at(-1)!.y)
  const end = (r: Rendered) =>
    d * Math.max(far(r) * d + 32 + Math.max(0, r.value.flags - 2) * 4, (st.top + 20) * d)
  const x = (row: Rendered) => row.x - d * 5.4
  const slope = clamp((end(last) - end(first)) * 0.45, -8, 8) / Math.max(1, last.x - first.x)
  let y = end(first)
  for (const row of items) y = d * Math.max(d * y, d * (end(row) - (row.x - first.x) * slope))
  const beamY = (x: number) => y + (x - first.x) * slope
  for (const [j, row] of items.entries()) {
    const stem = x(row),
      top = beamY(row.x)
    rule(g, stem, start(row), stem, top, ink, 1.28)
    const flags = row.value.flags
    if (!flags) continue
    if (items.length < 2) {
      glyph(g, 0xe240 + (flags - 1) * 2 + (up ? 0 : 1), stem - 0.56, top, ink)
      continue
    }
    for (let k = 0; k < flags; k++) {
      const next = items[j + 1],
        previous = items[j - 1]
      const reach =
        next && next.value.flags > k
          ? x(next) - stem
          : previous && previous.value.flags > k
            ? 0
            : next
              ? 8
              : -8
      if (!reach) continue
      const offset = -d * (2.1 + 6.4 * k)
      rule(g, stem, top + offset, stem + reach, beamY(row.x + reach) + offset, ink, 4.2)
    }
  }
  if (items.filter((q) => q.value.triplet).length === 3) {
    text(g, '3', (first.x + last.x) / 2, y + (up ? -7 : 15), ink, 11, true)
  }
}
function drawSymbols(g: G, st: Staff, ctx: Context, b: Bar, m: Measure, hits: Hit[]) {
  const rows = lineSymbols(b, ctx, st, m)
  const signs = new Map<number, number>()
  const group = tick(b.unit === 8 && b.beats >= 6 && b.beats % 3 === 0 ? 1.5 : 4 / b.unit)
  for (let j = 0; j < rows.length;) {
    const first = rows[j]
    j++
    if (!first.positions.length) {
      rest(g, first, st, m, b, ctx.style.ink)
      continue
    }
    const list = [first]
    const pos = (r: Rendered) => Math.floor((r.at - b.start) / (r.value.triplet ? r.length * 3 : group))
    if (first.value.flags) {
      while (
        j < rows.length &&
        rows[j].positions.length &&
        rows[j].value.flags &&
        pos(rows[j]) === pos(first) &&
        rows[j].value.triplet === first.value.triplet &&
        (!first.value.triplet || list.length < 3)
      )
        list.push(rows[j++])
    }
    stems(g, list, st, ctx, b, m, hits, signs)
  }
}
export function engrave(g: G, b: Bar, ctx: Context, m: Measure, grid = false) {
  const { staffs } = ctx.layout,
    { style } = ctx
  const hits: Hit[] = []
  const first = staffs[0].top,
    last = staffs.at(-1)!.top + 40
  if (grid)
    for (let j = b.start; j < b.end; j += tick(4 / b.unit)) {
      rule(g, across(b, m, j), first - 12, across(b, m, j), last + 12, style.guide, 0.9)
    }
  for (const st of staffs) staff(g, b, m, ctx, st)
  if (staffs.length > 1 && m.heading) rule(g, 0, first, 0, last, style.ink, 2)
  rule(g, m.width - 0.5, first, m.width - 0.5, last, style.rule, 1.1)
  for (const st of staffs) drawSymbols(g, st, ctx, b, m, hits)
  text(g, String(b.index + 1), 8, 16, style.muted, 10)
  const active = ctx.p.chords?.filter((c) => tick(c.beat) >= b.start && tick(c.beat) < b.end) || []
  for (const c of active) {
    const label = chordName(c, ctx.p.key).replaceAll('#', '♯').replaceAll('b', '♭')
    text(
      g,
      label,
      across(b, m, tick(c.beat)),
      18,
      style.chord,
      14,
      true,
      Math.max(23, (m.span * tick(c.duration)) / (b.end - b.start) - 6),
    )
  }
  return hits
}
export function ghost(g: G, ctx: Context, st: Staff, line: number, x: number, alter: number) {
  const y = yFor(line, st),
    pitch = pitchFor(line, st, ctx.key, alter)
  g.save()
  g.globalAlpha = 0.62
  glyph(g, 0xe0a4, x - 6, y, ctx.style.accent)
  if (alter) accidental(g, spellPitch(pitch, ctx.key).alter, x - 17, y, ctx.style.accent)
  rule(g, x + 5, y, x + 5, y - 30, ctx.style.accent, 1)
  text(
    g,
    st.drums ? drumName(pitch) : noteName(pitch),
    x,
    clamp(y - 40, 15, ctx.layout.height - 5),
    ctx.style.accent,
    12,
    true,
  )
  g.restore()
}
