import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { getPeaks } from '../peaks'
import { slower } from '../listen/pitches'
import { encodeFlac } from './flac'
import { inputShape, partNames, rate, separate, type Part } from './separate'
import type { FromSplitter, Job, SplitPart } from './split'

const post = (message: FromSplitter, transfer: Transferable[] = []) => self.postMessage(message, { transfer })

async function run({ left, right, model }: Job) {
  // Sharing memory between cores needs an isolated page. One core still works.
  const cores = self.crossOriginIsolated
    ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1))
    : 1
  ort.env.wasm.numThreads = cores
  ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href }
  ort.env.logLevel = 'error'
  const response = await fetch(model)
  if (!response.ok)
    throw Error('Forma couldn’t load what it needs to split songs. Check your connection, then try again.')
  const session = await ort.InferenceSession.create(await response.arrayBuffer(), {
    executionProviders: ['wasm'],
  })
  post({ progress: 0 })
  const parts = await separate(
    [left, right],
    async (spec) => {
      const input = new ort.Tensor('float32', spec, inputShape)
      const result = await session.run({ mix_spec: input })
      return result.stems_spec.data as Float32Array
    },
    (progress) => post({ progress }),
  )
  await session.release()
  // The chord finder hears more in the separate parts than in the whole song.
  const mono = ([a, b]: [Float32Array, Float32Array]) => slower(a.map((v, i) => (v + b[i]) / 2))
  const heard = { whole: mono([left, right]), chords: mono(parts.rest), bass: mono(parts.bass) }
  const power = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0)
  const whole = power(left) + power(right)
  const files = {} as Record<Part, SplitPart>
  for (const name of partNames) {
    const sides = parts[name]
    let peak = 0
    for (const side of sides) for (const v of side) peak = Math.max(peak, Math.abs(v))
    // A part can peak higher than the song did, so leave room and make it up in gain.
    const gain = Math.max(1, peak)
    const [l, r] = sides.map((side) =>
      Int16Array.from(side, (v) => Math.max(-32768, Math.min(32767, Math.round((v / gain) * 32767)))),
    )
    files[name] = {
      file: encodeFlac(l, r, rate),
      gain,
      share: whole ? (power(sides[0]) + power(sides[1])) / whole : 0,
      peaks: getPeaks({
        length: left.length,
        duration: left.length / rate,
        numberOfChannels: 2,
        getChannelData: (side) => sides[side] as Float32Array<ArrayBuffer>,
      }),
    }
  }
  post({ files, heard }, [
    ...Object.values(files).map((f) => f.file.buffer),
    ...Object.values(heard).map((x) => x.buffer),
  ])
}

// The runtime starts copies of this file to use more cores. Those have their own work.
if (!self.name.startsWith('em-pthread'))
  self.onmessage = ({ data }: MessageEvent<Job>) =>
    run(data).catch((e) => {
      const text = e instanceof Error ? e.message : String(e)
      post({
        error: /memory|allocat|RangeError/i.test(text)
          ? 'This device ran out of memory. Close other tabs, or split a shorter section.'
          : /^Forma/.test(text)
            ? text
            : '',
      })
    })
