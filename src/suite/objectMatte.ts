import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { z } from 'zod'

// The outline of an object at many moments of a movie, found by Forma and
// kept as one file. Each frame is a small soft mask over the whole picture.
export const matteMime = 'application/x-forma-matte'
export type MatteBox = [number, number, number, number]
export type MatteFrame = {
  /** Seconds into the footage. */
  at: number
  /** Left, top, right and bottom from 0 to 1, or null while the object is hidden. */
  box: MatteBox | null
  /** Width × height values from 0 to 255, compressed with `squeeze`. */
  data: Uint8Array
}
export const squeeze = (alpha: Uint8Array) => deflateSync(alpha, { level: 6 })
const mark = 'FMATTE1\n'
const unit = z.number().min(0).max(1)
const headSchema = z.object({
  width: z.int().min(1).max(2048),
  height: z.int().min(1).max(2048),
  /** How long the footage shows each of its pictures. */
  step: z.number().min(0).max(1),
  frames: z
    .array(
      z.object({
        at: z.number().min(0).max(86400),
        box: z.tuple([unit, unit, unit, unit]).nullable(),
        size: z.int().min(0),
      }),
    )
    .min(1)
    .max(8192),
})
const smooth = (v: number, k: number) => {
  const x = (v / 255 - 0.5) * k + 0.5
  return x < 0 ? 0 : x > 1 ? 1 : x
}
/** Average over a square, for moving an edge in or out. */
function soften(from: Uint8Array, w: number, h: number, r: number) {
  const mid = new Float32Array(from.length),
    out = new Float32Array(from.length)
  const span = 2 * r + 1
  for (let y = 0; y < h; y++) {
    const s = y * w
    let sum = 0
    for (let k = -r; k <= r; k++) sum += from[s + Math.min(w - 1, Math.max(0, k))]
    for (let x = 0; x < w; x++) {
      mid[s + x] = sum / span
      sum += from[s + Math.min(w - 1, x + r + 1)] - from[s + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let k = -r; k <= r; k++) sum += mid[Math.min(h - 1, Math.max(0, k)) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / span
      sum += mid[Math.min(h - 1, y + r + 1) * w + x] - mid[Math.max(0, y - r) * w + x]
    }
  }
  return out
}
type Field = Uint8Array | Float32Array
export class ObjectMatte {
  readonly times: number[]
  readonly boxes: (MatteBox | null)[]
  readonly frames: readonly MatteFrame[]
  private open = new Map<number, Uint8Array>()
  private last?: { key: string; out: Uint8ClampedArray }
  constructor(
    readonly width: number,
    readonly height: number,
    readonly step: number,
    frames: readonly MatteFrame[],
  ) {
    this.frames = frames.slice().sort((a, b) => a.at - b.at)
    this.times = this.frames.map((f) => f.at)
    this.boxes = this.frames.map((f) => f.box)
  }
  pack() {
    const { width, height, step, frames } = this
    const rows = frames.map(({ at, box, data }) => ({ at, box, size: data.length }))
    const head = strToU8(JSON.stringify({ width, height, step, frames: rows }))
    const size = new Uint8Array(4)
    new DataView(size.buffer).setUint32(0, head.length, true)
    return new Blob([strToU8(mark), size, head, ...frames.map((f) => f.data)] as Uint8Array<ArrayBuffer>[], {
      type: matteMime,
    })
  }
  static open(file: Uint8Array) {
    const broken = () =>
      Error('An object mask is damaged. Open Masks & tracking and follow the object again.')
    if (file.length < 12 || strFromU8(file.subarray(0, 8)) !== mark) throw broken()
    const length = new DataView(file.buffer, file.byteOffset).getUint32(8, true)
    let head: z.infer<typeof headSchema>
    try {
      head = headSchema.parse(JSON.parse(strFromU8(file.subarray(12, 12 + length))))
    } catch {
      throw broken()
    }
    let start = 12 + length
    const frames = head.frames.map(({ at, box, size }) => {
      const data = file.subarray(start, start + size)
      start += size
      return { at, box, data }
    })
    if (start > file.length) throw broken()
    return new ObjectMatte(head.width, head.height, head.step, frames)
  }
  static async read(blob: Blob) {
    return ObjectMatte.open(new Uint8Array(await blob.arrayBuffer()))
  }
  frame(k: number) {
    const known = this.open.get(k)
    if (known) return known
    const size = this.width * this.height
    const data = inflateSync(this.frames[k].data, { out: new Uint8Array(size) })
    this.open.set(k, data)
    for (const old of this.open.keys()) if (this.open.size > 4) this.open.delete(old)
    return data
  }
  /** The frames on either side of a moment, and how far it is between them. */
  around(t: number): [number, number, number] {
    // The footage shows one picture for a whole step, so the mask stays with it.
    if (this.step) t = this.times[0] + Math.floor((t - this.times[0]) / this.step + 0.05) * this.step
    let a = 0,
      b = this.times.length - 1
    if (t <= this.times[a]) return [a, a, 0]
    if (t >= this.times[b]) return [b, b, 0]
    while (b - a > 1) {
      const m = (a + b) >> 1
      if (this.times[m] <= t) a = m
      else b = m
    }
    const f = (t - this.times[a]) / Math.max(1e-9, this.times[b] - this.times[a])
    return f < 0.02 ? [a, a, 0] : f > 0.98 ? [b, b, 0] : [a, b, f]
  }
  /** Whether the object was followed at this moment of the footage. */
  covers(t: number, spare = 0.12) {
    return t >= this.times[0] - spare && t <= this.times.at(-1)! + spare
  }
  boxAt(t: number): MatteBox | null {
    const [a, b, f] = this.around(t),
      A = this.boxes[a],
      B = this.boxes[b]
    if (!A || !B) return f < 0.5 ? A : B
    return A.map((v, k) => v + (B[k] - v) * f) as MatteBox
  }
  /**
   * How much of each pixel belongs to the object, from 0 to 255, at any size.
   * Between two frames the outlines move toward each other, so that a mask
   * found a few times a second still follows smoothly. `edge` runs from -1,
   * which pulls the outline in, to 1.
   */
  sample(t: number, W: number, H: number, edge = 0) {
    const [a, b, f] = this.around(t)
    const key = [a, b, f, this.covers(t), W, H, edge].join()
    if (this.last?.key === key) return this.last.out
    const out = new Uint8ClampedArray(W * H)
    this.last = { key, out }
    if (!this.covers(t)) return out
    const { width: w, height: h } = this,
      A = this.boxes[a],
      B = this.boxes[b]
    const box = this.boxAt(t)
    if (!box) return out
    const r = Math.round((Math.abs(edge) * Math.max(w, h)) / 90)
    const field = (k: number): Field => (r ? soften(this.frame(k), w, h, r) : this.frame(k))
    // A wide average puts the outline where the threshold is, further in or out.
    const shift = r ? edge * 0.42 * 255 : 0
    const between = f > 0 && A && B
    const first = field(between ? a : f < 0.5 ? a : b),
      second = between ? field(b) : undefined
    // How to look up each frame for a place in the picture now.
    const map = (from: MatteBox | null) => {
      if (!between || !from) return [1, 0, 1, 0]
      const sx = (from[2] - from[0]) / Math.max(1e-4, box[2] - box[0]),
        sy = (from[3] - from[1]) / Math.max(1e-4, box[3] - box[1])
      // An object leaving the picture changes its box without changing size.
      const x = sx > 0.75 && sx < 1.33 ? sx : 1,
        y = sy > 0.75 && sy < 1.33 ? sy : 1
      return [
        x,
        (from[0] + from[2]) / 2 - (x * (box[0] + box[2])) / 2,
        y,
        (from[1] + from[3]) / 2 - (y * (box[1] + box[3])) / 2,
      ]
    }
    const m = map(A),
      n = map(B)
    const read = (data: Field, u: number, v: number) => {
      const x = u * w - 0.5,
        y = v * h - 0.5
      const x0 = Math.floor(x),
        y0 = Math.floor(y),
        p = x - x0,
        q = y - y0
      const l = x0 < 0 ? 0 : x0 > w - 1 ? w - 1 : x0,
        g = x0 + 1 < 0 ? 0 : x0 + 1 > w - 1 ? w - 1 : x0 + 1,
        i = (y0 < 0 ? 0 : y0 > h - 1 ? h - 1 : y0) * w,
        j = (y0 + 1 < 0 ? 0 : y0 + 1 > h - 1 ? h - 1 : y0 + 1) * w
      const top = data[i + l] + (data[i + g] - data[i + l]) * p,
        low = data[j + l] + (data[j + g] - data[j + l]) * p
      return top + (low - top) * q
    }
    // Enlarging blurs an edge. Sharpen it again by as much.
    const k = Math.max(1, Math.min(4, (W / w) * 0.9)) * (r ? 3 : 1)
    const spare = 0.03 + r / Math.min(w, h)
    const x0 = Math.max(0, Math.floor((box[0] - spare) * W)),
      x1 = Math.min(W, Math.ceil((box[2] + spare) * W)),
      y0 = Math.max(0, Math.floor((box[1] - spare) * H)),
      y1 = Math.min(H, Math.ceil((box[3] + spare) * H))
    for (let y = y0; y < y1; y++) {
      const v = (y + 0.5) / H
      for (let x = x0; x < x1; x++) {
        const u = (x + 0.5) / W
        let value = read(first, u * m[0] + m[1], v * m[2] + m[3])
        if (second) value += (read(second, u * n[0] + n[1], v * n[2] + n[3]) - value) * f
        out[y * W + x] = 255 * smooth(value + shift, k)
      }
    }
    return out
  }
}
