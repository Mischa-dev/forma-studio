// The color picker and border slider can reuse one field. A square
// expansion would leave boxy corners on diagonals and rounded letters.
export const maxBorder = 48
export const stickerSize = 1024

export function distanceField(rgba: Uint8ClampedArray, w: number, h: number, pad = maxBorder) {
  const width = w + 2 * pad,
    height = h + 2 * pad
  const field = new Float32Array(width * height).fill(Infinity)
  let peak = 0
  for (let i = 3; i < rgba.length; i += 4) peak = Math.max(peak, rgba[i])
  if (!peak) throw Error('No visible artwork at sticker size.')
  // Trace halfway into the opaque body, not every faint shadow pixel.
  for (let y = 0; y < h; y++) {
    const row = (y + pad) * width
    let last = -Infinity
    for (let x = 0; x < width; x++) {
      if (x >= pad && x < w + pad && rgba[4 * (y * w + x - pad) + 3] * 2 >= peak) last = x
      field[row + x] = (x - last) ** 2
    }
    last = Infinity
    for (let x = width - 1; x >= 0; x--) {
      if (field[row + x] === 0) last = x
      else field[row + x] = Math.min(field[row + x], (last - x) ** 2)
    }
  }
  // In each column a row's squared horizontal distance plus (row - y)^2
  // is a parabola. Keep just the nearest rows and their crossing points.
  const rows = new Int32Array(h),
    cost = new Float64Array(h),
    begins = new Float64Array(h)
  for (let x = 0; x < width; x++) {
    let k = -1
    for (let y = pad; y < h + pad; y++) {
      const d = field[y * width + x]
      if (!Number.isFinite(d)) continue
      const offset = d + y * y
      let cross = -Infinity
      while (k >= 0) {
        cross = (offset - cost[k]) / (2 * (y - rows[k]))
        if (cross > begins[k]) break
        k--
      }
      k++
      rows[k] = y
      cost[k] = offset
      begins[k] = k === 0 ? -Infinity : cross
    }
    let j = 0
    for (let y = 0; y < height; y++) {
      while (j < k && y >= begins[j + 1]) j++
      field[y * width + x] = Math.sqrt(cost[j] + y * y - 2 * y * rows[j])
    }
  }
  return { field, width, height }
}

export function outlinePixels(
  target: Uint8ClampedArray,
  map: ReturnType<typeof distanceField>,
  radius: number,
  color: number[],
) {
  const [r, g, b] = color
  for (let i = 0; i < map.field.length; i++) {
    const distance = map.field[i]
    if (distance >= radius + 1) continue
    const p = i * 4
    target[p] = r
    target[p + 1] = g
    target[p + 2] = b
    target[p + 3] = 255 * Math.min(1, radius + 1 - distance)
  }
}
