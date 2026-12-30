import { type ClipEffect, type Doc, type Item, clamp } from '../suite/model'
import type { Ctx, RenderOptions } from '../suite/render'
import { canvas } from '../suite/media'
import { apart, ownBlend } from '../suite/blend'
import { masked, split } from '../suite/strokes'
import { ease, local } from './timeline'
import { type Side, type Transition, cutting, noise } from './transitions'

export const effectNames: Record<ClipEffect, [string, string]> = {
  'beat-zoom': ['Beat zoom', 'Punches in on every beat of the project tempo'],
  'beat-flash': ['Beat flash', 'Flashes on every beat of the project tempo'],
  shake: ['Shake', 'Hard, fast camera shake'],
  handheld: ['Handheld', 'Slow drift, as if held by hand'],
  glitch: ['Glitch', 'Broken signal with torn strips'],
  'color-split': ['Color split', 'Red and blue edges'],
  tape: ['Tape', 'Old video tape with scan lines'],
  film: ['Film', 'Grain, dust and a little flicker'],
  glow: ['Glow', 'Soft light around bright areas'],
  'light-leak': ['Light leak', 'Warm light drifting over the edges'],
  pixelate: ['Pixels', 'Large square pixels'],
  mirror: ['Mirror', 'Folds the picture down the middle'],
}
/** Draw a picture with its colors kept and its see-through parts made solid. */
function solidify(ctx: Ctx, from: HTMLCanvasElement) {
  ctx.drawImage(from, 0, 0)
  for (let n = 0; n < 6; n++) ctx.drawImage(ctx.canvas, 0, 0)
}
/** One finished layer the size of the frame, with room to work on it. */
type Layer = { c: HTMLCanvasElement; ctx: Ctx; w: number; h: number }
const pools = new WeakMap<HTMLCanvasElement, Layer[]>()
function layerAt(owner: HTMLCanvasElement, n: number, read = false): Layer {
  let pool = pools.get(owner)
  if (!pool) pools.set(owner, (pool = []))
  const { width: w, height: h } = owner
  let layer = pool[n]
  if (!layer) {
    const c = canvas(w, h)
    layer = pool[n] = { c, ctx: c.getContext('2d', { willReadFrequently: read })!, w, h }
  }
  if (layer.w !== w || layer.h !== h) {
    layer.c.width = layer.w = w
    layer.c.height = layer.h = h
  }
  reset(layer)
  layer.ctx.clearRect(0, 0, w, h)
  return layer
}
function reset({ ctx }: Layer) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'
  ctx.imageSmoothingEnabled = true
}
class Work {
  constructor(
    readonly owner: HTMLCanvasElement,
    public main: Layer,
    public spare: Layer,
    readonly d: Doc,
    readonly i: Item,
    readonly t: number,
  ) {}
  get w() {
    return this.main.w
  }
  get h() {
    return this.main.h
  }
  /** Changes about 24 times a second, whatever the frame rate. */
  get tick() {
    return Math.floor(local(this.i, this.t) * 24 + 1e-6)
  }
  /** Redraw the layer from a copy of itself. */
  redraw(paint: (ctx: Ctx, from: HTMLCanvasElement) => void) {
    const from = this.main
    this.main = this.spare
    this.spare = from
    reset(this.main)
    this.main.ctx.clearRect(0, 0, this.w, this.h)
    paint(this.main.ctx, from.c)
    reset(this.main)
  }
  /** Light or color over the layer, never outside its own shape. */
  over(alpha: number, mode: GlobalCompositeOperation, fill: CanvasRenderingContext2D['fillStyle']) {
    const { ctx } = this.main
    if (alpha <= 0) return
    if (mode === 'source-atop') {
      ctx.globalCompositeOperation = mode
      ctx.globalAlpha = alpha
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, this.w, this.h)
      reset(this.main)
      return
    }
    this.recolor((ctx) => {
      ctx.globalCompositeOperation = mode
      ctx.globalAlpha = Math.min(1, alpha)
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, this.w, this.h)
    })
  }
  /** Change colors on a solid copy, then put back how see-through each spot was. */
  recolor(paint: (ctx: Ctx) => void) {
    this.redraw((ctx, from) => {
      solidify(ctx, from)
      paint(ctx)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(from, 0, 0)
    })
  }
}
// Reflected copies around the frame, so a fast move never shows an empty edge.
function tiled(ctx: Ctx, from: HTMLCanvasElement, fill: boolean) {
  const { width: w, height: h } = from
  if (!fill) return ctx.drawImage(from, 0, 0)
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) {
      ctx.save()
      ctx.translate(x ? (x > 0 ? 2 * w : 0) : 0, y ? (y > 0 ? 2 * h : 0) : 0)
      ctx.scale(x ? -1 : 1, y ? -1 : 1)
      ctx.drawImage(from, 0, 0)
      ctx.restore()
    }
}
let probe: Ctx | undefined
/** Whether a layer has no see-through parts, checked on a tiny copy. */
function opaque(c: HTMLCanvasElement) {
  if (!probe) {
    const small = canvas(32, 32)
    probe = small.getContext('2d', { willReadFrequently: true })!
  }
  probe.clearRect(0, 0, 32, 32)
  probe.drawImage(c, 0, 0, 32, 32)
  const { data } = probe.getImageData(0, 0, 32, 32)
  for (let n = 3; n < data.length; n += 4) if (data[n] < 254) return false
  return true
}
/** Average several positions of a moving layer into one blurred picture. */
function smear(g: Work, fill: boolean, samples: number, place: (ctx: Ctx, x: number) => void) {
  g.redraw((ctx, from) => {
    // A running average keeps dark colors exact, but only works on a solid
    // picture. See-through parts need equal shares added together.
    const full = opaque(from)
    if (!full) ctx.globalCompositeOperation = 'lighter'
    for (let n = 0; n < samples; n++) {
      ctx.save()
      ctx.globalAlpha = 1 / (full ? n + 1 : samples)
      place(ctx, samples > 1 ? n / (samples - 1) - 0.5 : 0)
      tiled(ctx, from, fill)
      ctx.restore()
    }
  })
}
function channels(g: Work, shift: number, tilt = 0) {
  if (Math.abs(shift) < 0.3) return
  const { w, h } = g
  const part = layerAt(g.owner, 2),
    solid = layerAt(g.owner, 4),
    cover = layerAt(g.owner, 5),
    taken = layerAt(g.owner, 6)
  // Grow a full-frame picture a little so its moved colors still reach every edge.
  const mx = covers(g.d, g.i) ? Math.abs(shift) : 0,
    my = mx ? Math.abs(tilt) : 0
  // Adding three soft layers together would also add up their coverage. So the
  // colors are split on a solid copy, and the coverage is put back afterwards.
  solidify(solid.ctx, g.main.c)
  g.redraw((ctx, from) => {
    for (const [color, k] of [
      ['#00ff00', 0],
      ['#ff0000', -1],
      ['#0000ff', 1],
    ] as const) {
      const place = (to: Layer, picture: HTMLCanvasElement) =>
        to.ctx.drawImage(picture, k * shift - mx, k * tilt - my, w + 2 * mx, h + 2 * my)
      const draw = () => place(part, solid.c)
      const clear = () => {
        reset(part)
        part.ctx.clearRect(0, 0, w, h)
      }
      // Each spot takes its coverage from the first color that reaches it.
      clear()
      place(part, from)
      part.ctx.globalCompositeOperation = 'destination-out'
      part.ctx.drawImage(taken.c, 0, 0)
      cover.ctx.globalCompositeOperation = 'lighter'
      cover.ctx.drawImage(part.c, 0, 0)
      place(taken, solid.c)
      clear()
      draw()
      part.ctx.globalCompositeOperation = 'multiply'
      part.ctx.fillStyle = color
      part.ctx.fillRect(0, 0, w, h)
      part.ctx.globalCompositeOperation = 'destination-in'
      draw()
      ctx.globalCompositeOperation = 'lighter'
      ctx.drawImage(part.c, 0, 0)
    }
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(cover.c, 0, 0)
  })
}
function tear(g: Work, power: number, seed: number) {
  const { w, h } = g
  g.redraw((ctx, from) => {
    ctx.drawImage(from, 0, 0)
    const count = 4 + Math.round(power * 10)
    for (let n = 0; n < count; n++) {
      const r = (k: number) => noise(seed * 31 + n * 7 + k)
      const y = Math.floor(r(1) * h),
        size = Math.max(2, Math.round(h * (0.01 + 0.09 * r(2)))),
        x = (r(3) - 0.5) * 2 * power * w * 0.16
      ctx.clearRect(0, y, w, size)
      // The strip wraps around, so it never leaves a hole.
      ctx.drawImage(from, 0, y, w, size, x, y, w, size)
      ctx.drawImage(from, 0, y, w, size, x - Math.sign(x || 1) * w, y, w, size)
    }
  })
}
function blocks(g: Work, size: number) {
  if (size < 1.5) return
  const { w, h } = g
  const small = layerAt(g.owner, 2),
    cols = Math.max(1, Math.round(w / size)),
    lines = Math.max(1, Math.round(h / size))
  small.ctx.drawImage(g.main.c, 0, 0, cols, lines)
  g.redraw((ctx) => {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small.c, 0, 0, cols, lines, 0, 0, w, h)
  })
}
function leak(g: Work, power: number, at: number) {
  const { w, h } = g
  for (const [color, x, y, size] of [
    ['255,120,40', 0.1 + 0.9 * at, 0.2, 0.8],
    ['255,60,90', 1 - 0.8 * at, 0.95, 0.65],
    ['255,214,120', 0.3 + 0.5 * at, 0.5, 0.5],
  ] as const) {
    const r = size * Math.max(w, h),
      paint = g.main.ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, r)
    paint.addColorStop(0, 'rgba(' + color + ',1)')
    paint.addColorStop(1, 'rgba(' + color + ',0)')
    g.over(power, 'screen', paint)
  }
}
let grain: HTMLCanvasElement | undefined
function grainTile() {
  if (grain) return grain
  grain = canvas(256, 256)
  const ctx = grain.getContext('2d')!,
    data = ctx.createImageData(256, 256)
  for (let n = 0; n < 256 * 256; n++) {
    const v = 128 + (noise(n) + noise(n + 0.37) - 1) * 150
    data.data.set([v, v, v, 255], n * 4)
  }
  ctx.putImageData(data, 0, 0)
  return grain
}
let scan: HTMLCanvasElement | undefined
function scanTile() {
  if (scan) return scan
  scan = canvas(1, 4)
  const ctx = scan.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, 1, 2)
  return scan
}
/** Position in the current beat, from 0 on the beat to 1. */
const beatAt = (d: Doc, t: number) => {
  const n = (t * d.bpm) / 60 + 1e-6
  return n - Math.floor(n)
}
const run: Record<ClipEffect, (g: Work, amount: number) => void> = {
  'beat-zoom': (g, a) => {
    const k = 1 + a * 0.28 * (1 - beatAt(g.d, g.t)) ** 3
    g.redraw((ctx, from) => {
      ctx.translate(g.w / 2, g.h / 2)
      ctx.scale(k, k)
      ctx.drawImage(from, -g.w / 2, -g.h / 2)
    })
  },
  'beat-flash': (g, a) => g.over(a * 0.9 * (1 - beatAt(g.d, g.t)) ** 4, 'source-atop', '#ffffff'),
  shake: (g, a) => {
    const size = a * 0.05 * g.h,
      r = (n: number) => noise(g.tick * 3 + n) * 2 - 1
    const z = 1 + a * 0.12
    g.redraw((ctx, from) => {
      ctx.translate(g.w / 2 + r(1) * size, g.h / 2 + r(2) * size)
      ctx.rotate(r(3) * a * 0.012)
      ctx.scale(z, z)
      ctx.drawImage(from, -g.w / 2, -g.h / 2)
    })
  },
  handheld: (g, a) => {
    const t = local(g.i, g.t),
      s = a * 0.03 * g.h,
      z = 1 + a * 0.075
    const x = Math.sin(t * 1.7) * 0.6 + Math.sin(t * 2.9 + 1) * 0.4,
      y = Math.sin(t * 1.3 + 2) * 0.6 + Math.sin(t * 3.1) * 0.4
    g.redraw((ctx, from) => {
      ctx.translate(g.w / 2 + x * s, g.h / 2 + y * s)
      ctx.rotate(Math.sin(t * 1.1) * a * 0.01)
      ctx.scale(z, z)
      ctx.drawImage(from, -g.w / 2, -g.h / 2)
    })
  },
  glitch: (g, a) => {
    // Bursts, with calm between them.
    const beat = Math.floor(g.tick / 3)
    if (noise(beat + 5) > 0.25 + a * 0.6) return
    tear(g, a * 0.7, g.tick)
    channels(g, g.w * 0.012 * a * (noise(beat) * 2 - 1))
  },
  'color-split': (g, a) => channels(g, g.w * 0.02 * a),
  tape: (g, a) => {
    channels(g, g.w * 0.005 * a)
    const { w, h } = g,
      y = ((local(g.i, g.t) * 0.22) % 1.2) * h,
      size = h * 0.06,
      shift = Math.round(a * w * 0.018 * (0.6 + 0.4 * noise(g.tick)))
    g.redraw((ctx, from) => {
      ctx.drawImage(from, 0, 0)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, y, w, size)
      ctx.clip()
      ctx.clearRect(0, y, w, size)
      ctx.drawImage(from, 0, y, w, size, shift, y, w, size)
      // Fill the gap that the shifted strip leaves at its side.
      if (shift) ctx.drawImage(from, 0, y, shift, size, 0, y, shift, size)
      ctx.restore()
    })
    const lines = g.main.ctx.createPattern(scanTile(), 'repeat')!
    lines.setTransform(new DOMMatrix().scale(1, Math.max(0.5, h / 1080)))
    g.over(a * 0.32, 'source-atop', lines)
    g.over(a * 0.14, 'source-atop', '#5a48a8')
  },
  film: (g, a) => {
    const tile = g.main.ctx.createPattern(grainTile(), 'repeat')!,
      z = Math.max(0.5, g.h / 720)
    tile.setTransform(
      new DOMMatrix().translate(noise(g.tick) * 256 * z, noise(g.tick + 0.5) * 256 * z).scale(z, z),
    )
    g.over(a * 0.38, 'overlay', tile)
    g.over(a * 0.16 * noise(g.tick + 9), 'source-atop', '#1b120a')
    if (noise(g.tick * 1.7) < a * 0.35) {
      const { ctx } = g.main
      ctx.globalCompositeOperation = 'source-atop'
      ctx.fillStyle = noise(g.tick) < 0.5 ? '#f5ead8' : '#120c08'
      ctx.beginPath()
      ctx.arc(
        noise(g.tick + 2) * g.w,
        noise(g.tick + 3) * g.h,
        g.h * (0.002 + 0.005 * noise(g.tick + 4)),
        0,
        7,
      )
      ctx.fill()
      reset(g.main)
    }
  },
  glow: (g, a) => {
    const { w, h } = g,
      small = layerAt(g.owner, 2)
    // Shrinking and growing again is a wide blur that works in every browser.
    const k = Math.min(1, 60 / Math.max(w, h)),
      sw = Math.max(1, Math.round(w * k)),
      sh = Math.max(1, Math.round(h * k))
    small.ctx.imageSmoothingQuality = 'high'
    small.ctx.drawImage(g.main.c, 0, 0, sw, sh)
    // Squaring leaves only the bright areas.
    small.ctx.globalCompositeOperation = 'multiply'
    small.ctx.drawImage(g.main.c, 0, 0, sw, sh)
    g.recolor((ctx) => {
      ctx.globalCompositeOperation = 'screen'
      ctx.imageSmoothingQuality = 'high'
      ctx.globalAlpha = a
      ctx.drawImage(small.c, 0, 0, sw, sh, 0, 0, w, h)
    })
  },
  'light-leak': (g, a) => leak(g, a * 0.75, 0.5 + 0.5 * Math.sin(local(g.i, g.t) * 0.7)),
  pixelate: (g, a) => blocks(g, a * a * g.h * 0.12 + g.h / 270),
  mirror: (g, a) => {
    const { w, h } = g,
      // The fold slides from the right edge to the middle.
      x = Math.round(w * (1 - 0.5 * a))
    g.redraw((ctx, from) => {
      ctx.drawImage(from, 0, 0, x, h, 0, 0, x, h)
      ctx.translate(2 * x, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(from, 2 * x - w, 0, w - x, h, 2 * x - w, 0, w - x, h)
    })
  },
}
function covers(d: Doc, i: Item) {
  if (i.type !== 'video' && i.type !== 'image' && i.type !== 'adjust') return false
  if (Math.abs(i.rotation % 180) > 0.01) return false
  const w = (i.w * i.scale) / 2 + 1,
    h = (i.h * i.scale) / 2 + 1
  return i.x - w <= 0 && i.x + w >= d.width && i.y - h <= 0 && i.y + h >= d.height
}
function hideCut(g: Work, name: Transition, side: Side, k: number) {
  const { w, h } = g,
    fill = covers(g.d, g.i),
    out = side === 'out',
    e = k ** 3,
    // How fast the move is, for motion blur.
    rush = k * k,
    dir = out ? 1 : -1
  const [axis, way] = name.split('-')
  if (axis === 'whip') {
    const [x, y] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[way as 'left']
    const move = dir * e,
      blur = rush * 0.45
    // Blur the gaps between the samples first, then the whole move.
    const samples = 2 + Math.round(rush * 12)
    smear(g, fill, Math.max(2, Math.round(rush * 8)), (ctx, n) =>
      ctx.translate((x * w * blur * n) / samples, (y * h * blur * n) / samples),
    )
    return smear(g, fill, samples, (ctx, n) =>
      ctx.translate(x * w * (move + blur * n), y * h * (move + blur * n)),
    )
  }
  if (name === 'zoom-in' || name === 'zoom-out' || name === 'spin') {
    const forward = name !== 'zoom-out'
    return smear(g, fill, 2 + Math.round(rush * 12), (ctx, n) => {
      const spin = name === 'spin' ? dir * (e + rush * 0.12 * n) * Math.PI * 0.75 : 0
      const grow = name === 'spin' ? 0.35 * e : (out === forward ? 1.6 : -0.42) * (e + rush * 0.1 * n)
      ctx.translate(w / 2, h / 2)
      ctx.rotate(spin)
      ctx.scale(Math.max(0.36, 1 + grow), Math.max(0.36, 1 + grow))
      ctx.translate(-w / 2, -h / 2)
    })
  }
  if (name === 'stretch')
    return smear(g, false, 2 + Math.round(rush * 10), (ctx, n) => {
      ctx.translate(w / 2, h / 2)
      ctx.scale(1 + e * 5 + rush * n, 1 + e * 0.15)
      ctx.translate(-w / 2, -h / 2)
    })
  if (name === 'dip-black') return g.over(ease(k, 'smooth'), 'source-atop', '#000000')
  if (name === 'dip-white') return g.over(ease(k, 'smooth'), 'source-atop', '#ffffff')
  if (name === 'flash') {
    // Builds late and fades slowly, like a camera flash.
    const v = out ? k ** 5 : k ** 1.6
    g.over(v * 0.8, 'color-dodge', '#8a8a8a')
    return g.over(v, 'source-atop', '#ffffff')
  }
  if (name === 'light-leak') {
    leak(g, Math.min(1, k * 1.15), out ? k * 0.5 : 1 - k * 0.5)
    return g.over(k ** 4, 'source-atop', '#ffd9a8')
  }
  if (name === 'glitch') {
    tear(g, k, g.tick + (out ? 0 : 500))
    return channels(g, w * 0.035 * k * (g.tick % 2 ? 1 : -1))
  }
  if (name === 'pixelate') return blocks(g, k * k * h * 0.16)
  if (name === 'color-split') return channels(g, w * 0.09 * k * k, h * 0.02 * k * k)
}
/** Keep an adjustment's effects inside its own rectangle and mask. */
function confine(g: Work, m: DOMMatrix, paint: (ctx: Ctx, item: Item) => void) {
  const { i } = g,
    mask = split(i.strokes).mask
  if (covers(g.d, i) && !i.radius && !i.warp && !masked(i, mask)) return
  const part = layerAt(g.owner, 3)
  part.ctx.setTransform(m)
  paint(part.ctx, {
    ...i,
    id: i.id + ' edge',
    type: 'shape',
    shape: 'box',
    color: '#ffffff',
    fill: true,
    outline: 0,
    opacity: 1,
    blend: 'source-over',
    shadow: 0,
    effects: undefined,
    grade: undefined,
    windows: undefined,
    strokes: mask,
  })
  const { ctx } = g.main
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(part.c, 0, 0)
  reset(g.main)
}
/** Draws clips that need their finished picture changed. Others are left alone. */
export function composer(d: Doc, t: number): NonNullable<RenderOptions['compose']> {
  return (ctx, i, paint) => {
    const effects = i.looks?.filter((x) => x.amount > 0),
      cut = i.type === 'adjust' ? undefined : cutting(i, t)
    if (!effects?.length && !cut) return false
    if (i.opacity <= 0) return true
    const owner = ctx.canvas
    const g = new Work(owner, layerAt(owner, 0), layerAt(owner, 1), d, i, t)
    if (i.type === 'adjust') g.main.ctx.drawImage(owner, 0, 0)
    g.main.ctx.setTransform(ctx.getTransform())
    g.main.ctx.imageSmoothingQuality = ctx.imageSmoothingQuality
    // An adjustment's mask is applied once, by confine, after its effects.
    const open =
      i.type === 'adjust'
        ? { strokes: split(i.strokes).paint, maskSource: undefined, maskInverted: undefined }
        : {}
    paint(g.main.ctx, { ...i, ...open, blend: 'source-over', opacity: 1 })
    reset(g.main)
    for (const { type, amount } of effects || []) run[type](g, clamp(amount, 0, 1))
    if (i.type === 'adjust') confine(g, ctx.getTransform(), paint)
    if (cut) hideCut(g, cut.name, cut.side, cut.k)
    if (ownBlend(i.blend)) {
      apart(ctx, i.blend, (to) => {
        to.setTransform(1, 0, 0, 1, 0, 0)
        to.globalAlpha = i.opacity
        to.drawImage(g.main.c, 0, 0)
      })
      return true
    }
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = i.opacity
    ctx.globalCompositeOperation = i.blend as GlobalCompositeOperation
    ctx.drawImage(g.main.c, 0, 0)
    ctx.restore()
    return true
  }
}
