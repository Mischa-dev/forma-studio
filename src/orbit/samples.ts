import { cycles } from './schema'
import { normalize } from './tables'
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export type Sample = { name: string; raw: Float32Array; rate: number }
export async function decodeWave(file: File): Promise<Sample> {
  if (file.size > 40 * 1024 ** 2) throw Error('Choose an audio excerpt smaller than 40 MB.')
  const context = new OfflineAudioContext(1, 1, 48000)
  const audio = await context.decodeAudioData(await file.arrayBuffer())
  if (audio.length < 16) throw Error('This recording is too short.')
  const n = Math.min(audio.length, 60 * audio.sampleRate)
  const mono = audio.getChannelData(0).slice(0, n)
  return { name: file.name, rate: audio.sampleRate, raw: mono }
}
// Estimate a single cycle near the cursor by normalized squared difference.
// Octave mistakes and unpitched sources can be corrected by hand.
export function estimate(raw: Float32Array, rate: number, at: number) {
  const min = Math.max(8, Math.floor(rate / 2200)),
    max = Math.min(Math.floor(rate / 30), Math.floor(raw.length / 2))
  const start = clamp(Math.round(at), 0, raw.length - max * 2)
  const diff = new Float32Array(max + 1)
  let sum = 0,
    best = 0,
    value = 1
  for (let lag = 1; lag <= max; lag++) {
    let total = 0
    for (let n = start; n < start + max; n += 2) {
      const dx = raw[n] - raw[n + lag]
      total += dx * dx
    }
    sum += total
    const d = (diff[lag] = sum ? (lag * total) / sum : 1)
    if (lag <= min) continue
    if (diff[lag - 1] < 0.14 && diff[lag - 1] < d) return lag - 1
    if (d < value) {
      value = d
      best = lag
    }
  }
  return value < 0.48 ? best : Math.min(raw.length, Math.round(rate / 220))
}
export function takeCycle(raw: Float32Array, start: number, period: number) {
  const at = clamp(start, 0, Math.max(0, raw.length - period))
  const n = Math.min(period, raw.length)
  const width = Math.max(1, Math.floor(n / cycles))
  // Average when reducing long periods so sharp peaks are not missed.
  return normalize(
    Array.from({ length: cycles }, (_, i) => {
      let sum = 0
      for (let j = 0; j < width; j++) {
        const p = at + (n * i) / cycles + j,
          k = Math.floor(p)
        const x = raw[k] || 0,
          y = raw[k + 1] ?? x
        sum += x + (y - x) * (p - k)
      }
      return Math.round((sum / width) * 1e7) / 1e7
    }),
  ).map((v) => Math.round(v * 1e5) / 1e5)
}
export function firstSound({ raw, rate }: Sample) {
  let energy = 0,
    where = 0
  for (let i = 0; i < raw.length; i += 256) {
    let sum = 0
    for (let j = i; j < Math.min(raw.length, i + 256); j += 4) sum += raw[j] ** 2
    if (sum > energy) {
      energy = sum
      where = i
    }
  }
  if (energy < 0.000001) throw Error('This audio is silent. Choose a pitched sound.')
  const period = estimate(raw, rate, where)
  return { start: Math.max(0, Math.min(raw.length - period, where)), period }
}
export function cycleWav(samples: number[]) {
  const data = new ArrayBuffer(44 + samples.length * 2),
    view = new DataView(data)
  function ascii(at: number, s: string) {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, data.byteLength - 8, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 48000, true)
  view.setUint32(28, 96000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, data.byteLength - 44, true)
  for (const [j, x] of samples.entries()) view.setInt16(44 + j * 2, Math.round(clamp(x, -1, 1) * 32767), true)
  return new Blob([data], { type: 'audio/wav' })
}
