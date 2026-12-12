import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { recognize } from './decode'
import type { RecognitionFiles, RequestSettings } from './models'

// This worker has no network input beyond the bundled WASM runtime. Model
// tensors arrive as verified buffers and audio arrives as mono float samples.
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
ort.env.logLevel = 'error'
self.onmessage = async (e) => {
  const { pcm, files, settings } = e.data as {
    pcm: Float32Array
    settings: RequestSettings
    files: RecognitionFiles
  }
  try {
    const result = await recognize(pcm, files, settings, (status, n) => self.postMessage({ status, n }))
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Speech engine unavailable.' })
  }
}
