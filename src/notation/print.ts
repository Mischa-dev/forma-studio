import { type Project, type Track } from '../model'
import { meter, timing } from '../conductor'
import { canvas, draw, encode } from '../suite/media'
import { contactBook } from '../suite/pdf'
import { type Quant, bars, notesFor, keySignature, gridSteps } from './events'
import { type Context, type SheetClef, type Measure, systemLayout, metrics, engrave } from './engrave'

export async function printScore(p: Project, t: Track, clef: SheetClef, quant: Quant, labels: boolean) {
  const grid = meter(p),
    key = keySignature(p.key)
  const clips = t.clips.filter((c) => !c.muted && !c.audio)
  const notes = notesFor(clips, gridSteps[quant], grid)
  if (!notes.length) throw Error('This track has no unmuted MIDI notes to print.')
  const count = Math.ceil(grid.barsAt(Math.max(...clips.map((c) => c.start + c.duration))) - 1e-8)
  if (count > 2048) throw Error('Use MusicXML to print a part with more than 2,048 measures.')
  await Promise.all([document.fonts.load('40px Bravura'), document.fonts.ready])
  const layout = systemLayout(
    clef,
    notes.map((n) => n.note),
    key,
    labels,
  )
  const ctx: Context = {
    p,
    layout,
    key,
    clef,
    labels,
    quant,
    style: {
      ink: '#17191e',
      rule: '#55565a',
      muted: '#696d76',
      chord: '#303442',
      accent: '#18181a',
      guide: '#ffffff',
    },
  }
  const measures = bars(p, notes, 0, count)
  const width = 1190,
    height = 1684
  const page = canvas(width * 2, height * 2),
    g = draw(page),
    pages: Blob[] = []
  const pad = 68,
    space = width - 2 * pad
  g.scale(2, 2)
  const label = (
    value: string,
    x: number,
    y: number,
    size: number,
    align: CanvasTextAlign = 'left',
    max = space,
  ) => {
    g.font = '530 ' + size + 'px "Inter Variable", sans-serif'
    g.textBaseline = 'alphabetic'
    g.fillStyle = ctx.style.ink
    g.textAlign = align
    g.fillText(value, x, y, max)
  }
  const addPage = async () => {
    label(t.name, pad, height - 38, 16, 'left', space * 0.67)
    label('FORMA MUSIC    /    ' + (pages.length + 1), width - pad, height - 38, 13, 'right')
    pages.push(await encode(page, 'image/jpeg', 0.965))
    if (pages.length > 100) throw Error('Use MusicXML for a book with over 100 pages.')
  }
  const head = () => {
    g.fillStyle = 'white'
    g.fillRect(0, 0, width, height)
    if (!pages.length) {
      label(p.name, width / 2, 78, 38, 'center')
      label(t.name, pad, 127, 22, 'left', space * 0.6)
      label(
        p.key + '     /     ' + Math.round(timing(p).tempo(0)) + ' BPM',
        width - pad,
        127,
        18,
        'right',
        space * 0.38,
      )
      return 150
    }
    label(p.name, pad, 47, 16)
    return 68
  }
  let y = head()
  for (let j = 0; j < count;) {
    if (y + layout.height > height - 60) {
      await addPage()
      y = head()
    }
    const row: Measure[] = []
    let length = 0
    for (let n = j; n < count && row.length < 6; n++) {
      const b = measures[n],
        prev = measures[n - 1]
      const m = metrics(b, ctx, n === j, n === j || prev.unit !== b.unit || prev.beats !== b.beats)
      if (row.length && length + m.width > space * 1.09) break
      row.push(m)
      length += m.width
    }
    const k = Math.min(space / length, j + row.length < count ? 2 : 1.4)
    g.save()
    g.translate(pad, y)
    const factor = Math.min(1, k)
    g.scale(factor, 1)
    for (const m of row) {
      const extra = Math.max(0, (k - 1) * m.width)
      m.span += extra
      m.width += extra
      engrave(g, measures[j++], ctx, m)
      g.translate(m.width, 0)
    }
    g.restore()
    y += layout.height + 27
  }
  await addPage()
  return contactBook(pages, page.width, page.height)
}
