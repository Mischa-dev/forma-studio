import { draw } from './media'

export const scopeNames = ['Histogram', 'Waveform', 'RGB parade', 'Vectorscope'] as const
export type Scope = (typeof scopeNames)[number]
type Context = CanvasRenderingContext2D
const width = 480
const colors = ['#fe554b', '#4cde8e', '#488bff']
const Y = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const component = (c: number, l: number, a: number) => (c - l) / (2 - 2 * a)
export function histogramBins(pixels: Uint8ClampedArray) {
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  let dark = 0,
    white = 0,
    n = 0
  for (let j = 0; j < pixels.length; j += 4) {
    if (pixels[j + 3] < 8) continue
    const r = pixels[j],
      g = pixels[j + 1],
      b = pixels[j + 2]
    bins[0][r]++
    bins[1][g]++
    bins[2][b]++
    if (Math.max(r, g, b) === 255) white++
    if (!Math.min(r, g, b)) dark++
    n++
  }
  return { bins, dark: dark / Math.max(1, n), white: white / Math.max(1, n) }
}
function histogram(ctx: Context, bins: Uint32Array[], h: number) {
  const max = Math.sqrt(Math.max(1, ...bins.map((v) => Math.max(...v))))
  ctx.globalCompositeOperation = 'screen'
  bins.forEach((values, k) => {
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let i = 0; i < 256; i++)
      ctx.lineTo((i * width) / 255, h - 2 - ((h - 8) * Math.sqrt(values[i])) / max)
    ctx.lineTo(width, h)
    ctx.fillStyle = colors[k] + 'b0'
    ctx.fill()
    ctx.strokeStyle = colors[k]
    ctx.lineWidth = 1.5
    ctx.stroke()
  })
  ctx.globalCompositeOperation = 'source-over'
}
function vectorscope(ctx: Context, p: Uint8ClampedArray, h: number) {
  const center = width / 2,
    cy = h / 2,
    radius = h * 0.4,
    scale = (2 * radius) / 255
  function dot(x: number, y: number, r: number) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.stroke()
  }
  ctx.strokeStyle = '#73778d65'
  ctx.lineWidth = 1.5
  dot(center, cy, radius)
  dot(center, cy, radius * 0.5)
  ctx.beginPath()
  ctx.moveTo(center - radius, cy)
  ctx.lineTo(center + radius, cy)
  ctx.moveTo(center, cy - radius)
  ctx.lineTo(center, cy + radius)
  ctx.stroke()
  ctx.strokeStyle = '#ffdaa773'
  ctx.setLineDash([6, 5])
  ctx.beginPath()
  ctx.moveTo(center, cy)
  ctx.lineTo(center - radius * 0.486, cy - radius * 0.874)
  ctx.stroke()
  ctx.setLineDash([])
  const tones = [
    ['R', 255, 0, 0],
    ['G', 0, 255, 0],
    ['B', 0, 0, 255],
    ['Y', 255, 255, 0],
    ['M', 255, 0, 255],
    ['C', 0, 255, 255],
  ] as const
  ctx.font = '500 17px "IBM Plex Mono",monospace'
  ctx.textAlign = 'center'
  for (const [key, r, g, b] of tones) {
    const l = Y(r, g, b),
      x = component(b, l, 0.0722) * scale,
      y = -component(r, l, 0.2126) * scale
    const color = 'rgb(' + [r || 98, g || 98, b || 135].join(',') + ')'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    dot(center + 0.75 * x, cy + 0.75 * y, 7)
    ctx.fillText(key, center + x, cy + y + 6)
  }
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = '#a4f4f82a'
  for (let j = 0; j < p.length; j += 4) {
    if (p[j + 3] < 8) continue
    const r = p[j],
      g = p[j + 1],
      b = p[j + 2],
      l = Y(r, g, b)
    ctx.fillRect(center + component(b, l, 0.0722) * scale, cy - component(r, l, 0.2126) * scale, 1.8, 1.8)
  }
  ctx.globalCompositeOperation = 'source-over'
}
function waveform(ctx: Context, p: Uint8ClampedArray, sw: number, h: number, rgb: boolean) {
  const w = width - 40,
    k = w / (sw * (rgb ? 3 : 1)),
    z = (h - 30) / 255
  ctx.strokeStyle = '#888fa750'
  ctx.lineWidth = 1
  ctx.fillStyle = '#9698a1'
  ctx.font = '16px "IBM Plex Mono",monospace'
  for (let j = 0; j <= 4; j++) {
    const y = 15 + ((h - 30) * j) / 4
    ctx.beginPath()
    ctx.moveTo(38, y)
    ctx.lineTo(width, y)
    ctx.stroke()
    ctx.fillText(String(100 - 25 * j), 3, y + 5)
  }
  if (rgb)
    for (const n of [1, 2]) {
      ctx.fillRect(38 + (w * n) / 3, 10, 1, h - 20)
    }
  ctx.globalCompositeOperation = 'lighter'
  for (let ch = 0; ch < (rgb ? 3 : 1); ch++) {
    ctx.fillStyle = rgb ? colors[ch] + '40' : '#c0fdfa36'
    const offset = 38 + (ch * w) / 3
    for (let j = 0; j < p.length; j += 4) {
      if (p[j + 3] < 8) continue
      const v = rgb ? p[j + ch] : Y(p[j], p[j + 1], p[j + 2])
      ctx.fillRect(offset + ((j / 4) % sw) * k, h - 15 - z * v, Math.max(1.1, k), 2)
    }
  }
  ctx.globalCompositeOperation = 'source-over'
}
export function updateScope(
  mode: Scope,
  source: HTMLCanvasElement,
  surface: HTMLCanvasElement,
  node: HTMLCanvasElement,
) {
  const h = mode === 'Histogram' ? 110 : mode === 'Vectorscope' ? 340 : 238
  if (node.width !== width || node.height !== h) {
    node.width = width
    node.height = h
  }
  if (surface.width !== 288) {
    surface.width = 288
    surface.height = 160
  }
  const sample = draw(surface, true),
    ctx = draw(node)
  sample.clearRect(0, 0, 288, 160)
  sample.drawImage(source, 0, 0, 288, 160)
  const p = sample.getImageData(0, 0, 288, 160).data
  const { bins, dark, white } = histogramBins(p)
  ctx.fillStyle = '#0f1012'
  ctx.fillRect(0, 0, width, h)
  if (mode === 'Histogram') histogram(ctx, bins, h)
  else if (mode === 'Vectorscope') vectorscope(ctx, p, h)
  else waveform(ctx, p, 288, h, mode === 'RGB parade')
  return [dark, white]
}
