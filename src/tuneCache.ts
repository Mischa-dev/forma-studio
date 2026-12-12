import type { PitchAnalysis, Tuning } from './tuning'
import type { Job } from './tune.worker'

let worker: Worker | undefined
let id = 0
const requests = new Map<number, { resolve: (result: unknown) => void; reject: (e: Error) => void }>()
const analyses = new WeakMap<AudioBuffer, Promise<PitchAnalysis>>()
const corrected = new WeakMap<AudioBuffer, { key: string; prepared: Promise<AudioBuffer> }>()

function submit<T>(job: Job, transfer: Transferable[]) {
  return new Promise<T>((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./tune.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => {
        const request = requests.get(data.id)
        if (data.error) request?.reject(new Error(data.error))
        else request?.resolve(data.result)
        requests.delete(data.id)
      }
      worker.onerror = () => {
        requests.forEach((r) => r.reject(new Error('Pitch processing failed. Try a shorter recording.')))
        requests.clear()
        worker?.terminate()
        worker = undefined
      }
    }
    requests.set(job.id, { resolve: (value) => resolve(value as T), reject })
    try {
      worker.postMessage(job, transfer)
    } catch (error) {
      requests.delete(job.id)
      reject(error)
    }
  })
}

// Select the strongest channel. A left/right average can phase-cancel a take.
function referenceChannel(buffer: AudioBuffer) {
  let signal = buffer.getChannelData(0),
    max = -1
  if (buffer.numberOfChannels === 1) return signal
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    const x = buffer.getChannelData(i)
    let energy = 0
    for (let j = 0; j < x.length; j += 13) energy += x[j] ** 2
    if (energy > max) {
      signal = x
      max = energy
    }
  }
  return signal
}

export function pitchAnalysis(buffer: AudioBuffer): Promise<PitchAnalysis> {
  if (buffer.length * buffer.numberOfChannels > 64_000_000)
    return Promise.reject(new Error('This recording is too long to tune. Import a shorter take.'))
  const found = analyses.get(buffer)
  if (found) return found
  const signal = referenceChannel(buffer).slice()
  const pending = submit<PitchAnalysis>({ kind: 'analyze', id: ++id, rate: buffer.sampleRate, signal }, [
    signal.buffer,
  ]).catch((error) => {
    analyses.delete(buffer)
    throw error
  })
  analyses.set(buffer, pending)
  return pending
}

export const tuningKey = (settings?: Tuning) =>
  settings?.enabled && settings.strength ? JSON.stringify(settings) : ''

export async function tunedBuffer(ctx: BaseAudioContext, source: AudioBuffer, settings?: Tuning) {
  const key = tuningKey(settings)
  if (!settings || !key) return source
  const found = corrected.get(source)
  if (found?.key === key) return found.prepared
  const prepared = pitchAnalysis(source)
    .then(async (analysis) => {
      if (!analysis.pitch.some(Boolean)) return source
      const channels = Array.from({ length: source.numberOfChannels }, (_, i) =>
        source.getChannelData(i).slice(),
      )
      const result = await submit<Float32Array<ArrayBuffer>[]>(
        { kind: 'render', id: ++id, rate: source.sampleRate, analysis, channels, settings },
        channels.map((ch) => ch.buffer),
      )
      const buffer = ctx.createBuffer(source.numberOfChannels, source.length, source.sampleRate)
      result.forEach((ch, i) => buffer.copyToChannel(ch, i))
      return buffer
    })
    .catch((error) => {
      if (corrected.get(source)?.key === key) corrected.delete(source)
      throw error
    })
  corrected.set(source, { key, prepared })
  return prepared
}
