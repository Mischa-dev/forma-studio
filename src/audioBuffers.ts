import type { Clip, Project } from './model'
import { tunedBuffer, tuningKey } from './tuneCache'

const base = new Map<string, Promise<AudioBuffer>>()
type Prepared = { buffer: AudioBuffer; rate: number; stretch: number }
type Variants = Map<string, Promise<Prepared>>
const cache = new Map<string, Variants>()
export type AudioPool = Map<string, Map<string, Prepared>>

export function sourceBuffer(ctx: BaseAudioContext, url: string) {
  if (!/^data:audio\//i.test(url) && !/^\/loops\/[\w-]+\.wav$/i.test(url))
    throw new Error('Unsupported audio source')
  let pending = base.get(url)
  if (!pending) {
    pending = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load audio clip')
        return ctx.decodeAudioData(await response.arrayBuffer())
      })
      .catch((error) => {
        base.delete(url)
        throw error
      })
    base.set(url, pending)
  }
  return pending
}

let worker: Worker | undefined
let serial = 0
type Job = { resolve: (data: Float32Array<ArrayBuffer>[]) => void; reject: (error: Error) => void }
const jobs = new Map<number, Job>()

// One worker processes every unique sample/rate combination. Decoding,
// stretching, and reversing never run inside the transport scheduler.
function resize(channels: Float32Array[], rate: number, ratio: number) {
  return new Promise<Float32Array<ArrayBuffer>[]>((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./stretch.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => {
        jobs.get(data.id)?.resolve(data.channels)
        jobs.delete(data.id)
      }
      worker.onerror = () => {
        jobs.forEach((job) => job.reject(new Error('Could not stretch this audio sample')))
        jobs.clear()
        worker?.terminate()
        worker = undefined
      }
    }
    const id = ++serial
    jobs.set(id, { resolve, reject })
    worker.postMessage(
      { id, channels, rate, ratio },
      channels.map((ch) => ch.buffer),
    )
  })
}

function variant(clip: Clip, bpm: number) {
  return [
    clip.pitch ?? 0,
    clip.sourceBpm ? clip.sourceBpm / bpm : 1,
    !!clip.reverse,
    tuningKey(clip.tuning),
  ].join('/')
}

export async function prepareClip(ctx: BaseAudioContext, clip: Clip, bpm: number) {
  const source = await sourceBuffer(ctx, clip.audio!)
  // Work in the original performance's timeline, so edits and note overrides
  // remain aligned when a clip is split, reversed or tempo-matched.
  const buffer = await tunedBuffer(ctx, source, clip.tuning)
  // Playing back at a higher rate raises pitch. First lengthen the sample
  // proportionally so the clip stays in sync and preserves its beat count.
  const rate = 2 ** ((clip.pitch ?? 0) / 12)
  const stretch = rate * (clip.sourceBpm ? clip.sourceBpm / bpm : 1)
  if (stretch === 1 && !clip.reverse) return { buffer, rate, stretch }
  if (buffer.length * stretch * buffer.numberOfChannels > 64_000_000) {
    throw new Error('This sample is too long to stretch in memory. Try a shorter clip.')
  }
  let channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch).slice())
  if (stretch !== 1) channels = await resize(channels, buffer.sampleRate, stretch)
  const copy = ctx.createBuffer(channels.length, channels[0].length, buffer.sampleRate)
  channels.forEach((data, i) => copy.copyToChannel(clip.reverse ? data.reverse() : data, i))
  return { buffer: copy, rate, stretch }
}

export function lookup(pool: AudioPool, clip: Clip, bpm: number) {
  return clip.audio ? pool.get(clip.audio)?.get(variant(clip, bpm)) : undefined
}

export async function loadClips(ctx: BaseAudioContext, project: Project) {
  const pool: AudioPool = new Map()
  const pending: Promise<void>[] = []
  for (const track of project.tracks)
    for (const clip of track.clips) {
      if (!clip.audio) continue
      const url = clip.audio,
        key = variant(clip, project.bpm)
      if (!cache.has(url)) cache.set(url, new Map())
      if (!pool.has(url)) pool.set(url, new Map())
      const versions = cache.get(url)!
      let result = versions.get(key)
      if (!result) {
        result = prepareClip(ctx, clip, project.bpm).catch((err) => {
          versions.delete(key)
          throw err
        })
        versions.set(key, result)
      }
      pending.push(
        result.then((asset) => {
          pool.get(url)!.set(key, asset)
        }),
      )
    }
  // Avoid retaining old recordings and pitch variants after a project change.
  const samples = new Set(project.tracks.map((t) => t.sampler?.audio))
  for (const source of base.keys())
    if (!pool.has(source) && !samples.has(source)) {
      cache.delete(source)
      base.delete(source)
    }
  await Promise.all(pending)
  for (const [url, assets] of cache) {
    for (const key of assets.keys()) if (!pool.get(url)?.has(key)) assets.delete(key)
  }
  return pool
}
