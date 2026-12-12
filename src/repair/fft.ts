export class Transform {
  readonly real: Float64Array
  readonly imag: Float64Array
  readonly hann: Float64Array
  readonly power: Float64Array
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly mirror: Uint16Array
  constructor(readonly size = 2048) {
    if (size < 2 || size > 1 << 15 || size & (size - 1)) throw Error('Use an FFT size from 2 to 32,768.')
    this.real = new Float64Array(size)
    this.imag = new Float64Array(size)
    this.hann = Float64Array.from({ length: size }, (_, k) => 0.5 - 0.5 * Math.cos((k * 2 * Math.PI) / size))
    this.power = new Float64Array(size / 2 + 1)
    this.cos = Float64Array.from({ length: size / 2 }, (_, k) => Math.cos((k * 2 * Math.PI) / size))
    this.sin = Float64Array.from({ length: size / 2 }, (_, k) => Math.sin((k * 2 * Math.PI) / size))
    this.mirror = new Uint16Array(size)
    for (let i = 1; i < size; i++) this.mirror[i] = (this.mirror[i >> 1] >> 1) | (i & 1 ? size >> 1 : 0)
  }
  fft(inverse = false) {
    const { real: a, imag: b, cos, sin, mirror, size: n } = this
    for (let k = 0; k < n; k++) {
      const j = mirror[k]
      if (j > k) {
        let x = a[j]
        a[j] = a[k]
        a[k] = x
        x = b[j]
        b[j] = b[k]
        b[k] = x
      }
    }
    for (let span = 2; span <= n; span *= 2) {
      const half = span >> 1,
        stride = n / span
      for (let i = 0; i < n; i += span) {
        for (let k = i, h = 0; k < i + half; k++, h += stride) {
          const j = k + half,
            c = cos[h],
            s = inverse ? sin[h] : -sin[h]
          const x = a[j] * c - b[j] * s,
            y = a[j] * s + b[j] * c
          a[j] = a[k] - x
          b[j] = b[k] - y
          a[k] += x
          b[k] += y
        }
      }
    }
    if (inverse)
      for (let k = 0; k < n; k++) {
        a[k] /= n
        b[k] /= n
      }
  }
  read(input: Float32Array, center: number) {
    const { real, imag, hann, power, size } = this
    real.fill(0)
    imag.fill(0)
    const begin = center - size / 2
    for (let k = Math.max(0, -begin); k < Math.min(size, input.length - begin); k++)
      real[k] = hann[k] * input[k + begin]
    this.fft()
    const scale = 16 / (size * size)
    for (let k = 0; k < power.length; k++) power[k] = (real[k] * real[k] + imag[k] * imag[k]) * scale
    return power
  }
  gain(k: number, g: number) {
    this.real[k] *= g
    this.imag[k] *= g
    if (k && k < this.size / 2) {
      this.real[this.size - k] *= g
      this.imag[this.size - k] *= g
    }
  }
}
