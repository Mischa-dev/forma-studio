import { item, type Doc, type Item } from '../suite/model'

/** Big outlined words for the top and bottom of a picture, readable on anything. */
export function memeWords(d: Pick<Doc, 'width' | 'height'>): Item[] {
  const size = Math.max(8, Math.round(Math.min(d.width, d.height * 1.4) * 0.115)),
    h = size * 1.2,
    gap = Math.min(d.width, d.height) * 0.03
  return (
    [
      ['Top words', 'TOP TEXT', gap + h / 2],
      ['Bottom words', 'BOTTOM TEXT', d.height - gap - h / 2],
    ] as const
  ).map(([name, text, y]) =>
    item('text', name, {
      text,
      x: d.width / 2,
      y,
      w: d.width * 0.94,
      h,
      size,
      font: 'Anton',
      weight: 400,
      leading: 1.12,
      align: 'center',
      color: '#ffffff',
      effects: {
        outline: { color: '#000000', opacity: 1, size: Math.min(200, Math.max(1, Math.round(size * 0.05))), position: 'Outside' },
      },
    }),
  )
}
