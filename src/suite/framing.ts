export const formats = [
  ['Square', 1, 1],
  ['Portrait', 4, 5],
  ['Vertical', 9, 16],
  ['Wide', 16, 9],
] as const

// Work on a bounded still. Four PNGs, the source and the final archive can all
// be live at once on a phone. Never upscale a crop to fill an advertised size.
export function frameScale(w: number, h: number) {
  return Math.min(1, 2048 / Math.max(w, h))
}

export function crops(width: number, height: number, focus: { x: number; y: number }) {
  const place = (point: number, extent: number, span: number) =>
    Math.min(extent - span, Math.max(0, Math.round(extent * point - span / 2)))
  return formats.map(([name, x, y]) => {
    const k = Math.floor(Math.min(width / x, height / y))
    if (k < 1) throw Error('This picture is too narrow for four crops. Use a larger image or export one PNG.')
    const w = k * x,
      h = k * y
    return { name, ratio: x + ':' + y, w, h, x: place(focus.x, width, w), y: place(focus.y, height, h) }
  })
}
export type Crop = ReturnType<typeof crops>[number]
