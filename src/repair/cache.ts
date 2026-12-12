import { type Repair, type Channel, keyOf, activeRepairs } from './model'
import type { Plot } from './spectrum'
import { channelsFor } from './processor'
type Options = { signal?: AbortSignal; onProgress?: (value: number) => void }
function job<T>(
  data: { rate: number; samples: Float32Array[]; steps?: Repair[]; size?: number; width?: number },
  opts: Options = {},
) {
  return new Promise<T>((resolve, reject) => {
    const signal = opts.signal
    signal?.throwIfAborted()
    const worker = new Worker(new URL('./repair.worker.ts', import.meta.url), { type: 'module' })
    function dispose() {
      worker.terminate()
      signal?.removeEventListener('abort', cancel)
    }
    function cancel() {
      dispose()
      reject(signal?.reason)
    }
    worker.onmessage = ({ data }) => {
      if (typeof data.progress === 'number') {
        opts.onProgress?.(data.progress)
        return
      }
      dispose()
      if (data.error) reject(Error(data.error))
      else resolve(data.image || data.samples)
    }
    worker.onerror = () => {
      dispose()
      reject(Error('Could not run audio repair. Try a shorter recording.'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
    worker.postMessage(
      data,
      data.samples.map((s) => s.buffer),
    )
  })
}
type Entry = { job: Promise<AudioBuffer>; buffer?: AudioBuffer; signal?: AbortSignal }
const cache = new WeakMap<AudioBuffer, Map<string, Entry>>()
export function peek(source: AudioBuffer, steps?: Repair[]) {
  if (!activeRepairs(steps)) return source
  return cache.get(source)?.get(keyOf(steps))?.buffer
}
export async function repaired(source: AudioBuffer, steps?: Repair[], options: Options = {}) {
  if (!activeRepairs(steps)) return source
  if (source.numberOfChannels > 2 || source.duration > 600)
    throw Error('Choose mono or stereo recordings up to 10 minutes long for repair.')
  const key = keyOf(steps)
  const store = cache.get(source) || new Map<string, Entry>()
  cache.set(source, store)
  const cached = store.get(key)
  // Never share a cancellable preview with a different render. A second
  // preview may outlive the first one's abort controller.
  options.signal?.throwIfAborted()
  if (cached?.buffer) return cached.buffer
  if (cached && (!cached.signal || cached.signal === options.signal)) return cached.job
  const rate = source.sampleRate
  const samples = Array.from({ length: source.numberOfChannels }, (_, ch) =>
    source.getChannelData(ch).slice(),
  )
  const promise = job<Float32Array<ArrayBuffer>[]>({ samples, rate, steps }, options).then((samples) => {
    const out = new AudioBuffer({
      numberOfChannels: samples.length,
      length: samples[0].length,
      sampleRate: rate,
    })
    for (const [k, s] of samples.entries()) out.copyToChannel(s, k)
    return out
  })
  const entry: Entry = { job: promise, signal: options.signal }
  store.set(key, entry)
  try {
    const result = await promise
    entry.buffer = result
    const keep = Math.max(
      1,
      Math.min(5, Math.ceil(120000000 / (source.numberOfChannels * source.length * 4))),
    )
    for (const [id, e] of store) {
      if (store.size <= keep) break
      if (e.buffer && id !== key) store.delete(id)
    }
    return result
  } catch (e) {
    if (store.get(key) === entry) store.delete(key)
    throw e
  }
}
export function inspect(
  source: AudioBuffer,
  mode: Channel,
  from: number,
  to: number,
  size: number,
  signal: AbortSignal,
) {
  const rate = source.sampleRate
  const samples = Array.from({ length: Math.min(2, source.numberOfChannels) }, (_, ch) =>
    source.getChannelData(ch).slice(Math.floor(from * rate), Math.ceil(to * rate)),
  )
  return job<Plot>(
    {
      samples: channelsFor(samples, mode),
      rate,
      size,
      width: Math.min(1500, Math.max(320, Math.round(samples[0].length / 10))),
    },
    { signal },
  )
}
