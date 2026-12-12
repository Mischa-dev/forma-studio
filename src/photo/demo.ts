import { type Source, blank, item, nano } from '../suite/model'
export function afterglow(): Source {
  return {
    id: nano(),
    name: 'Afterglow.png',
    builtin: 'afterglow',
    mime: 'image/png',
    bytes: 2508483,
    width: 1536,
    height: 1024,
    duration: 0,
  }
}
export function cover() {
  const d = blank('photo', 1024, 1024),
    src = afterglow()
  d.name = 'Afterglow · Cover'
  d.sources = [src]
  const color = '#fff4df'
  const label = { font: 'IBM Plex Mono', weight: 500, color, size: 18, tracking: 2, h: 42 } as const
  const footer = nano()
  d.items = [
    item('image', 'Dusk on the coast', {
      x: 512,
      y: 512,
      w: 1536,
      h: 1024,
      source: src.id,
      locked: true,
      grade: { vibrance: 12, contrast: 6 },
    }),
    item('adjust', 'Warm film', {
      x: 512,
      y: 512,
      w: 1024,
      h: 1024,
      grade: { grain: 6, warmth: 8, fade: 6, vignette: 18, contrast: 5 },
    }),
    item('text', 'Afterglow', {
      text: 'Afterglow',
      font: 'Bodoni Moda Variable',
      size: 196,
      weight: 430,
      tracking: -9,
      x: 512,
      y: 163,
      w: 1000,
      h: 280,
      color,
    }),
    item('text', 'S T E R E O', {
      text: 'S T E R E O     /     V O L .  0 1',
      x: 512,
      y: 302,
      w: 620,
      ...label,
      size: 15,
    }),
    item('shape', 'Rule', { shape: 'box', w: 904, h: 2, x: 512, y: 910, color, group: footer }),
    item('text', 'Artist', {
      text: 'NEON  DRIFT',
      x: 275,
      y: 950,
      w: 430,
      ...label,
      align: 'left',
      group: footer,
    }),
    item('text', 'Catalog', {
      text: 'FMA — 001',
      x: 749,
      y: 950,
      w: 430,
      ...label,
      align: 'right',
      group: footer,
    }),
    ...[0, 1, 2].map((k) =>
      item('shape', 'Orbit ' + (k + 1), {
        shape: 'ellipse',
        x: 512 + (k - 1) * 9,
        y: 950,
        w: 39,
        h: 27,
        rotation: 42,
        outline: 1.7,
        fill: false,
        strokeColor: color,
        group: footer,
      }),
    ),
  ]
  return d
}
