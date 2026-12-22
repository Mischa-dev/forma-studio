// Smaller changes than this are left as they were, which keeps still areas small.
const near = 4
/**
 * Marks what changed since the last frame. `shown` holds the colors on screen.
 * Returns only the changed pixels, so their palette is spent on what moves.
 */
export function changes(pixels: Uint8ClampedArray, shown: Uint8ClampedArray, first: boolean) {
  const kept = new Uint8Array(pixels.length / 4)
  let count = 0
  for (let n = 0, p = 0; n < kept.length; n++, p += 4) {
    if (
      !first &&
      Math.abs(pixels[p] - shown[p]) <= near &&
      Math.abs(pixels[p + 1] - shown[p + 1]) <= near &&
      Math.abs(pixels[p + 2] - shown[p + 2]) <= near
    ) {
      kept[n] = 1
      continue
    }
    shown[p] = pixels[p]
    shown[p + 1] = pixels[p + 1]
    shown[p + 2] = pixels[p + 2]
    count++
  }
  const fresh = new Uint8ClampedArray(count * 4)
  for (let n = 0, to = 0; n < kept.length; n++)
    if (!kept[n]) {
      fresh.set(pixels.subarray(n * 4, n * 4 + 3), to)
      fresh[to + 3] = 255
      to += 4
    }
  return { kept, fresh }
}
