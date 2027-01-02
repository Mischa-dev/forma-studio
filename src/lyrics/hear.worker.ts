import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { type Hearing, type Pin, placeLines, unsure } from './align'
import { hear } from './hear'

export type Ask =
  | { do: 'hear'; id: number; model: ArrayBuffer; sound: Float32Array }
  | { do: 'place'; id: number; lines: string[][]; pins: Pin[] }
export type Reply = { id: number; progress?: number; error?: string; result?: unknown }

let hearing: Hearing | undefined

async function listen(model: ArrayBuffer, sound: Float32Array, progress: (n: number) => void) {
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1))
    : 1
  ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  try {
    return await hear(
      async (input) => {
        const answer = await session.run({ input_values: new ort.Tensor('float32', input, [1, input.length]) })
        const scores = (answer.logits.data as Float32Array).slice()
        for (const row of Object.values(answer)) row.dispose()
        return scores
      },
      sound,
      progress,
    )
  } finally {
    await session.release()
  }
}
async function answer(ask: Ask, progress: (n: number) => void) {
  if (ask.do === 'hear') {
    hearing = await listen(ask.model, ask.sound, progress)
    return
  }
  if (!hearing) throw Error('Listen to the song first.')
  const words = placeLines(hearing, ask.lines, ask.pins)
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
