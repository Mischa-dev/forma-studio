import type { Workbench } from '../suite/workbench'
import { canvas, draw, encode, download, safeFilename } from '../suite/media'
import { wrap } from '../suite/render'
import { timecode, round } from '../suite/model'
import { bounds } from '../suite/geometry'
import { story, sequence, csv, shotName, shotNo } from '../suite/shotPlan'
import { boardImage, storyView } from './operations'

import { contactBook } from '../suite/pdf'

export function downloadCsv(w: Workbench) {
  download(
    new Blob([csv(w.d)], { type: 'text/csv;charset=utf-8' }),
    safeFilename(w.d.name).slice(0, 95) + ' · Shot list.csv',
  )
}
export async function downloadBook(w: Workbench) {
  const d = storyView(w.d, true),
    shots = sequence(story(d), d.fps)
  if (!shots.length) throw Error('Draw at least one storyboard frame first.')
  if (shots.length > 500) throw Error('Use the CSV for shot lists with more than 500 frames.')
  await Promise.all([w.media.ready(d), document.fonts.ready])
  const page = canvas(1785, 2526),
    c = draw(page),
    pages: Blob[] = []
  const count = Math.ceil(shots.length / 4)
  const title = '#191b22',
    ink = '#363b47',
    sub = '#585e6b'
  const label = (
    s: string,
    x: number,
    y: number,
    size: number,
    width: number,
    weight = 470,
    color = ink,
    mono = false,
    rows = 1,
  ) => {
    c.fillStyle = color
    c.font = weight + ' ' + size + 'px "' + (mono ? 'IBM Plex Mono' : 'Inter Variable') + '", sans-serif'
    const lines = wrap(c, s, width)
    lines.slice(0, rows).forEach((line, n) => {
      const more = n + 1 === rows && lines.length > rows
      c.fillText(more ? line.trimEnd().slice(0, -1) + '…' : line, x, y + n * size * 1.3, width)
    })
  }
  for (let j = 0; j < count; j++) {
    w.s.setBusy('Building contact sheet · ' + (j + 1) + ' of ' + count)
    c.fillStyle = '#fcfcfb'
    c.fillRect(0, 0, page.width, page.height)
    c.fillStyle = '#2199bc'
    for (let n = 0; n < 3; n++) {
      c.beginPath()
      c.moveTo(96 + 28 * n, 117)
      c.lineTo(112 + 28 * n, 70)
      c.lineTo(130 + 28 * n, 70)
      c.lineTo(114 + 28 * n, 117)
      c.fill()
    }
    label('Forma', 205, 113, 53, 350, 720, title)
    label('STORYBOARD', 1420, 110, 34, 310, 500, title, true)
    label(d.name, 96, 231, 69, 1593, 660, title)
    label(
      shots.length + ' SHOTS   /   ' + timecode(shots.at(-1)!.end, d.fps) + '   /   ' + d.fps + ' FPS',
      97,
      298,
      34,
      1490,
      450,
      sub,
      true,
    )
    for (const { frame: f, start, index, duration } of shots.slice(j * 4, j * 4 + 4)) {
      const y = 355 + (index % 4) * 515
      c.fillStyle = '#c8cdd3'
      c.fillRect(96, y, 1593, 3)
      const b = bounds(f),
        s = f.shot || {}
      const img = await boardImage(w, d, b, Math.min(696 / b.w, 392 / b.h))
      c.fillStyle = d.background === 'transparent' ? '#191b22' : d.background
      c.fillRect(96, y + 57, 696, 392)
      c.drawImage(img, 96 + (696 - img.width) / 2, y + 57 + (392 - img.height) / 2)
      label(
        shotNo(index) + '   /   ' + timecode(start, d.fps) + '   /   ' + round(duration, 2) + 's',
        852,
        y + 78,
        30,
        640,
        500,
        sub,
        true,
      )
      label((s.status || 'Planned').toUpperCase(), 1504, y + 78, 28, 185, 590, '#147597', true)
      label(shotName(f, index), 852, y + 146, 47, 837, 670, title)
      const technical = [s.framing, s.movement || 'Static', s.lens, s.location, s.owner, s.take]
        .filter(Boolean)
        .join('   ·   ')
      label(technical, 852, y + 204, 31, 837, 590, sub)
      const text = [s.direction, s.dialogue ? '“' + s.dialogue + '”' : ''].filter(Boolean).join('\n')
      label(text, 852, y + 268, 34, 837, 420, ink, false, 5)
    }
    c.fillStyle = '#bcc2cc'
    c.fillRect(96, 2410, 1593, 2)
    label('FORMA BOARDS     /     SHOT LIST', 96, 2474, 27, 1020, 500, sub, true)
    label(
      String(j + 1).padStart(2, '0') + '  /  ' + String(count).padStart(2, '0'),
      1490,
      2474,
      31,
      205,
      500,
      sub,
      true,
    )
    pages.push(await encode(page, 'image/jpeg', 0.92))
  }
  download(
    contactBook(pages, page.width, page.height),
    safeFilename(d.name).slice(0, 95) + ' · Storyboard.pdf',
  )
}
