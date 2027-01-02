import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { type Hearing, type Pin, align, frameTime, hush, outputs, unsure } from './align'

export type Ask =
  | { do: 'hear'; id: number; model: ArrayBuffer; sound: Float32Array }
  | { do: 'place'; id: number; lines: string[][]; pins: Pin[] }
export type Reply = { id: number; progress?: number; error?: string; result?: unknown }

const rate = 16000,
  hop = rate * frameTime
// Long recordings are heard in pieces, each with some sound on both sides for context.
const piece = 15 * rate,
  context = 2 * rate
let hearing: Hearing | undefined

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
async function hear(model: ArrayBuffer, sound: Float32Array, progress: (n: number) => void): Promise<Hearing> {
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1))
    : 1
  ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  const frames = Math.floor(sound.length / hop)
  const scores = new Float32Array(frames * outputs)
  // What was never heard counts as silence.
  for (let f = 0; f < frames; f++) scores.fill(-20, f * outputs + 1, (f + 1) * outputs)
  try {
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
      const answer = await session.run({ input_values: new ort.Tensor('float32', input, [1, input.length]) })
      const logits = answer.logits.data as Float32Array
      const skip = before / hop,
        first = from / hop
      const count = Math.min(piece / hop, frames - first, logits.length / outputs - skip)
      scores.set(logits.subarray(skip * outputs, (skip + count) * outputs), first * outputs)
      for (const row of Object.values(answer)) row.dispose()
    }
  } finally {
    await session.release()
  }
  normalize(scores)
  const hearing = { scores, frames }
  hush(hearing, sound, rate)
  return hearing
}
async function answer(ask: Ask, progress: (n: number) => void) {
  if (ask.do === 'hear') {
    hearing = await hear(ask.model, ask.sound, progress)
    return
  }
  if (!hearing) throw Error('Listen to the song first.')
  const words = align(hearing, ask.lines.flat(), ask.pins)
  return { words, unsure: unsure(hearing, ask.lines, words, ask.pins) }
}
if (!self.name.startsWith('em-pthread'))
  self.onmessage = ({ data: { port } }: MessageEvent<{ port: MessagePort }>) => {
    port.onmessage = ({ data }: MessageEvent<Ask>) =>
      answer(data, (progress) => port.postMessage({ id: data.id, progress } satisfies Reply)).then(
        (result) => port.postMessage({ id: data.id, result } satisfies Reply),
        (e) => {
          const text = e instanceof Error ? e.message : String(e)
          port.postMessage({
            id: data.id,
            error: /memory|allocat|RangeError/i.test(text)
              ? 'This device ran out of memory. Close other tabs, then try again.'
              : text,
          } satisfies Reply)
        },
      )
  }
