import { type MatteBox, type MatteFrame, ObjectMatte, squeeze } from '../suite/objectMatte'
import { mediaSize, type Image } from '../suite/render'
import { fromSource } from '../suite/objects'
import { type Item, type MaskWindow, type WindowKey, clamp } from '../suite/model'
import { bounds, clean, enlarge, refine } from '../vision/shapes'
import { type Answer, type Prompt, side } from '../vision/types'
import type { Vision } from '../vision/vision'
import type { Reader } from './frames'
import { timeOf } from './speed'

export type Pick = NonNullable<MaskWindow['picks']>[number]
const longest = 480
export function gridOf(width: number, height: number) {
  const k = Math.min(1, longest / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}
type Grid = ReturnType<typeof gridOf>
/** A picture as the model wants it, and how bright it is where the outline is drawn. */
export async function study(picture: Image, { width, height }: Grid) {
  const { w, h } = mediaSize(picture)
  const small = new OffscreenCanvas(width, height),
    g = small.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(picture, 0, 0, width, height)
  const { data } = g.getImageData(0, 0, width, height)
  const light = new Float32Array(width * height)
  for (let k = 0; k < light.length; k++)
    light[k] = (data[4 * k] * 0.299 + data[4 * k + 1] * 0.587 + data[4 * k + 2] * 0.114) / 255
  const bitmap = await createImageBitmap(picture, 0, 0, w, h, {
    resizeWidth: 1024,
    resizeHeight: 1024,
    resizeQuality: 'high',
  })
  return { bitmap, light }
}
/** Turn an answer into a frame of a mask. */
export function frameOf(
  mask: Float32Array | undefined,
  light: Float32Array,
  grid: Grid,
  at: number,
): MatteFrame {
  const alpha = mask
    ? refine(clean(mask), light, grid.width, grid.height)
    : new Uint8Array(grid.width * grid.height)
  const box = (mask && bounds(alpha, grid.width, 100)) || null
  return { at, box, data: squeeze(alpha) }
}
/** What the model would have answered to get this frame. */
export function answerOf(matte: ObjectMatte, k: number) {
  const values = Float32Array.from(matte.frame(k), (a) => (a / 255 - 0.5) * 20)
  return enlarge(values, matte.width, matte.height, side, side)
}
export const at = (matte: ObjectMatte | undefined, t: number, near = 0.004) =>
  matte ? matte.times.findIndex((v) => Math.abs(v - t) < near) : -1
/** Put new frames into a mask, over the older ones in their range. */
export function joined(old: ObjectMatte | undefined, frames: MatteFrame[], grid: Grid, step: number) {
  const low = Math.min(...frames.map((f) => f.at)) - 0.004,
    high = Math.max(...frames.map((f) => f.at)) + 0.004
  const same = old && old.width === grid.width && old.height === grid.height
  const kept = same ? old.frames.filter((f) => f.at < low || f.at > high) : []
  return new ObjectMatte(grid.width, grid.height, step, [...kept, ...frames])
}
/** The path of the object as ordinary keys, for everything that can follow a mask. */
export function pathOf(i: Item, matte: ObjectMatte): WindowKey[] {
  const keys: WindowKey[] = []
  matte.frames.forEach(({ at, box }) => {
    if (!box) return
    const t = i.type === 'video' ? timeOf(i, at) - i.start : 0
    if (t < -0.05 || t > i.duration + 0.05) return
    const [a, b] = fromSource(i, matte, box[0], box[1]),
      [c, d] = fromSource(i, matte, box[2], box[3])
    const when = clamp(t, 0, i.duration)
    if (keys.length && when - keys.at(-1)!.at < 1e-4) return
    keys.push({
      at: when,
      x: clamp((a + c) / 2, -1, 2),
      y: clamp((b + d) / 2, -1, 2),
      w: clamp(c - a, 0.012, 2),
      h: clamp(d - b, 0.012, 2),
      angle: 0,
    })
  })
  return keys.slice(0, 4096)
}
/**
 * Clicks on a frame that already has an outline change that outline, so the
 * model also gets the box around it.
 */
export function promptFor(clicks: Pick['clicks'], box?: MatteBox | null): Prompt {
  if (!box) return { clicks }
  const b = box.slice() as MatteBox
  for (const { x, y, keep } of clicks)
    if (keep) {
      b[0] = Math.min(b[0], x - 0.01)
      b[1] = Math.min(b[1], y - 0.01)
      b[2] = Math.max(b[2], x + 0.01)
      b[3] = Math.max(b[3], y + 0.01)
    }
  return { clicks, box: b.map((v) => clamp(v, 0, 1)) as MatteBox }
}
/** Moments to look at from one place in the footage to another, not counting the first. */
export function moments(from: number, to: number, step: number, limit = 2000) {
  const length = Math.abs(to - from)
  if (length < step * 0.5) return []
  const n = Math.min(limit, Math.ceil(length / step - 0.01)),
    gap = Math.max(step, length / limit) * Math.sign(to - from)
  return Array.from({ length: n }, (_, k) => (k === n - 1 ? to : from + gap * (k + 1)))
}
export type Step = { frame: MatteFrame; view: HTMLCanvasElement }
/**
 * Follow an object from one moment of the footage through others, forward or
 * back. Places where someone clicked are shown to the model first.
 */
export async function* followObject(
  vision: Vision,
  reader: Reader,
  matte: ObjectMatte,
  picks: Pick[],
  from: number,
  times: number[],
  signal: AbortSignal,
): AsyncGenerator<Step> {
  const grid = { width: matte.width, height: matte.height }
  await vision.restart()
  const known = picks
    .filter((p) => at(matte, p.at) >= 0 && Math.abs(p.at - from) > 0.004)
    .sort((a, b) => Math.abs(b.at - from) - Math.abs(a.at - from))
    .slice(-2)
  const start: Pick = picks.find((p) => Math.abs(p.at - from) <= 0.004) || { at: from, clicks: [] }
  for (const p of [...known, start]) {
    const k = at(matte, p.at)
    const box = matte.boxes[k]
    if (!box) continue
    for await (const { picture } of reader.whole([p.at])) {
      const { bitmap } = await study(picture, grid)
      const look = await vision.look(bitmap)
      signal.throwIfAborted()
      const prompt = p.clicks.length || p.box ? { clicks: p.clicks, box: p.box } : { clicks: [], box }
      await vision.begin(look, p.at, prompt, answerOf(matte, k))
      await vision.forget(look)
    }
  }
  async function next(at: number, bitmap: ImageBitmap, light: Float32Array) {
    const { mask, visible } = await vision.follow(bitmap, at)
    signal.throwIfAborted()
    return frameOf(visible ? mask : undefined, light, grid, at)
  }
  let last = from
  if (!times.length) return
  if (times[0] > from) {
    for await (const { picture, at, view } of reader.whole(times)) {
      signal.throwIfAborted()
      if (at <= last + 1e-4) continue
      last = at
      const { bitmap, light } = await study(picture, grid)
      const shown = view()
      yield { frame: await next(at, bitmap, light), view: shown }
    }
    return
  }
  // Video can only be read forward, so go back a few pictures at a time.
  for (let k = 0; k < times.length; k += 8) {
    const group: { at: number; bitmap: ImageBitmap; light: Float32Array; view: HTMLCanvasElement }[] = []
    try {
      for await (const { picture, at, view } of reader.whole(times.slice(k, k + 8).reverse())) {
        signal.throwIfAborted()
        if (at >= last - 1e-4 || at <= (group.at(-1)?.at ?? -1) + 1e-4) continue
        group.push({ at, view: view(), ...(await study(picture, grid)) })
      }
      while (group.length) {
        const { at, bitmap, light, view } = group.pop()!
        last = at
        yield { frame: await next(at, bitmap, light), view }
      }
    } finally {
      for (const g of group) g.bitmap.close()
    }
  }
}
export type { Answer }
