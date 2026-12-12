import { colorHex, rgb } from './media'
import { shade } from './identity'
function clusters(data: Uint8ClampedArray, n: number, coverage = false) {
  // Group nearby colors, seed far apart and fit weighted centroids.
  const map = new Map<number, { r: number; g: number; b: number; n: number }>()
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]
    if (coverage ? alpha === 0 : alpha < 128) continue
    const weight = coverage ? alpha / 255 : 1
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    const cell = map.get(key) || { r: 0, g: 0, b: 0, n: 0 }
    cell.r += r * weight
    cell.g += g * weight
    cell.b += b * weight
    cell.n += weight
    map.set(key, cell)
  }
  const points = [...map.values()]
    .sort((a, b) => b.n - a.n)
    .map((c) => ({ r: c.r / c.n, g: c.g / c.n, b: c.b / c.n, n: c.n }))
  if (!points.length) return []
  type C = (typeof points)[number]
  const dist = (a: C, b: C) => 0.27 * (a.r - b.r) ** 2 + 0.56 * (a.g - b.g) ** 2 + 0.17 * (a.b - b.b) ** 2
  const colors = [points[0]]
  while (colors.length < Math.min(points.length, n)) {
    let best = 0,
      pick = points[0]
    for (const p of points) {
      const score = Math.min(...colors.map((c) => dist(c, p))) * Math.sqrt(p.n)
      if (score > best) {
        best = score
        pick = p
      }
    }
    colors.push(pick)
  }
  for (let iteration = 0; iteration < 12; iteration++) {
    const sums = colors.map(() => ({ r: 0, g: 0, b: 0, n: 0 }))
    for (const p of points) {
      let closest = Infinity,
        k = 0
      for (let j = 0; j < colors.length; j++) {
        const delta = dist(colors[j], p)
        if (delta < closest) {
          closest = delta
          k = j
        }
      }
      const c = sums[k]
      c.r += p.r * p.n
      c.g += p.g * p.n
      c.b += p.b * p.n
      c.n += p.n
    }
    sums.forEach((v, k) => {
      if (v.n) colors[k] = { r: v.r / v.n, g: v.g / v.n, b: v.b / v.n, n: v.n }
    })
  }
  return colors
}

export function reduceColors(data: Uint8ClampedArray, n: number) {
  const colors = clusters(data, n)
  if (!colors.length) return ['#ffffff']
  return colors
    .sort((a, b) => a.r * 0.3 + a.g * 0.6 + a.b * 0.1 - b.r * 0.3 - b.g * 0.6 - b.b * 0.1)
    .map((c) => colorHex(c.r, c.g, c.b))
}

function light(hex: string) {
  const [r, g, b] = rgb(hex)
    .map((q) => q / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function inkRatio(ink: string, paper: string) {
  const x = light(ink),
    y = light(paper)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Prefer a real light/dark pair from the image. If it has no readable
// pair, mix in black or white for the text, retaining the sampled canvas.
export function sampledColors(data: Uint8ClampedArray) {
  const colors = clusters(data, 7, true)
  if (!colors.length) throw Error('There are no visible colors to sample.')
  const [paper, ...rest] = [...new Set(colors.sort((a, b) => b.n - a.n).map((c) => colorHex(c.r, c.g, c.b)))]
  const contrast = (c: string) => inkRatio(c, paper)
  const ink =
    rest.sort((a, b) => contrast(b) - contrast(a)).find((c) => contrast(c) >= 4.5) ??
    (contrast('#ffffff') >= contrast('#000000') ? '#ffffff' : '#000000')
  const vivid = (c: string) => Math.max(...rgb(c)) - Math.min(...rgb(c))
  const accents = rest.filter((c) => c !== ink).sort((a, b) => vivid(b) - vivid(a))
  const base = accents[0] ?? shade(paper, ink, 0.7)
  // Lift faint details until they stand out on Paper. Preserve unique
  // swatches: Match colors needs to distinguish all four roles.
  let accent = base
  for (let i = 1; i < 10 && contrast(accent) < 3; i++) {
    const next = shade(base, ink, i / 10)
    if (next === ink) break
    accent = next
  }
  const used = new Set([paper, ink, accent])
  const secondary = [...accents.slice(1), shade(paper, ink, 0.4), shade(paper, ink, 0.55)].find(
    (c) => !used.has(c),
  )!
  return { paper, ink, accent, secondary }
}
