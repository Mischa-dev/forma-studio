// Compares two WAV files, to show whether a song still plays exactly as its stems did.
export function pcm(bytes) {
  const b = Buffer.from(bytes)
  let at = 12,
    format = 0,
    bits = 0,
    rate = 0,
    channels = 0
  while (b.toString('ascii', at, at + 4) !== 'data') {
    if (b.toString('ascii', at, at + 4) === 'fmt ') {
      format = b.readUInt16LE(at + 8)
      channels = b.readUInt16LE(at + 10)
      rate = b.readUInt32LE(at + 12)
      bits = b.readUInt16LE(at + 22)
    }
    at += 8 + b.readUInt32LE(at + 4)
  }
  at += 8
  const step = (bits / 8) * channels
  const side = (c) =>
    Float64Array.from({ length: Math.floor((b.length - at) / step) }, (_, i) => {
      const k = at + i * step + (c * bits) / 8
      return format === 3 ? b.readFloatLE(k) : b.readIntLE(k, bits / 8) / 2 ** (bits - 1)
    })
  return { rate, sides: [side(0), side(1)] }
}
const power = (x) => x.reduce((n, v) => n + v * v, 0) / x.length
/** How much `b` differs from `a`, in dB below `a`, after moving it `shift` samples. */
export function difference(a, b, shift = 0) {
  let worst = -Infinity
  for (const c of [0, 1]) {
    const x = a.sides[c],
      n = Math.min(x.length, b.sides[c].length) - Math.abs(shift) - 4000
    const d = new Float64Array(n).map((_, i) => x[i + 2000] - b.sides[c][i + 2000 + shift])
    worst = Math.max(worst, 10 * Math.log10((power(d) + 1e-20) / power(x.subarray(2000, 2000 + n))))
  }
  return worst
}
/** The number of samples `b` is late, within `reach`, and its level compared to `a`. */
export function offset(a, b, reach) {
  const x = a.sides[0],
    y = b.sides[0],
    n = Math.min(x.length, y.length, a.rate * 12) - reach
  let best = 0,
    most = -Infinity
  for (let s = -reach; s <= reach; s++) {
    let v = 0
    for (let i = reach; i < n; i += 1) v += x[i] * y[i + s]
    if (v > most) {
      most = v
      best = s
    }
  }
  return { late: best, level: 10 * Math.log10(power(y) / power(x)) }
}
