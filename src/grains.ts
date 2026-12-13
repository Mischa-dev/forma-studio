import type { SampleSettings } from './model'

// Bake one short periodic texture per source and setting. Four Hann windows
// overlap. Synchronized stereo offsets preserve the original stereo field.
export function grainLoop(input: Float32Array, rate: number, m: SampleSettings) {
  const hop = Math.max(1, Math.round((rate * (m.grainMs ?? 90)) / 4000))
  const count = Math.ceil((rate * 3) / hop)
  const out = new Float32Array(count * hop)
  const start = Math.min(input.length - 1, Math.round(m.from * input.length))
  const length = Math.max(1, Math.round(m.to * input.length) - start)
  const window = new Float32Array(4 * hop)
  for (let j = 0; j < window.length; j++) window[j] = (1 - Math.cos((2 * Math.PI * j) / window.length)) * 0.25
  let seed = 713
  for (let g = 0; g < count; g++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const offset = Math.round(
      g * hop * (m.scan ?? 0.18) + (seed / 4294967296 - 0.5) * length * (m.scatter ?? 0.16),
    )
    let pos = ((offset % length) + length) % length
    let target = g * hop
    for (let j = 0; j < window.length; j++) {
      out[target] += input[start + pos] * window[j]
      if (++pos === length) pos = 0
      if (++target === out.length) target = 0
    }
  }
  return out
}
const cache = new WeakMap<AudioBuffer, { key: string; loop: AudioBuffer }>()
export function texture(ctx: BaseAudioContext, input: AudioBuffer, m: SampleSettings) {
  const key = [m.from, m.to, m.grainMs, m.scan, m.scatter].join('/')
  const old = cache.get(input)
  if (old?.key === key) return old.loop
  let loop: AudioBuffer | undefined
  for (let channel = 0; channel < input.numberOfChannels; channel++) {
    const data = grainLoop(input.getChannelData(channel), input.sampleRate, m)
    loop ??= ctx.createBuffer(input.numberOfChannels, data.length, input.sampleRate)
    loop.copyToChannel(data, channel)
  }
  cache.set(input, { key, loop: loop! })
  return loop!
}
