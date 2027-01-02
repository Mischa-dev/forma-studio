// A small FLAC writer for 16-bit and 24-bit stereo. Four parts of a song as WAV would
// fill most of a project file. FLAC loses nothing and every browser plays it.
const block = 4096

class Bits {
  bytes = new Uint8Array(1 << 16)
  length = 0
  private hold = 0
  private count = 0
  write(value: number, bits: number) {
    while (bits > 0) {
      const take = Math.min(8 - this.count, bits)
      this.hold = (this.hold << take) | ((value >>> (bits - take)) & ((1 << take) - 1))
      this.count += take
      bits -= take
      if (this.count === 8) this.byte()
    }
  }
  private byte() {
    if (this.length === this.bytes.length) {
      const next = new Uint8Array(this.length * 2)
      next.set(this.bytes)
      this.bytes = next
    }
    this.bytes[this.length++] = this.hold
    this.hold = this.count = 0
  }
  zeros(n: number) {
    for (; n > 24; n -= 24) this.write(0, 24)
    this.write(0, n)
  }
  align() {
    if (this.count) this.write(0, 8 - this.count)
  }
}
const table = (bits: number, poly: number) =>
  Uint16Array.from({ length: 256 }, (_, n) => {
    let c = n << (bits - 8)
    for (let i = 0; i < 8; i++) c = c & (1 << (bits - 1)) ? (c << 1) ^ poly : c << 1
    return c & ((1 << bits) - 1)
  })
const table8 = table(8, 0x07),
  table16 = table(16, 0x8005)
function crc8(b: Uint8Array, from: number, to: number) {
  let c = 0
  for (let i = from; i < to; i++) c = table8[c ^ b[i]]
  return c
}
function crc16(b: Uint8Array, from: number, to: number) {
  let c = 0
  for (let i = from; i < to; i++) c = ((c << 8) & 0xffff) ^ table16[(c >> 8) ^ b[i]]
  return c
}

type Plan = { order: number; residual: Int32Array; bits: number }
/** Guess each sample from the ones before it, five ways, and keep the closest guess. */
function plan(x: Int32Array): Plan {
  let current = x,
    best: Plan = { order: 0, residual: x, bits: Infinity }
  for (let order = 0; order <= 4; order++) {
    if (order) {
      const next = new Int32Array(x.length)
      for (let i = order; i < x.length; i++) next[i] = current[i] - current[i - 1]
      current = next
    }
    let sum = 0
    for (let i = 4; i < x.length; i++) sum += Math.abs(current[i])
    const mean = sum / Math.max(1, x.length - 4)
    const bits = x.length * Math.log2(1 + 2.7 * mean)
    if (bits < best.bits) best = { order, residual: current, bits }
    if (x.length <= 5) break
  }
  return best
}
const fold = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n)
function parameter(r: Int32Array, from: number, to: number, most: number) {
  let sum = 0
  for (let i = from; i < to; i++) sum += fold(r[i])
  const count = to - from
  let best = 0,
    cost = Infinity
  for (let k = 0; k <= most; k++) {
    // Close enough to the exact size, without a second pass over the block.
    const size = count * (k + 1) + sum / 2 ** k - (k ? count / 2 : 0)
    if (size < cost) {
      cost = size
      best = k
    }
  }
  return best
}
function subframe(out: Bits, x: Int32Array, depth: number, { order, residual }: Plan) {
  if (x.every((v) => v === x[0])) {
    out.write(0, 8)
    out.write(x[0], depth)
    return
  }
  out.write((8 | order) << 1, 8)
  for (let i = 0; i < order; i++) out.write(x[i], depth)
  // Sixteen sections, each coded to suit how loud it is.
  const split = x.length === block ? 4 : 0,
    part = x.length >> split
  // Loud 24-bit sound needs the coding that allows longer steps.
  const long = depth > 17
  out.write(long ? 1 : 0, 2)
  out.write(split, 4)
  for (let p = 0; p < 1 << split; p++) {
    const from = p ? p * part : order,
      to = (p + 1) * part
    const k = parameter(residual, from, to, long ? 30 : 14)
    out.write(k, long ? 5 : 4)
    for (let i = from; i < to; i++) {
      const n = fold(residual[i])
      out.zeros(Math.floor(n / 2 ** k))
      out.write(1, 1)
      out.write(n & (2 ** k - 1), k)
    }
  }
}

export function encodeFlac(
  left: Int16Array | Int32Array,
  right: Int16Array | Int32Array,
  rate: number,
  bits: 16 | 24 = 16,
): Uint8Array<ArrayBuffer> {
  const out = new Bits()
  for (const c of 'fLaC') out.write(c.charCodeAt(0), 8)
  out.write(0x80, 8)
  out.write(34, 24)
  out.write(block, 16)
  out.write(block, 16)
  out.write(0, 24)
  out.write(0, 24)
  out.write(rate, 20)
  out.write(1, 3)
  out.write(bits - 1, 5)
  out.write(Math.floor(left.length / 2 ** 32), 4)
  out.write(left.length >>> 0, 32)
  for (let i = 0; i < 4; i++) out.write(0, 32)
  for (let n = 0; n * block < left.length; n++) {
    const from = n * block
    const l = Int32Array.from(left.subarray(from, from + block)),
      r = Int32Array.from(right.subarray(from, from + block))
    const side = l.map((v, i) => v - r[i]),
      mid = l.map((v, i) => (v + r[i]) >> 1)
    const pl = plan(l),
      pr = plan(r),
      ps = plan(side),
      pm = plan(mid)
    const middle = pm.bits + ps.bits < pl.bits + pr.bits
    const start = out.length
    out.write(0xfff8, 16)
    out.write(l.length === block ? 12 : 7, 4)
    out.write(0, 4) // the rate is in the file header
    out.write(middle ? 10 : 1, 4)
    out.write(bits === 24 ? 12 : 8, 4)
    // The frame number, written the way UTF-8 writes a letter.
    if (n < 0x80) out.write(n, 8)
    else if (n < 0x800) out.write(0xc080 | ((n >> 6) << 8) | (n & 63), 16)
    else out.write(0xe08080 | ((n >> 12) << 16) | (((n >> 6) & 63) << 8) | (n & 63), 24)
    if (l.length !== block) out.write(l.length - 1, 16)
    out.write(crc8(out.bytes, start, out.length), 8)
    if (middle) {
      subframe(out, mid, bits, pm)
      subframe(out, side, bits + 1, ps)
    } else {
      subframe(out, l, bits, pl)
      subframe(out, r, bits, pr)
    }
    out.align()
    out.write(crc16(out.bytes, start, out.length), 16)
  }
  return out.bytes.slice(0, out.length)
}
