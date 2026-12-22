import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { type Tokenizer, tokenizer } from './tokens'
import type { PictureFiles } from './models'

// Runs in an isolated page, so several processor cores can share the work.
// The model arrives as checked files; nothing here uses the network.
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1))
  : 1
ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
ort.env.logLevel = 'error'
const size = 224
const mean = [0.48145466, 0.4578275, 0.40821073],
  spread = [0.26862954, 0.26130258, 0.27577711]
let tokens: Tokenizer
let files: PictureFiles
let text: Promise<ort.InferenceSession> | undefined, pictures: Promise<ort.InferenceSession> | undefined
const start = (file: ArrayBuffer) =>
  ort.InferenceSession.create(new Uint8Array(file), { executionProviders: ['wasm'] })
function unit(data: Float32Array) {
  const length = Math.hypot(...data) || 1
  return data.map((v) => v / length)
}
export type Ask = { files: PictureFiles } | { words: string } | { picture: ImageBitmap }
async function answer(ask: Ask) {
  if ('files' in ask) {
    files = ask.files
    tokens = tokenizer(
      JSON.parse(new TextDecoder().decode(files.vocab)),
      new TextDecoder().decode(files.merges),
    )
    return
  }
  if ('words' in ask) {
    const ids = tokens(ask.words)
    const { text_embeds } = await (
      await (text ??= start(files.text))
    ).run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    })
    return unit(text_embeds.data as Float32Array)
  }
  // The whole picture is squeezed into the square. Cropping it would hide the sides of wide video.
  const c = new OffscreenCanvas(size, size),
    g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(ask.picture, 0, 0, size, size)
  ask.picture.close()
  const { data } = g.getImageData(0, 0, size, size)
  const values = new Float32Array(3 * size * size)
  for (let k = 0; k < values.length; k++) {
    const channel = Math.floor(k / (size * size)),
      pixel = k % (size * size)
    values[k] = (data[pixel * 4 + channel] / 255 - mean[channel]) / spread[channel]
  }
  const { image_embeds } = await (
    await (pictures ??= start(files.pictures))
  ).run({ pixel_values: new ort.Tensor('float32', values, [1, 3, size, size]) })
  return unit(image_embeds.data as Float32Array)
}
let queue = Promise.resolve()
// The model starts this same file again for its helper threads, which take other messages.
if (!self.name.startsWith('em-pthread'))
  self.onmessage = ({ data }: MessageEvent<{ port: MessagePort }>) => {
    const { port } = data
    port.onmessage = ({ data }: MessageEvent<{ id: number; ask: Ask }>) => {
      queue = queue.then(async () => {
        try {
          port.postMessage({ id: data.id, result: await answer(data.ask) })
        } catch (e) {
          port.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) })
        }
      })
    }
  }
