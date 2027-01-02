import { type Doc, type Item, type Keyframe, type Lane, clamp, item, lane, nano, round } from '../suite/model'
import { syncText, wordTimes } from '../suite/karaoke'
import { end } from '../video/timeline'
import { sameWords, wordsOf } from './timing'

/**
 * Three ways to set a song's words in motion. Each one only makes ordinary
 * titles, captions, shapes and keyframes, so anything can be changed by hand.
 */
export const filmStyles = ['Poster', 'Love letter', 'Night drive'] as const
export type FilmStyle = (typeof filmStyles)[number]
export const filmNotes: Record<FilmStyle, string> = {
  Poster: 'Huge words that land as they are sung, on bold blocks of color.',
  'Love letter': 'A page of elegant type that fills with ink, line by line.',
  'Night drive': 'Glowing lines that roll past with the music behind them.',
}
type Type = Pick<Item, 'font' | 'weight' | 'italic'>
/** Size of some text at one pixel: its width, and how far capitals rise and letters fall. */
export type Measure = (text: string, type: Type) => { width: number; rise: number; fall: number }
export type Options = {
  title: string
  /** Seconds the film runs. */
  length: number
  /** Pictures already on the timeline stay visible behind the words. */
  over?: boolean
}

const key = (at: number, ease: Keyframe['ease'], values: Keyframe['values']): Keyframe => ({
  id: nano(),
  at: round(Math.max(0, at), 5),
  ease,
  values,
})
const mark = (i: Item, line?: Item): Item => ({
  ...i,
  start: round(Math.max(0, i.start), 5),
  duration: round(Math.max(0.04, i.duration), 5),
  ...(line ? { group: line.id, groupName: 'Lyric line' } : {}),
})
const fold = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Lines sung more than once are most likely the chorus. */
function choruses(lines: Item[]) {
  const count = new Map<string, number>()
  for (const l of lines) count.set(fold(l.text || ''), (count.get(fold(l.text || '')) || 0) + 1)
  return lines.map((l) => count.get(fold(l.text || ''))! > 1)
}
/** The song's name as it was typed is kept in the clip's name, since a style may show it in capitals. */
const nameTag = 'Song name · '
const titleName = (title: string) => (nameTag + title).slice(0, 100)
/** The song name in the film that is there now, with any change made on the clip itself. */
export function filmTitle(d: Doc) {
  const film = new Set(d.lanes.filter(styleOf).map((l) => l.id))
  const clip = d.items.find((i) => film.has(i.lane!) && i.type === 'text' && i.name.startsWith(nameTag))
  if (!clip) return
  const typed = clip.name.slice(nameTag.length),
    shown = (clip.text || '').replace(/\s+/g, ' ').trim()
  return shown.toLowerCase() === typed.toLowerCase() || !shown ? typed : shown
}
const gaps = (lines: Item[], length: number) => lines.map((l, k) => (lines[k + 1]?.start ?? length) - end(l))

type Layer = { name: string; color: string; items: Item[] }
type Build = (d: Doc, lines: Item[], o: Options, measure: Measure) => Layer[]

/** Little words that should neither end a row nor be the one in color. */
const small =
  /^(a|an|the|and|or|but|so|of|in|on|at|to|for|from|by|with|as|if|is|are|was|be|i|i'm|you|he|she|it|we|they|my|your|his|her|our|their|me|that|this|past|let|just|de|la|le|les|un|une|et|el|y|der|die|das|und|ein|eine)$/i
const isSmall = (w: string) => small.test(w.replace(/’/g, "'"))
/** Break a line into rows so that the words, each row stretched to one width, fill the space best. */
export function stackWords(list: string[], type: Type, measure: Measure, W: number, H: number, pauses: number[] = []) {
  const space = measure('n n', type).width - measure('nn', type).width
  const widths = list.map((w) => measure(w, type).width)
  const row = (a: number, b: number) => widths.slice(a, b).reduce((n, w) => n + w, 0) + space * (b - a - 1)
  const { rise } = measure('H', type)
  const lead = rise * 1.13
  let best: { from: number; to: number; size: number }[] = [],
    score = -1
  const most = Math.min(5, list.length)
  // Songs have short lines, so every way of breaking one can simply be tried.
  const tries: number[][] = []
  if (list.length <= 12)
    for (let bits = 0; bits < 1 << (list.length - 1); bits++) {
      const cuts = Array.from({ length: list.length - 1 }, (_, k) => k + 1).filter((k) => bits & (1 << (k - 1)))
      if (cuts.length < most) tries.push(cuts)
    }
  else
    for (let n = 1; n <= 5; n++) {
      const total = row(0, list.length),
        cuts: number[] = []
      for (let k = 1; k < list.length && cuts.length < n - 1; k++)
        if (row(0, k) >= (total * (cuts.length + 1)) / n) cuts.push(k)
      tries.push(cuts)
    }
  for (const cuts of tries) {
    const edges = [0, ...cuts, list.length]
    const rows = edges.slice(1).map((to, k) => {
      const from = edges[k]
      return { from, to, size: Math.min(W / row(from, to), (H * 0.62) / lead) }
    })
    const tall = rows.reduce((n, r) => n + r.size * lead, 0),
      k = Math.min(1, H / tall)
    for (const r of rows) r.size *= k
    const filled = rows.reduce((n, r) => n + r.size * lead * r.size * row(r.from, r.to), 0)
    const sizes = rows.map((r) => r.size)
    // One tiny row above a huge one looks like a mistake.
    const even = Math.min(1, (Math.min(...sizes) / Math.max(...sizes)) * 2.6)
    // A row reads best when it ends on a word that matters.
    const ends = rows.slice(0, -1).filter((r) => isSmall(list[r.to - 1])).length
    const good = filled * even * 0.8 ** (ends + pauses.filter((k) => k < list.length - 1 && !rows.some((r) => r.to === k + 1)).length)
    if (good > score) {
      score = good
      best = rows
    }
  }
  const tall = best.reduce((n, r) => n + r.size * lead, 0) - (lead - rise) * (best.at(-1)?.size || 0)
  let y = -tall / 2
  return best.flatMap((r, n) => {
    const base = y + rise * r.size
    y += lead * r.size
    let x = -(row(r.from, r.to) * r.size) / 2
    return list.slice(r.from, r.to).map((text, k) => {
      const width = widths[r.from + k] * r.size,
        at = x
      x += width + space * r.size
      return { text, row: n, size: r.size, x: at + width / 2, base, width }
    })
  })
}
/** A text clip whose letters stand on `base`. */
function onLine(type: Type, measure: Measure, text: string, size: number, base: number): Partial<Item> {
  const { rise, fall } = measure('Hj', type)
  return { ...type, text, size, h: size * 1.5, y: base - ((rise - fall) / 2) * size }
}

/** A song's name on one row, or on two where there is more height than width. */
function titled(name: string, type: Type, measure: Measure, W: number, most: number, two: boolean) {
  const list = wordsOf(name)
  const ways = [[name.trim()]]
  if (two) for (let k = 1; k < list.length; k++) ways.push([list.slice(0, k).join(' '), list.slice(k).join(' ')])
  return ways
    .map((rows) => ({
      text: rows.join('\n'),
      rows: rows.length,
      size: Math.min(most, W / Math.max(...rows.map((r) => measure(r, type).width))),
    }))
    .reduce((a, b) => (b.size > a.size ? b : a))
}
/** Widen a text box that would break a row right before its space, which would indent the next row. */
function roomy(lines: string[], type: Type, measure: Measure, size: number, width: number) {
  const space = (measure('n n', type).width - measure('nn', type).width) * size
  const tight = (w: number) =>
    lines.some((line) => {
      let row = ''
      for (const word of wordsOf(line)) {
        const next = row ? row + ' ' + word : word
        if (measure(next, type).width * size <= w) row = next
        else {
          if (measure(row, type).width * size + space > w) return true
          row = word
        }
      }
      return false
    })
  let w = width
  for (let k = 0; k < 8 && tight(w); k++) w += space / 2
  return w
}

const poster: Build = (d, lines, o, measure) => {
  const u = Math.min(d.width, d.height) / 100
  const face = { font: 'Anton', weight: 400 } satisfies Type
  const note = { font: 'IBM Plex Mono', weight: 500 } satisfies Type
  const hot = choruses(lines),
    wait = gaps(lines, o.length)
  const fields = [
    { paper: '#f2e9d8', ink: '#1b1917', pop: '#e8402a' },
    { paper: '#1d2b53', ink: '#f6ecd9', pop: '#ffb02e' },
    { paper: '#f6b93b', ink: '#1c1a17', pop: '#c22f1e' },
    { paper: '#123f39', ink: '#f3ead7', pop: '#ff8f6b' },
  ]
  const loud = [
    { paper: '#e8402a', ink: '#fff3df', pop: '#ffd23f' },
    { paper: '#15130f', ink: '#fff3df', pop: '#ff5136' },
  ]
  const out: Item[] = [],
    back: Item[] = [],
    notes: Item[] = []
  const full = { x: d.width / 2, y: d.height / 2, w: d.width + 4, h: d.height + 4 }
  const first = lines[0]?.start ?? o.length
  let plain = 0,
    sung = 0
  const moves = ['wipe-up', 'wipe', 'wipe-down', 'wipe-left'] as const
  if (!o.over)
    back.push(
      mark(
        item('shape', 'Opening color', {
          ...full,
          shape: 'box',
          color: fields[0].paper,
          start: 0,
          duration: first + 0.3,
        }),
      ),
    )
  const edge = Math.max(d.width, d.height) * 0.045
  const W = d.width - edge * 2,
    H = d.height - edge * 2 - u * 11
  if (first > 2.2) {
    const look = o.over ? { ...fields[0], ink: '#ffffff' } : fields[0]
    for (const [k, w] of stackWords(wordsOf(o.title.toUpperCase()), face, measure, W * 0.8, H * 0.72).entries())
      out.push(
        mark(
          item('text', w.text, {
            ...onLine(face, measure, w.text, w.size, d.height / 2 + w.base),
            x: d.width / 2 + w.x,
            w: w.width * 1.08,
            color: look.ink,
            start: 0.35 + k * 0.14,
            duration: first - 0.2 - (0.35 + k * 0.14),
            titleReveal: 'Rise',
            transitionOut: 'fade',
            fadeOut: 0.18,
            lane: 'row' + Math.min(3, w.row),
          }),
        ),
      )
  }
  for (const [k, line] of lines.entries()) {
    const look = hot[k] ? loud[sung++ % loud.length] : fields[plain++ % fields.length]
    const ink = o.over ? '#ffffff' : look.ink,
      pop = o.over ? '#ffd23f' : look.pop
    const next = lines[k + 1]?.start ?? o.length
    const off = wait[k] > 2.6 ? end(line) + 1.3 : next
    const times = wordTimes(line)
    const list = wordsOf(line.text).map((w) => w.toUpperCase().replace(/^["“(]+|[.,;:!"”)]+$/g, '') || w)
    // A comma is where a singer breathes, so it is a good place for a new row.
    const pauses = wordsOf(line.text).flatMap((w, n) => (/[,;:.!?]["”)]*$/.test(w) ? [n] : []))
    const spots = stackWords(list, face, measure, W, H, pauses)
    // Every third poster leans a little, like a crooked print.
    const lean = spots.length > 2 && k % 3 === 2 ? -3.5 : 0
    const a = (lean * Math.PI) / 180,
      shrink = lean ? 0.93 : 1
    const weight = (row: number) =>
      spots.filter((w) => w.row === row && !isSmall(w.text)).reduce((n, w) => n + w.width * w.size, 0)
    const loudest = spots.reduce((m, w) => (weight(w.row) > weight(m) ? w.row : m), 0)
    if (!o.over)
      back.push(
        mark(
          item('shape', 'Color ' + (k + 1), {
            ...full,
            shape: 'box',
            color: look.paper,
            start: line.start - 0.12,
            duration: next - line.start + 0.3,
            transitionIn: moves[k % 4],
            fadeIn: 0.2,
          }),
          line,
        ),
      )
    for (const [n, w] of spots.entries()) {
      const start = Math.max(0, times[n] - 0.05)
      const placed = onLine(face, measure, w.text, w.size * shrink, w.base * shrink)
      const x = w.x * shrink,
        y = placed.y!
      out.push(
        mark(
          item('text', w.text, {
            ...placed,
            x: d.width / 2 + x * Math.cos(a) - y * Math.sin(a),
            y: d.height / 2 - u * 1.5 + x * Math.sin(a) + y * Math.cos(a),
            w: w.width * shrink * 1.08,
            rotation: lean,
            color: w.row === loudest && spots.at(-1)!.row > 0 ? pop : ink,
            start,
            duration: off - start,
            ...(o.over ? { shadow: u * 2.4, shadowColor: '#000000', shadowY: u * 0.5 } : {}),
            ...(off < next ? { transitionOut: 'zoom', fadeOut: 0.25 } : {}),
            keys: [
              key(0, 'out', { scale: 1.32, opacity: 0 }),
              key(0.07, 'out', { scale: 1.06, opacity: 1 }),
              key(0.17, 'linear', { scale: 1, opacity: 1 }),
            ],
            lane: 'row' + Math.min(3, w.row),
          }),
          line,
        ),
      )
    }
    const foot = d.height - edge * 0.62 - u * 1.4
    const tag = (name: string, text: string, align: 'left' | 'right') =>
      item('text', name, {
        ...onLine(note, measure, text, u * 2.5, foot),
        h: u * 5,
        x: align === 'left' ? edge + W * 0.35 : d.width - edge - W * 0.15,
        w: align === 'left' ? W * 0.7 : W * 0.3,
        align,
        tracking: u * 0.22,
        color: ink,
        opacity: 0.8,
        start: line.start - 0.05,
        duration: next - line.start + (k === lines.length - 1 ? 0.05 : 0),
        lane: 'notes',
        ...(o.over ? { shadow: u, shadowColor: '#000000' } : {}),
      })
    notes.push(
      mark(tag(titleName(o.title), o.title.toUpperCase(), 'left'), line),
      mark(tag('Line number', String(k + 1).padStart(2, '0') + ' / ' + lines.length, 'right'), line),
    )
    // Long breaks without words belong to the music.
    if (next - off > 2)
      notes.push(
        mark(
          item('motion', 'Music', {
            x: d.width / 2,
            y: d.height / 2,
            w: W * 0.82,
            h: H * 0.5,
            motion: 'bars',
            color: pop,
            density: 26,
            intensity: 1.5,
            start: off + 0.15,
            duration: next - off - 0.4,
            fadeIn: 0.3,
            transitionIn: 'fade',
            fadeOut: 0.2,
            transitionOut: 'fade',
            lane: 'notes',
          }),
          line,
        ),
      )
  }
  const rows = [0, 1, 2, 3].map((n) => ({
    name: 'Poster · Row ' + (n + 1),
    color: '#ff9b7a',
    items: out.filter((i) => i.lane === 'row' + n),
  }))
  return [
    ...rows,
    { name: 'Poster · Notes', color: '#f8db7a', items: notes },
    { name: 'Poster · Color', color: '#e8402a', items: back },
  ]
}

/** Up to four lines share a page. A long pause turns it, and no line is left alone. */
export function pages(lines: Item[]) {
  const out: Item[][] = []
  let run: Item[] = []
  const close = () => {
    while (run.length) out.push(run.splice(0, run.length === 5 ? 3 : 4))
  }
  for (const [k, l] of lines.entries()) {
    if (k && l.start - end(lines[k - 1]) > 4) close()
    run.push(l)
  }
  close()
  return out
}
const letter: Build = (d, lines, o, measure) => {
  const u = Math.min(d.width, d.height) / 100
  const face = { font: 'Bodoni Moda Variable', weight: 560, italic: true } satisfies Type
  const plain = { font: 'Bodoni Moda Variable', weight: 500 } satisfies Type
  const ink = o.over ? '#ffffff' : '#33211f',
    faint = o.over ? '#b9b3ad' : '#b59a83',
    red = o.over ? '#ffd9b8' : '#a8402f'
  const tall = d.height > d.width
  const text: Item[] = [],
    marks: Item[] = [],
    light: Item[] = []
  const full = { x: d.width / 2, y: d.height / 2, w: d.width, h: d.height }
  const W = d.width * (tall ? 0.84 : 0.8)
  const book = pages(lines)
  const first = lines[0]?.start ?? o.length
  if (first > 2.2) {
    const { text: name, rows, size } = titled(o.title, face, measure, W * 0.94, u * 16, tall)
    text.push(
      mark(
        item('text', titleName(o.title), {
          ...face,
          x: d.width / 2,
          y: d.height / 2 - u * 2,
          w: W,
          h: size * (0.55 + rows * 1.15),
          text: name,
          size,
          color: ink,
          start: 0.4,
          duration: first - 1.1,
          titleReveal: 'Fade',
          transitionOut: 'blur',
          fadeOut: 0.5,
          ...(o.over ? { shadow: u * 2 } : {}),
        }),
      ),
    )
    marks.push(
      mark(
        item('shape', 'Line under the title', {
          shape: 'box',
          x: d.width / 2,
          y: d.height / 2 + size * (0.18 + rows * 0.57),
          w: u * 22,
          h: Math.max(1, u * 0.22),
          color: red,
          start: 0.9,
          duration: first - 1.4,
          transitionIn: 'doors',
          fadeIn: 0.9,
          transitionOut: 'fade',
          fadeOut: 0.4,
        }),
      ),
    )
  }
  for (const [n, page] of book.entries()) {
    const following = book[n + 1]?.[0].start ?? o.length
    const last = end(page.at(-1)!)
    const off = Math.min(following - 0.25, last + 2.4)
    const size = Math.min(
      u * (tall ? 8.2 : 9.6),
      ...page.map((l) => (W * (tall ? 1.72 : 0.97)) / Math.max(1, measure(l.text || '', face).width)),
    )
    const rows = page.map((l) => Math.ceil((measure(l.text || '', face).width * size * 1.02) / W))
    const step = size * 1.3,
      space = size * (tall ? 0.62 : 0.42)
    const high = rows.reduce((a, r) => a + r * step, 0) + space * (page.length - 1)
    const wide = Math.max(...page.map((l, k) => (rows[k] > 1 ? W : measure(l.text || '', face).width * size)))
    const box = roomy(page.map((l) => l.text || ''), face, measure, size, wide * 1.04)
    let y = d.height / 2 - high / 2 - u * 2
    for (const [k, line] of page.entries()) {
      const h = rows[k] * step
      // A line shows faintly once the one before it begins, so there is time to read ahead.
      const shown = Math.max(0, k ? Math.min(page[k - 1].start + 0.25 * page[k - 1].duration, line.start - 0.5) : line.start - 0.7)
      const on = Math.max(shown, n && !k ? (book[n - 1].at(-1)!.start + end(book[n - 1].at(-1)!)) / 2 : 0)
      const duration = Math.max(off, end(line)) - on
      const at = (t: number) => round(clamp((t - on) / duration, 0, 1), 7)
      text.push(
        mark(
          {
            ...syncText(line, line.text || ''),
            ...face,
            id: nano(),
            x: d.width / 2 - wide / 2 + box / 2,
            y: y + h / 2,
            w: box,
            h: h * 1.1,
            size,
            leading: 1.3,
            align: 'left',
            tracking: 0,
            color: faint,
            outline: undefined,
            strokeColor: undefined,
            textBox: undefined,
            shadow: o.over ? u * 1.8 : undefined,
            shadowColor: o.over ? '#000000' : undefined,
            shadowY: undefined,
            start: on,
            duration,
            lyrics: { mode: 'Sweep', color: ink, times: wordTimes(line).map(at), done: at(end(line)) },
            transitionIn: 'fade',
            fadeIn: Math.min(0.55, Math.max(0.15, line.start - on)),
            transitionOut: 'fade',
            fadeOut: 0.3,
          },
          line,
        ),
      )
      y += h + space
    }
    marks.push(
      mark(
        item('text', 'Page ' + (n + 1), {
          ...plain,
          x: d.width / 2,
          y: d.height * 0.915,
          w: u * 30,
          h: u * 6,
          text: '· ' + (n + 1) + ' ·',
          size: u * 2.9,
          tracking: u * 0.3,
          color: red,
          start: page[0].start - 0.4,
          duration: off - page[0].start + 0.4,
          transitionIn: 'fade',
          fadeIn: 0.4,
          transitionOut: 'fade',
          fadeOut: 0.3,
        }),
        page[0],
      ),
    )
  }
  const layers: Layer[] = [
    { name: 'Love letter · Words', color: '#ffc6a5', items: text },
    { name: 'Love letter · Details', color: '#e2a08a', items: marks },
  ]
  if (o.over) return layers
  const glow = (name: string, x: number, y: number, size: number, color: string, alpha: number, dx: number, dy: number) => {
    const s = size * u,
      turns = Math.max(1, Math.round(o.length / 14))
    return mark(
      item('shape', name, {
        shape: 'ellipse',
        x: d.width * x,
        y: d.height * y,
        w: s,
        h: s,
        color,
        ink: {
          kind: 'Radial',
          a: { x: 0.5, y: 0.5 },
          b: { x: 1, y: 0.5 },
          stops: [
            { pos: 0, color, alpha },
            { pos: 0.25, color, alpha: alpha * 0.84 },
            { pos: 0.5, color, alpha: alpha * 0.5 },
            { pos: 0.75, color, alpha: alpha * 0.16 },
            { pos: 1, color, alpha: 0 },
          ],
        },
        start: 0,
        duration: o.length,
        keys: Array.from({ length: turns + 1 }, (_, k) =>
          key((k * o.length) / turns, 'smooth', {
            x: d.width * (x + (k % 2 ? dx : 0)),
            y: d.height * (y + (k % 2 ? dy : 0)),
          }),
        ),
      }),
    )
  }
  light.push(
    glow('Window light', 0.2, 0.15, 150, '#fffdf6', 1, 0.1, 0.08),
    glow('Warm corner', 0.92, 0.98, 150, '#d99a75', 0.6, -0.08, -0.1),
    glow('Rose light', 0.98, 0.08, 110, '#eebbaa', 0.55, -0.06, 0.14),
  )
  // The shadow of a window falls across the page and moves with the day.
  const reach = Math.hypot(d.width, d.height)
  const drift = reach * 0.07
  for (let k = 0; k < 6; k++) {
    const across = (k - 2.5) * reach * 0.17,
      turn = -28,
      a = ((turn + 90) * Math.PI) / 180
    const x = d.width / 2 + across * Math.cos(a),
      y = d.height / 2 + across * Math.sin(a)
    light.push(
      mark(
        item('shape', 'Window shadow', {
          shape: 'box',
          x,
          y,
          w: reach * 1.5,
          h: reach * 0.075,
          rotation: turn,
          color: '#b98a6c',
          blend: 'multiply',
          ink: {
            kind: 'Linear',
            a: { x: 0, y: 0 },
            b: { x: 0, y: 1 },
            stops: [
              { pos: 0, color: '#b98a6c', alpha: 0 },
              { pos: 0.3, color: '#b98a6c', alpha: 0.2 },
              { pos: 0.7, color: '#b98a6c', alpha: 0.2 },
              { pos: 1, color: '#b98a6c', alpha: 0 },
            ],
          },
          start: 0,
          duration: o.length,
          keys: [
            key(0, 'linear', { x: x - (drift / 2) * Math.cos(a), y: y - (drift / 2) * Math.sin(a) }),
            key(o.length, 'linear', { x: x + (drift / 2) * Math.cos(a), y: y + (drift / 2) * Math.sin(a) }),
          ],
          group: 'window',
          groupName: 'Window shadow',
        }),
      ),
    )
  }
  const paper = mark(
    item('shape', 'Paper', {
      ...full,
      w: d.width + 2,
      h: d.height + 2,
      shape: 'box',
      color: '#f4eadb',
      start: 0,
      duration: o.length,
    }),
  )
  const grain = mark(
    item('adjust', 'Film grain', { ...full, start: 0, duration: o.length, grade: { grain: 10 } }),
  )
  return [
    ...layers,
    { name: 'Love letter · Grain', color: '#c9b7a6', items: [grain] },
    { name: 'Love letter · Light', color: '#fff0cf', items: light },
    { name: 'Love letter · Paper', color: '#f4eadb', items: [paper] },
  ]
}

const night: Build = (d, lines, o, measure) => {
  const u = Math.min(d.width, d.height) / 100
  const face = { font: 'Space Grotesk Variable', weight: 700 } satisfies Type
  const tall = d.height > d.width
  const W = d.width * (tall ? 0.88 : 0.86)
  const full = { x: d.width / 2, y: d.height / 2, w: d.width + 2, h: d.height + 2 }
  const middle = d.height * (tall ? 0.38 : 0.37)
  const first = lines[0]?.start ?? o.length
  const text: Item[] = []
  const neon = { shadow: u * 3.4, shadowColor: '#ff3fa0', shadowY: 0, shadowX: 0 }
  if (first > 2.2) {
    const { text: name, rows, size } = titled(o.title, face, measure, W * 0.94, u * 19, tall)
    text.push(
      mark(
        item('text', titleName(o.title), {
          ...face,
          ...neon,
          x: d.width / 2,
          y: middle,
          w: W,
          h: size * (0.5 + rows * 1.1),
          leading: 1.02,
          text: name,
          size,
          tracking: -size * 0.025,
          color: '#fff3fb',
          start: 0.3,
          duration: first - 0.95,
          transitionIn: 'blur',
          fadeIn: 0.8,
          transitionOut: 'blur',
          fadeOut: 0.5,
        }),
      ),
    )
  }
  const size = u * (tall ? 9.6 : 10.8)
  // One row is easiest to read, so a line gets somewhat smaller before it takes two.
  const fits = lines.map((l) => {
    const own = measure(l.text || '', face).width * size * 1.01
    if (own <= W) return { size, rows: 1 }
    if (own * 0.72 <= W) return { size: (size * W) / own, rows: 1 }
    const fitted = Math.min(size, (size * W * 1.8) / own)
    return { size: fitted, rows: Math.ceil(((own * fitted) / size / W) * 1.02) }
  })
  const deep = (k: number) => fits[k].size * 1.1 * fits[k].rows
  for (const [k, line] of lines.entries()) {
    const { size: fitted, rows } = fits[k]
    // Far enough from the line in the middle, however many rows each of them has.
    const away = (other: number) => (other in fits ? deep(other) / 2 : 0) + (deep(k) * 0.62) / 2 + u * 5.5
    const before = lines[k - 1],
      after = lines[k + 1]
    const near = before && line.start - end(before) < 4
    const on = Math.max(0, near ? Math.min(before.start - 0.1, line.start - 0.5) : line.start - (k ? 1 : 0.6))
    const leaves = after && after.start - end(line) < 4
    const gone = leaves ? after.start + Math.min(after.duration * 0.55, 1.4) : Math.min(o.length, end(line) + 1.4)
    const duration = gone - on
    const at = (t: number) => round(clamp((t - on) / duration, 0, 1), 7)
    const come = Math.max(0.02, line.start - on - 0.42),
      here = Math.max(come + 0.05, line.start - on - 0.06)
    const go = leaves ? Math.max(here + 0.05, after.start - on - 0.42) : 0
    text.push(
      mark(
        {
          ...syncText(line, line.text || ''),
          ...face,
          ...neon,
          id: nano(),
          x: d.width / 2,
          y: middle,
          w: roomy([line.text || ''], face, measure, fitted, W),
          h: fitted * 1.12 * rows + fitted * 0.5,
          size: fitted,
          leading: 1.1,
          align: 'center',
          tracking: -fitted * 0.018,
          color: '#a292e0',
          outline: undefined,
          strokeColor: undefined,
          textBox: undefined,
          start: on,
          duration,
          lyrics: { mode: 'Sweep', color: '#ffffff', times: wordTimes(line).map(at), done: at(end(line)) },
          transitionIn: 'fade',
          fadeIn: near ? 0.45 : 0.5,
          transitionOut: 'fade',
          fadeOut: 0.4,
          keys: [
            key(0, 'smooth', { y: middle + (near ? away(k - 1) * 1.06 : u * 5), scale: near ? 0.62 : 0.9, opacity: near ? 0.5 : 0.2 }),
            key(come, 'smooth', { y: middle + (near ? away(k - 1) : u * 5), scale: near ? 0.62 : 0.9, opacity: near ? 0.6 : 0.4 }),
            key(here, 'linear', { y: middle, scale: 1, opacity: 1 }),
            ...(leaves
              ? [
                  key(go, 'smooth', { y: middle, scale: 1, opacity: 1 }),
                  key(after.start - on - 0.06, 'linear', { y: middle - away(k + 1), scale: 0.6, opacity: 0.32 }),
                ]
              : []),
          ],
        },
        line,
      ),
    )
  }
  const layers: Layer[] = [
    { name: 'Night drive · Words', color: '#ff8fc8', items: text.filter((_, k) => k % 2 === 0) },
    { name: 'Night drive · Next words', color: '#d48fff', items: text.filter((_, k) => k % 2 === 1) },
  ]
  const long = { start: 0, duration: o.length }
  if (o.over) {
    layers.push({
      name: 'Night drive · Shade',
      color: '#6b5a9c',
      items: [mark(item('shape', 'Shade', { ...full, ...long, shape: 'box', color: '#0a0518', opacity: 0.55 }))],
    })
    return layers
  }
  const horizon = d.height * (tall ? 0.77 : 0.84),
    sun = u * (tall ? 66 : 50)
  const sky = item('shape', 'Night sky', {
    ...full,
    ...long,
    shape: 'box',
    color: '#0b0720',
    ink: {
      kind: 'Linear',
      a: { x: 0, y: 0 },
      b: { x: 0, y: 1 },
      stops: [
        { pos: 0, color: '#060315', alpha: 1 },
        { pos: 0.4, color: '#170a3a', alpha: 1 },
        { pos: 0.66, color: '#3d1160', alpha: 1 },
        { pos: horizon / d.height, color: '#8a2277', alpha: 1 },
        { pos: 1, color: '#8a2277', alpha: 1 },
      ],
    },
  })
  const halo = (name: string, size: number, color: string, alpha: number) =>
    item('shape', name, {
      ...long,
      shape: 'ellipse',
      x: d.width / 2,
      y: horizon,
      w: size,
      h: size,
      color,
      blend: 'screen',
      ink: {
        kind: 'Radial',
        a: { x: 0.5, y: 0.5 },
        b: { x: 1, y: 0.5 },
        stops: [
          { pos: 0, color, alpha },
          { pos: 0.5, color, alpha: alpha * 0.3 },
          { pos: 1, color, alpha: 0 },
        ],
      },
    })
  const road: Item[] = []
  // Lines on the ground that run toward the viewer, closer together far away.
  const turns = 8
  for (let k = -turns; k <= turns; k++) {
    const x1 = d.width / 2 + k * u * 7,
      x2 = d.width / 2 + k * u * 46,
      y2 = d.height + u
    const w = Math.hypot(x2 - x1, y2 - horizon)
    road.push(
      item('shape', 'Road line', {
        ...long,
        shape: 'box',
        x: (x1 + x2) / 2,
        y: (horizon + y2) / 2,
        w,
        h: Math.max(1, u * 0.16),
        rotation: (Math.atan2(y2 - horizon, x2 - x1) * 180) / Math.PI,
        color: '#ff4fa8',
        opacity: 0.4,
        group: 'road',
        groupName: 'Road',
      }),
    )
  }
  road.push(
    item('shape', 'Horizon', {
      ...long,
      shape: 'box',
      x: d.width / 2,
      y: horizon,
      w: d.width,
      h: Math.max(1, u * 0.3),
      color: '#ff8ac6',
      group: 'road',
      groupName: 'Road',
    }),
  )
  const music = [
    item('motion', 'City lights', {
      ...long,
      motion: 'spectrum',
      x: d.width / 2,
      y: horizon - u * 7,
      w: d.width * 1.02,
      h: u * 14,
      density: tall ? 44 : 84,
      intensity: 1.35,
      color: '#a53cf0',
      opacity: 0.5,
    }),
    item('motion', 'Stars', {
      ...long,
      motion: 'particles',
      x: d.width / 2,
      y: horizon / 2,
      w: d.width,
      h: horizon,
      density: 60,
      intensity: 0.28,
      rate: 0.3,
      color: '#cfc4ff',
      opacity: 0.5,
    }),
  ]
  const disc = item('shape', 'Sun', {
    ...long,
    shape: 'ellipse',
    x: d.width / 2,
    y: horizon,
    w: sun,
    h: sun,
    color: '#ff5f8f',
    ink: {
      kind: 'Linear',
      a: { x: 0, y: 0 },
      b: { x: 0, y: 0.5 },
      stops: [
        { pos: 0, color: '#ffc46b', alpha: 1 },
        { pos: 1, color: '#ff2f8e', alpha: 1 },
      ],
    },
  })
  const ground = item('shape', 'Ground', {
    ...long,
    shape: 'box',
    x: d.width / 2,
    y: (horizon + d.height) / 2 + 1,
    w: d.width + 2,
    h: d.height - horizon + 2,
    color: '#0c0620',
    ink: {
      kind: 'Linear',
      a: { x: 0, y: 0 },
      b: { x: 0, y: 1 },
      stops: [
        { pos: 0, color: '#4a1160', alpha: 1 },
        { pos: 0.35, color: '#1b0939', alpha: 1 },
        { pos: 1, color: '#080418', alpha: 1 },
      ],
    },
  })
  // Gaps across the lower half of the sun, wider toward the ground.
  const gaps = [0.1, 0.24, 0.37, 0.49, 0.6].map((up, k) =>
    item('shape', 'Gap in the sun', {
      ...long,
      shape: 'box',
      x: d.width / 2,
      y: horizon - (sun / 2) * up,
      w: sun * Math.sqrt(1 - up * up) + u * 0.4,
      h: u * (2 - k * 0.34),
      color: ['#842075', '#7a1e72', '#6f1c6f', '#651a6b', '#5b1868'][k],
      group: 'sun',
      groupName: 'Sun',
    }),
  )
  return [
    ...layers,
    { name: 'Night drive · Road', color: '#ff4fa8', items: road.map((i) => mark(i)) },
    { name: 'Night drive · Ground', color: '#3b2670', items: [mark(ground)] },
    { name: 'Night drive · Sun', color: '#ffb35c', items: [disc, ...gaps].map((i) => mark(i)) },
    { name: 'Night drive · Music', color: '#b04cff', items: music.map((i) => mark(i)) },
    { name: 'Night drive · Glow', color: '#ff5f8f', items: [mark(halo('Glow', u * 150, '#ff4f9a', 0.75))] },
    { name: 'Night drive · Sky', color: '#1d0d42', items: [mark(sky)] },
  ]
}
const builders: Record<FilmStyle, Build> = { Poster: poster, 'Love letter': letter, 'Night drive': night }

const styleOf = (l: Pick<Lane, 'name'>) => filmStyles.find((s) => l.name.startsWith(s + ' · '))
/** The film already in this project, if there is one. */
export const filmIn = (d: Doc) => d.lanes.map(styleOf).find((s) => s)

/**
 * Put a film on tracks of its own, above everything else. A film made earlier
 * makes way for it. The timing stays on its own track, hidden, for later.
 */
export function makeFilm(d: Doc, track: string, style: FilmStyle, o: Options, measure: Measure): Doc {
  const lines = d.items.filter((i) => i.type === 'caption' && i.lane === track).sort((a, b) => a.start - b.start)
  if (!lines.length) throw Error('Time the lyrics first.')
  const kept = withoutFilm(d)
  const layers = builders[style](d, lines, o, measure).filter((l) => l.items.length)
  const lanes = layers.map((l) => lane('title', l.name, l.color))
  if (kept.lanes.length + lanes.length > 64) throw Error('There are too many tracks. Remove an empty one first.')
  const items = layers.flatMap((l, k) => 
    l.items.map((i) => ({
      ...i,
      lane: lanes[k].id,
      duration: round(clamp(o.length - i.start, 0.04, i.duration), 5),
    })),
  )
  if (kept.items.length + items.length > 3000)
    throw Error('This song has more words than one film can hold. Try the Love letter style, or a shorter song.')
  return {
    ...kept,
    lanes: [...lanes, ...kept.lanes.map((l) => (l.id === track ? { ...l, mute: true } : l))],
    items: [...kept.items, ...items],
  }
}
export function withoutFilm(d: Doc): Doc {
  const gone = new Set(d.lanes.filter(styleOf).map((l) => l.id))
  if (!gone.size) return d
  return { ...d, lanes: d.lanes.filter((l) => !gone.has(l.id)), items: d.items.filter((i) => !gone.has(i.lane!)) }
}

/** The film was made to lie over the pictures, so it has no background of its own. */
const isOver = (d: Doc) => !d.lanes.some((l) => / · (Color|Paper|Sky)$/.test(l.name) && styleOf(l))
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a, (k, v: unknown) => (k === 'id' ? undefined : v)) ===
  JSON.stringify(b, (k, v: unknown) => (k === 'id' ? undefined : v))

/**
 * The words of one line were corrected. The film shows the new words, and
 * anything people changed on its clips by hand, such as a color or a place, stays.
 */
export function rewordFilm(d: Doc, before: Item, after: Item, o: Options, measure: Measure): Doc {
  const style = filmIn(d)
  if (!style) return d
  const film = new Set(d.lanes.filter(styleOf).map((l) => l.id))
  const mine = d.items.filter((i) => i.group === before.id && film.has(i.lane!))
  if (style !== 'Poster') {
    const at = wordTimes(after)
    const done = new Map(
      mine
        .filter((i) => i.type === 'caption' && i.text === before.text)
        .map((i) => {
          const type = { font: i.font, weight: i.weight, italic: i.italic }
          const wide = (text: string) => measure(text, type).width * i.size!
          // A longer line gets smaller before it needs more rows than it had.
          const room = Math.max(1, Math.ceil(wide(before.text || '') / i.w)) * i.w * 0.97
          const size = Math.min(i.size!, (i.size! * Math.max(room, wide(before.text || ''))) / wide(after.text || ' '))
          const times = at.map((t) => round(clamp((t - i.start) / i.duration, 0, 1), 7))
          return [i.id, { ...i, text: after.text, name: after.name, size, lyrics: i.lyrics && { ...i.lyrics, times } }]
        }),
    )
    return { ...d, items: d.items.map((i) => done.get(i.id) || i) }
  }
  const draw = (line: Item) => {
    const doc = makeFilm({ ...d, items: [...d.items.filter((i) => i.id !== before.id), line] }, before.lane!, style, { ...o, over: isOver(d) }, measure)
    const names = new Map(doc.lanes.map((l) => [l.id, l.name]))
    const rows = doc.items.filter((i) => i.group === line.id && names.get(i.lane!)!.includes(' · Row '))
    return { doc, names, words: rows.sort((a, b) => a.start - b.start) }
  }
  const old = draw(before),
    next = draw(after)
  const rows = new Set(d.lanes.filter((l) => l.name.startsWith(style + ' · Row ')).map((l) => l.id))
  // Which clip on the timeline is which word. One that was deleted stays away.
  const free = mine.filter((i) => rows.has(i.lane!) && i.type === 'text').sort((a, b) => a.start - b.start)
  const clips = old.words.map((w) => {
    const k = free.findIndex((i) => Math.abs(i.start - w.start) < 0.07)
    return k < 0 ? undefined : free.splice(k, 1)[0]
  })
  const lanes = [...d.lanes]
  const laneOf = (name: string) => {
    const found = lanes.find((l) => l.name === name)
    if (found) return found.id
    const fresh = next.doc.lanes.find((l) => l.name === name)!
    const last = lanes.findLastIndex((l) => rows.has(l.id))
    lanes.splice(last + 1, 0, fresh)
    return fresh.id
  }
  const from = sameWords(wordsOf(before.text), wordsOf(after.text))
  const words = next.words.flatMap((fresh, k) => {
    const row = laneOf(next.names.get(fresh.lane!)!)
    if (from[k] === undefined || from[k] < 0) return [{ ...fresh, lane: row }]
    const clip = clips[from[k]],
      plain = old.words[from[k]]
    if (!clip) return []
    const merged = { ...clip } as Record<string, unknown>
    for (const name of new Set([...Object.keys(fresh), ...Object.keys(plain)]) as Set<keyof Item>)
      if (!['id', 'lane', 'group', 'start', 'duration', 'keys'].includes(name) && same(clip[name], plain[name]))
        merged[name] = fresh[name]
    const moved = d.lanes.find((l) => l.id === clip.lane)!.name !== old.names.get(plain.lane!)
    return [{ ...(merged as Item), lane: moved ? clip.lane : row }]
  })
  const used = new Set(clips.flatMap((i) => (i ? [i.id] : [])))
  return { ...d, lanes, items: [...d.items.filter((i) => !used.has(i.id)), ...words] }
}

/**
 * Words moved after the film was made: carry every clip along. Changes that
 * people made to the film, such as fonts, colors and places, stay as they are.
 */
export function followTiming(d: Doc, before: Item[], after: Item[]): Doc {
  const film = new Set(d.lanes.filter(styleOf).map((l) => l.id))
  if (!film.size) return d
  const from: number[] = [0],
    to: number[] = [0]
  const pairs = before
    .flatMap((i, k) => {
      const j = after[k]
      if (!j || j.id !== i.id) return []
      const a = [...wordTimes(i), end(i)],
        b = [...wordTimes(j), end(j)]
      return a.length === b.length ? a.map((t, n) => [t, b[n]]) : []
    })
    .sort((a, b) => a[0] - b[0])
  for (const [a, b] of pairs)
    if (a > from.at(-1)! + 1e-4 && b > to.at(-1)! + 1e-4) {
      from.push(a)
      to.push(b)
    }
  const move = (t: number) => {
    let k = from.length - 1
    while (k > 0 && from[k] > t) k--
    if (k === from.length - 1) return t > from[k] + 3 ? t : Math.max(to[k], t + Math.max(0, to[k] - from[k]))
    // Words land a moment early. That head start stays the same, however far a word moved.
    const early = from[k + 1] - t
    if (early < 0.13) return Math.max(to[k], to[k + 1] - early)
    return to[k] + ((t - from[k]) * (to[k + 1] - to[k])) / (from[k + 1] - from[k])
  }
  return {
    ...d,
    items: d.items.map((i) => {
      if (!film.has(i.lane!) || i.locked || !i.group) return i
      const start = move(i.start),
        stop = Math.max(start + 0.04, move(end(i)))
      if (Math.abs(start - i.start) < 1e-4 && Math.abs(stop - end(i)) < 1e-4 && !i.lyrics) return i
      const duration = stop - start
      const inside = (at: number) => clamp(move(i.start + at) - start, 0, duration)
      // A quick entrance keeps its speed. Longer moves follow the words.
      const quick = (i.keys?.at(-1)?.at ?? 0) < 0.5
      return {
        ...i,
        start: round(start, 5),
        duration: round(duration, 5),
        keys: quick ? i.keys : i.keys?.map((k) => ({ ...k, at: round(inside(k.at), 5) })),
        ...(i.lyrics
          ? {
              lyrics: {
                ...i.lyrics,
                times: i.lyrics.times?.map((t) => round(clamp(inside(t * i.duration) / duration, 0, 1), 7)),
                done: i.lyrics.done && round(clamp(inside(i.lyrics.done * i.duration) / duration, 0, 1), 7),
              },
            }
          : {}),
      }
    }),
  }
}
