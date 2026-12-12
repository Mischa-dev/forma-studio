import { timing, type TimeBase } from './conductor'

export type Warp = {
  source: TimeBase
  target: TimeBase
  reverse: boolean
  duration: number
  pitch: number
  frames: number
}
// Waveform similarity overlap-add. Place the next audio fragment near the
// ideal source time, then nudge it to match phase with the preceding fragment.
// The same offset is used for both channels to retain the stereo image.
function stretch(channels: Float32Array[], sampleRate: number, ratio: number, warp?: Warp) {
  const source = channels[0]
  const length = Math.max(1, warp?.frames || Math.round(source.length * ratio))
  const from = warp && timing(warp.source),
    to = warp && timing(warp.target)
  const original = from && warp ? from.seconds(warp.duration) : 0
  function sourcePosition(at: number) {
    if (!warp || !from || !to) return at / ratio
    const beat = to.beat(at / (sampleRate * warp.pitch))
    const seconds = warp.reverse ? original - from.seconds(warp.duration - beat) : from.seconds(beat)
    return Math.max(0, seconds * sampleRate)
  }
  const result = channels.map(() => new Float32Array(length))
  const hop = Math.max(1, Math.min(Math.round(sampleRate * 0.025), Math.floor(source.length / 3)))
  const overlap = Math.max(1, Math.floor(hop * 0.48))
  const search = Math.floor(hop * 0.47)
  const crossfade = Float32Array.from(
    { length: overlap },
    (_, i) => 0.5 - 0.5 * Math.cos((i / overlap) * Math.PI),
  )

  for (let at = 0; at < length; at += hop) {
    const width = Math.min(hop + overlap, source.length, length - at)
    const expected = Math.min(Math.round(sourcePosition(at)), source.length - width)
    let best = expected
    if (at && width >= overlap) {
      const reference = result[0]
      let max = -Infinity
      // Normalised cross-correlation with a small timing penalty to
      // discourage shifts on quiet material and preserve rhythmic attacks.
      const score = (offset: number, skip: number) => {
        let dot = 0,
          norm = 1e-9
        for (let i = 0; i < overlap; i += skip) {
          const x = source[i + offset],
            y = reference[i + at]
          dot += x * y
          norm += x * x + y * y
        }
        const value = (2 * dot) / norm - (0.045 * Math.abs(expected - offset)) / (search + 1)
        if (value > max) {
          best = offset
          max = value
        }
      }
      score(expected, 6)
      for (
        let offset = Math.max(0, expected - search);
        offset <= Math.min(expected + search, source.length - width);
        offset += 5
      )
        score(offset, 6)
      const nearby = best
      max = -Infinity
      for (
        let offset = Math.max(0, nearby - 4);
        offset <= Math.min(nearby + 4, source.length - width);
        ++offset
      )
        score(offset, 1)
    }
    channels.forEach((input, i) => {
      const output = result[i]
      let j = 0
      if (at)
        for (; j < Math.min(width, overlap); j++) {
          output[at + j] += (input[j + best] - output[at + j]) * crossfade[j]
        }
      output.set(input.subarray(best + j, best + width), at + j)
    })
  }
  return result
}

self.onmessage = ({ data }) => {
  const channels = stretch(data.channels, data.rate, data.ratio, data.warp)
  self.postMessage({ channels, id: data.id }, { transfer: channels.map((c) => c.buffer) })
}
