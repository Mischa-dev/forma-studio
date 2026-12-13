import type { Box } from '../suite/geometry'

// Read the export pixels in strips. A thumbnail can erase a thin strand,
// while one getImageData over a 64 MP document needs an extra 256 MiB.
export function visibleBounds(
  width: number,
  height: number,
  read: (y: number, rows: number) => Uint8ClampedArray,
): Box | undefined {
  const rows = Math.max(1, Math.floor(262144 / width))
  let left = width,
    top = height,
    right = -1,
    bottom = -1
  for (let first = 0; first < height; first += rows) {
    const n = Math.min(rows, height - first)
    const pixels = read(first, n)
    for (let row = 0; row < n; row++) {
      const alpha = 4 * width * row + 3
      let start = 0,
        end = width - 1
      while (start < width && !pixels[alpha + start * 4]) start++
      if (start === width) continue
      while (end > start && !pixels[alpha + end * 4]) end--
      left = Math.min(left, start)
      right = Math.max(right, end)
      top = Math.min(top, first + row)
      bottom = first + row
    }
  }
  if (right < 0) return
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}
