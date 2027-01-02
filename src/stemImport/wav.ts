// Read a WAV without the browser's decoder, which would change its sample rate
// and round it. Stems have to stay exact to add up to the song again.
export type Pcm = {
  rate: number
  bits: 16 | 24
  left: Int32Array
  right: Int32Array
  /** How much louder the original was. Above 1 only for files that go past full scale. */
  gain: number
}

/** The samples in a WAV, or nothing if it is a kind the browser should read instead. */
export function readWav(bytes: Uint8Array): Pcm | undefined {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 44 || !['RIFF', 'RF64', 'BW64'].includes(tag(0)) || tag(8) !== 'WAVE') return
  let format = 0,
    channels = 0,
    rate = 0,
    bits = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(at),
      size = v.getUint32(at + 4, true),
      body = at + 8
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      format = v.getUint16(body, true)
      channels = v.getUint16(body + 2, true)
      rate = v.getUint32(body + 4, true)
      bits = v.getUint16(body + 14, true)
      // The newer header keeps the real format a little further in.
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true)
    } else if (id === 'data') {
      const pcm = format === 1 && [16, 24, 32].includes(bits),
        float = format === 3 && bits === 32
      if ((!pcm && !float) || channels < 1 || channels > 2 || rate < 8000 || rate > 192000) return
      // A recording that was never closed properly has a length of zero, or too much.
      const end = size && body + size <= bytes.length ? body + size : bytes.length
      const frame = (channels * bits) / 8,
        count = Math.floor((end - body) / frame)
      const side = (n: number) => {
        const from = body + (n * bits) / 8
        if (float) return Float32Array.from({ length: count }, (_, i) => v.getFloat32(from + i * frame, true))
        const out = new Int32Array(count)
        for (let i = 0, p = from; i < count; i++, p += frame)
          out[i] =
            bits === 16
              ? v.getInt16(p, true)
              : bits === 24
                ? v.getUint16(p, true) | (v.getInt8(p + 2) << 16)
                : v.getInt32(p, true) >> 8
        return out
      }
      const a = side(0),
        b = channels === 2 ? side(1) : a
      if (a instanceof Int32Array && b instanceof Int32Array)
        return { rate, bits: bits === 16 ? 16 : 24, left: a, right: b, gain: 1 }
      let gain = 1
      for (const x of [a, b]) for (const s of x) if (Number.isFinite(s)) gain = Math.max(gain, Math.abs(s))
      const whole = (x: ArrayLike<number>) =>
        Int32Array.from(x, (s) => (Number.isFinite(s) ? Math.round((s / gain) * 8388607) : 0))
      return { rate, bits: 24, left: whole(a), right: whole(b), gain }
    }
    at = body + size + (size & 1)
  }
}
