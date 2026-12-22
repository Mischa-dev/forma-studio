/** A complex Fourier transform for one power-of-two size, in place. */
export class FFT {
  private cos: Float64Array
  private sin: Float64Array
  private order: Uint32Array
  constructor(readonly size: number) {
    const bits = Math.log2(size)
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size))
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size))
    this.order = new Uint32Array(size)
    for (let i = 0; i < size; i++) this.order[i] = (this.order[i >> 1] >> 1) | ((i & 1) << (bits - 1))
  }
  run(re: Float64Array, im: Float64Array) {
    const { size, cos, sin, order } = this
    for (let i = 0; i < size; i++) {
      const j = order[i]
      if (j <= i) continue
      let x = re[i]
      re[i] = re[j]
      re[j] = x
      x = im[i]
      im[i] = im[j]
      im[j] = x
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half)
      for (let start = 0; start < size; start += 2 * half)
        for (let k = 0; k < half; k++) {
          const a = start + k,
            b = a + half,
            c = cos[k * step],
            s = sin[k * step]
          const x = re[b] * c - im[b] * s,
            y = re[b] * s + im[b] * c
          re[b] = re[a] - x
          im[b] = im[a] - y
          re[a] += x
          im[a] += y
        }
    }
  }
}
