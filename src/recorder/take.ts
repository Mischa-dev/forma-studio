import type { Channels } from './input'

export type Piece = { from: number; left: Float32Array; right: Float32Array }
export type Sound = { left: Float32Array; right: Float32Array; rate: number }

/** The frames from `start` up to `end`, with silence wherever nothing arrived. */
export function cut(pieces: Piece[], start: number, end: number) {
  const length = Math.max(0, Math.round(end - start)),
    left = new Float32Array(length),
    right = new Float32Array(length)
  for (const p of pieces) {
    const at = Math.round(p.from - start),
      from = Math.max(0, -at),
      to = Math.min(p.left.length, length - at)
    if (to <= from) continue
    left.set(p.left.subarray(from, to), at + from)
    right.set(p.right.subarray(from, to), at + from)
  }
  return { left, right }
}
function power(x: Float32Array) {
  let n = 0
  for (const v of x) n += v * v
  return n / Math.max(1, x.length)
}
/** An interface with one microphone plugged in often sends silence on its other side. */
export function choose(left: Float32Array, right: Float32Array, channels: Channels) {
  if (channels === '1') return { left, right: left }
  if (channels === '2') return { left: right, right }
  if (channels === 'stereo') return { left, right }
  const l = power(left),
    r = power(right)
  if (r < l * 1e-4) return { left, right: left }
  if (l < r * 1e-4) return { left: right, right }
  let apart = 0
  for (let i = 0; i < left.length; i++) apart += (left[i] - right[i]) ** 2
  return apart / Math.max(1, left.length) < l * 1e-7 ? { left, right: left } : { left, right }
}
export function loudest(...sides: Float32Array[]) {
  let most = 0
  for (const x of sides) for (const v of x) most = Math.max(most, Math.abs(v))
  return most
}

const plain = (name: string) => name.replace(/( take)+( \d+)?$/i, '').trim()
/** "Lead Vocal take 3", one higher than any take of that track so far. */
export function takeName(track: { name: string }, tracks: { clips: { name: string }[] }[]) {
  const name = (plain(track.name) || 'Recording').slice(0, 100)
  let last = 0
  for (const t of tracks)
    for (const c of t.clips) {
      const found = / take (\d+)$/.exec(c.name)
      if (found && c.name.slice(0, found.index) === name) last = Math.max(last, +found[1])
    }
  return name + ' take ' + (last + 1)
}
