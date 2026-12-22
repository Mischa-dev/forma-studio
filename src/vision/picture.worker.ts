import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { network, type Network } from './networks'
import { fillHole, view } from './fill'
import { overPicture, ownColors, refineEdges } from './matte'
import type { Job, Note } from './picture'

let current: { name: Network; session: ort.InferenceSession } | undefined
/** Only one network is held at a time. Together they would not fit on small devices. */
async function open(name: Network, tell: (note: Note) => void) {
  if (current?.name === name) return current.session
  await current?.session.release()
  current = undefined
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1))
    : 1
  ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
  ort.env.logLevel = 'error'
  const bytes = await network(name, (loading) => tell({ loading }))
  tell({ working: 0 })
  const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })
  current = { name, session }
  return session
}
const tensor = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims)
const side = 1024,
  mean = [0.485, 0.456, 0.406],
  spread = [0.229, 0.224, 0.225]

async function run(job: Job, tell: (note: Note) => void) {
  const working = (done: number) => tell({ working: done })
  if (job.do === 'subject') {
    const session = await open('subject', tell)
    const { width: w, height: h, data } = job.picture
    const input = new Float32Array(3 * side * side)
    // Average the pixels under each step, so fine texture doesn't turn to noise.
    for (let y = 0; y < side; y++) {
      const top = Math.floor((y * h) / side),
        bottom = Math.max(top + 1, Math.floor(((y + 1) * h) / side))
      for (let x = 0; x < side; x++) {
        const left = Math.floor((x * w) / side),
          right = Math.max(left + 1, Math.floor(((x + 1) * w) / side))
        const n = (bottom - top) * (right - left)
        for (let c = 0; c < 3; c++) {
          let sum = 0
          for (let v = top; v < bottom; v++)
            for (let u = left; u < right; u++) sum += data[(v * w + u) * 4 + c]
          input[c * side * side + y * side + x] = (sum / n / 255 - mean[c]) / spread[c]
        }
      }
    }
    const { output_image } = await session.run({ input_image: tensor(input, [1, 3, side, side]) })
    const answer = (output_image.data as Float32Array).map((v) => 1 / (1 + Math.exp(-v)))
    return overPicture(answer, side, job.picture)
  }
  if (job.do === 'edges') {
    const session = await open('edges', tell)
    return refineEdges(
      job.picture,
      job.mask,
      job.radius,
      async (planes, w, h) =>
        (await session.run({ pixel_values: tensor(planes, [1, 4, h, w]) })).alphas.data as Float32Array,
      working,
      job.loose,
    )
  }
  if (job.do === 'colors') return ownColors(job.picture, job.mask)
  const session = await open('fill', tell)
  const { data } = await fillHole(
    job.picture,
    job.mask,
    async (image, mask) =>
      (
        await session.run({
          image: tensor(image, [1, 3, view, view]),
          mask: tensor(mask, [1, 1, view, view]),
        })
      ).output.data as Float32Array,
    working,
  )
  return data
}

function listen(port: MessagePort) {
  let queue = Promise.resolve()
  port.onmessage = ({ data }: MessageEvent<{ id: number; job: Job }>) => {
    queue = queue.then(async () => {
      const { id, job } = data
      try {
        const result = await run(job, (note) => port.postMessage({ id, note }))
        port.postMessage({ id, result }, [result.buffer])
      } catch (e) {
        const text = e instanceof Error ? e.message : String(e)
        port.postMessage({
          id,
          error: /memory|allocat|RangeError/i.test(text)
            ? 'This device ran out of memory. Close other tabs, or work on a smaller area.'
            : /^(Forma|There|The )/.test(text)
              ? text
              : 'That didn’t work. Reload the page, then try again.',
        })
      }
    })
  }
}
// The runtime starts copies of this file to use more cores. Those have their own work.
if (!self.name.startsWith('em-pthread'))
  self.onmessage = ({ data }: MessageEvent<{ port: MessagePort }>) => listen(data.port)
