import { type Hearing, frameTime, hush, outputs } from './align'

const rate = 16000,
  hop = rate * frameTime
// Long recordings are heard in pieces, each with some sound on both sides for context.
const piece = 15 * rate,
  context = 2 * rate

/** Log probabilities, so that scores from different moments can be compared. */
function normalize(x: Float32Array) {
  for (let at = 0; at < x.length; at += outputs) {
    let top = -Infinity
    for (let k = 0; k < outputs; k++) top = Math.max(top, x[at + k])
    let sum = 0
    for (let k = 0; k < outputs; k++) sum += Math.exp(x[at + k] - top)
    const level = top + Math.log(sum)
    for (let k = 0; k < outputs; k++) x[at + k] -= level
  }
}
/** Hear the letters in a voice at 16,000 samples a second. `listen` runs the network on one piece. */
export async function hear(
  listen: (input: Float32Array) => Promise<Float32Array>,
  sound: Float32Array,
  progress: (n: number) => void = () => {},
) {
  const frames = Math.floor(sound.length / hop)
  const scores = new Float32Array(frames * outputs)
  // What was never heard counts as silence.
  for (let f = 0; f < frames; f++) scores.fill(-20, f * outputs + 1, (f + 1) * outputs)
  for (let from = 0; from < sound.length; from += piece) {
    progress(from / sound.length)
    const before = Math.min(context, from)
    const input = sound.slice(from - before, from + piece + context)
    if (input.length < rate / 10) break
    let sum = 0,
      power = 0
    for (const x of input) {
      sum += x
      power += x * x
    }
    const mean = sum / input.length,
      level = Math.sqrt(Math.max(0, power / input.length - mean * mean))
    if (level < 1e-4) continue
    for (let k = 0; k < input.length; k++) input[k] = (input[k] - mean) / level
    const logits = await listen(input)
    const skip = before / hop,
      first = from / hop
    const count = Math.min(piece / hop, frames - first, logits.length / outputs - skip)
    scores.set(logits.subarray(skip * outputs, (skip + count) * outputs), first * outputs)
  }
  normalize(scores)
  const hearing: Hearing = { scores, frames }
  hush(hearing, sound, rate)
  return hearing
}
