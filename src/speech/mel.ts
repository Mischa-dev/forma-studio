// Whisper's 16 kHz frontend uses a 400-sample periodic Hann window, 160-sample hop,
// 80 Slaney bands, and 30 seconds of log power with an 80 dB dynamic range.
const size = 400,
  hop = 160,
  frames = 3000,
  bands = 80
const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
const re = new Float64Array(size),
  im = new Float64Array(size)
const cos = Float64Array.from({ length: size }, (_, n) => Math.cos((2 * Math.PI * n) / size))
const sin = Float64Array.from({ length: size }, (_, n) => -Math.sin((2 * Math.PI * n) / size))
const x = new Float64Array(5),
  y = new Float64Array(5)
const stages = [4, 4, 5, 5]
const perm = Uint16Array.from({ length: size }, (_, n) => {
  let position = 0
  for (const radix of stages.slice().reverse()) {
    position = position * radix + (n % radix)
    n = Math.floor(n / radix)
  }
  return position
})
// Mixed-radix Cooley–Tukey. Each butterfly also applies its twiddle factor.
function transform() {
  let width = 1
  for (const radix of stages) {
    const span = radix * width
    const ratio = size / span
    for (let start = 0; start < size; start += span)
      for (let a = 0; a < width; a++) {
        for (let j = 0; j < radix; j++) {
          const idx = start + a + width * j
          x[j] = re[idx]
          y[j] = im[idx]
        }
        for (let k = 0; k < radix; k++) {
          const pos = k * width + a,
            step = ratio * pos
          let ar = x[0],
            ai = y[0]
          for (let j = 1; j < radix; j++) {
            const q = (j * step) % size
            ar += x[j] * cos[q] - y[j] * sin[q]
            ai += x[j] * sin[q] + y[j] * cos[q]
          }
          re[start + pos] = ar
          im[start + pos] = ai
        }
      }
    width = span
  }
  for (let i = 0; i <= size / 2; i++) re[i] = re[i] ** 2 + im[i] ** 2
}
function centers() {
  const minimum = 1000,
    logStep = Math.log(6.4) / 27,
    limit = 15 + Math.log(8000 / minimum) / logStep
  return Array.from({ length: bands + 2 }, (_, k) => {
    const point = (k * limit) / (bands + 1)
    return point < 15 ? point * (200 / 3) : minimum * Math.exp(logStep * (point - 15))
  })
}
const f = centers()
const filters = Array.from({ length: bands }, (_, k) => {
  const a = f[k],
    b = f[k + 1],
    c = f[k + 2],
    weights: [number, number][] = []
  for (let j = 0; j <= size / 2; j++) {
    const hz = (j * 16000) / size,
      value = (Math.min((hz - a) / (b - a), (c - hz) / (c - b)) * 2) / (c - a)
    if (value > 0) weights.push([j, value])
  }
  return weights
})
export function logMel(pcm: Float32Array) {
  const output = new Float32Array(frames * bands).fill(-10)
  let peak = -10
  const count = Math.min(frames, Math.ceil((pcm.length + 200) / hop))
  for (let k = 0; k < count; k++) {
    let energy = 0
    for (let j = 0; j < size; j++) {
      let at = Math.abs(k * hop + j - size / 2)
      if (at >= frames * hop) at = 2 * frames * hop - 2 - at
      const v = at < pcm.length ? pcm[at] * hann[j] : 0
      re[perm[j]] = v
      energy += v * v
    }
    if (!energy) continue
    im.fill(0)
    transform()
    for (let j = 0; j < bands; j++) {
      let total = 0
      for (const w of filters[j]) total += re[w[0]] * w[1]
      const power = Math.log10(Math.max(1e-10, total))
      peak = Math.max(peak, power)
      output[j * frames + k] = power
    }
  }
  for (let k = 0; k < output.length; k++) output[k] = (Math.max(peak - 8, output[k]) + 4) / 4
  return output
}
