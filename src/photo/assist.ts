import { pixelsOf as madeOf } from '../suite/paper'
import { type Doc, type Item, clamp } from '../suite/model'
import { type Box } from '../suite/geometry'
import { canvas, draw, sourceItem } from '../suite/media'
import { type Workbench } from '../suite/workbench'
import { Vision } from '../vision/vision'
import { side, type Answer, type Prompt } from '../vision/types'
import { area as share, bounds, clean, refine as fitEdges } from '../vision/shapes'
import { surroundings, type Raster } from '../vision/fill'
import { type Note, work } from '../vision/picture'
import { asSource, cropDoc } from './operations'
import { type Area, alphaPlane, fromAlpha, raster, selectedArea, stamp } from './pixels'
import { expandAlpha } from './matte'

/** Says what is happening while a network works. */
export type Words = (note: Note) => void

/**
 * Run something slow with a Cancel button. Nothing changes until it is done,
 * so stopping always leaves the picture as it was.
 */
export async function patiently<T>(
  w: Workbench,
  doing: string,
  run: (say: Words, signal: AbortSignal) => Promise<T>,
) {
  // One at a time: a second press of the shortcut must not start the same work again.
  if (w.abort) return undefined
  const control = (w.abort = new AbortController())
  const say: Words = (note) => {
    if (control.signal.aborted) return
    if ('loading' in note)
      w.s.setBusy('Getting ready, only needed once… ' + Math.round(note.loading * 100) + '%')
    else w.s.setBusy(doing + '…' + (note.working > 0.05 ? ' ' + Math.round(note.working * 100) + '%' : ''))
  }
  try {
    return await w.s.task(doing + '…', async () => {
      try {
        return await run(say, control.signal)
      } catch (e) {
        if (control.signal.aborted) return undefined
        throw e
      }
    })
  } finally {
    if (w.abort === control) w.abort = undefined
  }
}

const fitted = (width: number, height: number, most: number) => {
  const k = Math.min(1, Math.sqrt(most / (width * height)))
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))] as const
}
const pixelsOf = (c: HTMLCanvasElement): Raster => {
  const { data } = draw(c, true).getImageData(0, 0, c.width, c.height)
  return { width: c.width, height: c.height, data }
}
function scaled(c: HTMLCanvasElement, width: number, height: number) {
  if (c.width === width && c.height === height) return c
  const out = canvas(width, height),
    ctx = draw(out, true)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(c, 0, 0, width, height)
  return out
}
/** What the tools look at: everything visible, or the selected layer alone. */
async function look(w: Workbench, d: Doc, layer: Item | undefined, most: number) {
  await w.media.ready(d)
  const [width, height] = fitted(d.width, d.height, most)
  return raster(d, w, layer, !layer, width, height)
}
function whole(d: Doc, mask: Uint8Array, width: number, height: number) {
  const size = stamp(d)
  return scaled(fromAlpha(width, height, mask), size.width, size.height)
}

/** The person, animal or thing the picture is about. */
export async function findSubject(w: Workbench, layer: Item | undefined, say: Words, signal: AbortSignal) {
  const d = w.d
  const picture = pixelsOf(await look(w, d, layer, 4e6))
  const { width, height } = picture
  const seen = layer && picture.data.filter((_, i) => i % 4 === 3)
  const mask = (await work({ do: 'subject', picture }, say, signal)) as Uint8Array
  // Empty parts of a layer can't be the subject.
  if (seen) for (let i = 0; i < mask.length; i++) mask[i] = Math.min(mask[i], seen[i])
  let sum = 0
  for (const v of mask) sum += v
  if (sum < 255 * mask.length * 0.0005)
    throw Error('No clear subject stood out. Try Object selection and click what you want.')
  return whole(d, mask, width, height)
}

/** How far from the selection's edge to look for hair, unless a wider edge was asked for. */
export const hairReach = (a: Area, width: number) =>
  clamp(Math.max(width, Math.min(a.box.w, a.box.h) * 0.035), 6, 128)

export async function refineHair(
  w: Workbench,
  a: Area,
  radius: number,
  layer: Item | undefined,
  say: Words,
  signal: AbortSignal,
  loose?: HTMLCanvasElement,
) {
  const d = w.d
  const c = await look(w, d, layer, 6e6)
  const { width, height } = c
  const plane = (m: HTMLCanvasElement) => alphaPlane(scaled(m, width, height))
  const mask = (await work(
    {
      do: 'edges',
      picture: pixelsOf(c),
      mask: plane(a.mask),
      radius: (radius * width) / d.width,
      loose: loose && plane(loose),
    },
    say,
    signal,
  )) as Uint8Array
  if (w.d !== d) throw Error('The project changed. Please try that again.')
  const next = selectedArea(d, whole(d, mask, width, height))
  return next && { ...next, fine: true }
}

/** Take the old background's color out of the soft edges of a cutout. */
export async function ownColor(
  w: Workbench,
  d: Doc,
  a: Area,
  cut: HTMLCanvasElement,
  layer: Item | undefined,
  signal?: AbortSignal,
) {
  const full = raster(d, w, layer, !layer, d.width, d.height)
  const c = canvas(cut.width, cut.height),
    ctx = draw(c, true)
  ctx.drawImage(full, -a.box.x, -a.box.y)
  const { data, width, height } = pixelsOf(c)
  const result = (await work(
    { do: 'colors', picture: { width, height, data }, mask: alphaPlane(cut) },
    () => {},
    signal,
  )) as Uint8ClampedArray<ArrayBuffer>
  draw(cut, true).putImageData(madeOf(result, width, height), 0, 0)
}

/** Fade the outer rim of a patch into the picture around it. */
function softRim(hole: Uint8Array, wanted: Uint8Array, w: number, h: number, rim: number) {
  const inner = canvas(w, h)
  const ctx = draw(inner, true)
  ctx.filter = 'blur(' + rim / 2 + 'px)'
  ctx.drawImage(fromAlpha(w, h, expandAlpha(hole, w, h, -rim)), 0, 0)
  const soft = alphaPlane(inner)
  return hole.map((v, i) => (wanted[i] ? 255 : v ? soft[i] : 0))
}

/** Replace what is selected with what was probably behind it. */
export async function fillGap(w: Workbench, d: Doc, a: Area, say: Words, signal?: AbortSignal) {
  const full = raster(d, w, undefined, true, d.width, d.height)
  // Reach past the edge a little. A rim left behind gives the object away.
  const grow = Math.round(clamp(Math.max(a.box.w, a.box.h) * 0.012 + 3, 4, 32))
  const x0 = Math.max(0, a.box.x - grow),
    y0 = Math.max(0, a.box.y - grow)
  const hole: Box = {
    x: x0,
    y: y0,
    w: Math.min(d.width, a.box.x + a.box.w + grow) - x0,
    h: Math.min(d.height, a.box.y + a.box.h + grow) - y0,
  }
  const near = surroundings(hole, d.width, d.height)
  const [width, height] = fitted(near.w, near.h, 6e6)
  const k = width / near.w
  const cut = (from: HTMLCanvasElement, fw: number, fh: number) => {
    const c = canvas(width, height),
      ctx = draw(c, true)
    ctx.imageSmoothingQuality = 'high'
    ctx.scale(width / near.w, height / near.h)
    ctx.drawImage(from, -near.x, -near.y, fw, fh)
    return c
  }
  const wanted = alphaPlane(cut(a.mask, d.width, d.height)).map((v) => (v > 8 ? 255 : 0))
  const r = Math.max(2, Math.round(grow * k))
  const mask = expandAlpha(wanted, width, height, r)
  const data = (await work(
    { do: 'fill', picture: pixelsOf(cut(full, d.width, d.height)), mask },
    say,
    signal,
  )) as Uint8ClampedArray<ArrayBuffer>
  const rim = softRim(mask, wanted, width, height, Math.max(1, r >> 1))
  for (let i = 0; i < rim.length; i++) data[i * 4 + 3] = rim[i]
  const made = canvas(width, height)
  draw(made, true).putImageData(madeOf(data, width, height), 0, 0)
  // Keep only the patch itself, at the size of the picture.
  const c = canvas(hole.w, hole.h),
    ctx = draw(c, true)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(made, near.x - hole.x, near.y - hole.y, near.w, near.h)
  return { c, x: hole.x + hole.w / 2, y: hole.y + hole.h / 2 }
}

export const beyond = (d: Pick<Doc, 'width' | 'height'>, b: Box) =>
  b.x < -0.5 || b.y < -0.5 || b.x + b.w > d.width + 0.5 || b.y + b.h > d.height + 0.5

/** Make the canvas larger and continue the picture into the new space. */
export async function extendPicture(w: Workbench, box: Box, say: Words, signal: AbortSignal) {
  const d = w.d
  await w.media.ready(d)
  const next = cropDoc(d, box)
  const x = -Math.round(box.x),
    y = -Math.round(box.y)
  const [width, height] = fitted(next.width, next.height, 6e6)
  const c = canvas(width, height),
    ctx = draw(c, true)
  ctx.imageSmoothingQuality = 'high'
  ctx.scale(width / next.width, height / next.height)
  ctx.drawImage(w.paint.render(d), x, y, d.width, d.height)
  // Tuck the new part slightly under the old edge, where scaling has softened it.
  const tuck = Math.max(2, Math.ceil((2 * next.width) / width))
  const left = x + tuck,
    top = y + tuck,
    right = x + d.width - tuck,
    bottom = y + d.height - tuck
  const mask = new Uint8Array(width * height).fill(255)
  for (let v = 0; v < height; v++)
    for (let u = 0; u < width; u++) {
      const px = ((u + 0.5) * next.width) / width,
        py = ((v + 0.5) * next.height) / height
      // Only sides that really grew have an edge to cover.
      const inside =
        (x <= 0 || px > left) &&
        (y <= 0 || py > top) &&
        (x + d.width >= next.width || px < right) &&
        (y + d.height >= next.height || py < bottom)
      if (inside) mask[v * width + u] = 0
    }
  const data = (await work(
    { do: 'fill', picture: pixelsOf(c), mask },
    say,
    signal,
  )) as Uint8ClampedArray<ArrayBuffer>
  const made = canvas(width, height)
  draw(made, true).putImageData(madeOf(data, width, height), 0, 0)
  const source = await asSource(w, made, 'Extended edges')
  signal.throwIfAborted()
  if (w.d !== d) throw Error('The project changed. Please try that again.')
  const layer = sourceItem(source, next, {
    name: 'Extended edges',
    x: next.width / 2,
    y: next.height / 2,
    w: next.width,
    h: next.height,
  })
  w.s.edit({ ...next, sources: [...next.sources, source], items: [...next.items, layer] }, 'Extend picture')
  w.s.select(layer.id)
}

/** Remembers the picture between clicks, so only the first one has to wait. */
export class ObjectFinder {
  private vision?: Promise<Vision>
  private known?: { d: Doc; layer?: Item; look: number }
  private timer = 0
  async find(w: Workbench, layer: Item | undefined, prompt: Prompt, say: Words, signal: AbortSignal) {
    clearTimeout(this.timer)
    const d = w.d
    this.vision ??= Vision.open({ progress: (loading) => say({ loading }), signal })
    try {
      const vision = await this.vision
      say({ working: 0 })
      if (this.known?.d !== d || this.known.layer !== layer) {
        const c = await look(w, d, layer, 4e6)
        this.known = { d, layer, look: await vision.look(await createImageBitmap(c)) }
      }
      signal.throwIfAborted()
      const seen = this.known.look
      const first = await vision.pick(seen, prompt)
      let answers = first
      if (first.length > 1) {
        // A click alone gives patchy outlines. Asking again with a box around each answer fills them in.
        answers = []
        for (const { mask } of first) {
          const box = bounds(clean(mask, side), side)
          if (box) answers.push((await vision.pick(seen, { ...prompt, box }))[0])
        }
      }
      signal.throwIfAborted()
      return answers.filter((a) => share(a.mask) > 0).sort((a, b) => share(a.mask) - share(b.mask))
    } catch (e) {
      this.close()
      throw e
    } finally {
      this.timer = window.setTimeout(() => this.close(), 120000)
    }
  }
  close() {
    clearTimeout(this.timer)
    void this.vision?.then((v) => v.close()).catch(() => {})
    this.vision = this.known = undefined
  }
}
/** The whole thing is usually meant, unless the model is unsure that there is one. */
export function likely(answers: Answer[]) {
  const whole = answers.findLastIndex((a) => a.score >= 0.6 && share(a.mask) < 0.95)
  return whole >= 0 ? whole : answers.reduce((best, a, i) => (a.score > answers[best].score ? i : best), 0)
}
export async function outlineOf(w: Workbench, layer: Item | undefined, answer: Answer) {
  const d = w.d
  const { width, height, data } = pixelsOf(await look(w, d, layer, 2e6))
  const light = new Float32Array(width * height)
  for (let i = 0; i < light.length; i++)
    light[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255
  return whole(d, fitEdges(clean(answer.mask, side), light, width, height), width, height)
}
