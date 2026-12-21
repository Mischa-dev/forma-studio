import { isBundledHit } from './percussion'
import { keyOf } from './repair/model'
import { repaired } from './repair/cache'
import type { Clip, Project } from './model'
import type { Warp } from './stretch.worker'
import { timing, type TimeBase, type TempoMap } from './conductor'
import { joinTempo } from './tempoEdits'
import { tunedBuffer, tuningKey } from './tuneCache'

const base = new Map<string, Promise<AudioBuffer>>()
type Prepared = { buffer: AudioBuffer; rate: number; stretch: number; region?: boolean }
type Variants = Map<string, Promise<Prepared>>
const cache = new Map<string, Variants>()
export type AudioPool = Map<string, Map<string, Prepared>>

export function sourceBuffer(ctx: BaseAudioContext, url: string) {
  if (!isBundledHit(url) && !/^data:audio\//i.test(url) && !/^\/loops\/[\w-]+\.wav$/i.test(url))
    throw new Error('One of this song’s sounds is in a format this browser can’t play. Replace it with a WAV or MP3.')
  let pending = base.get(url)
  if (!pending) {
    pending = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error('One of this song’s recordings couldn’t be loaded. Check your connection, then try again.')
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
function resize(channels: Float32Array[], rate: number, ratio: number, warp?: Warp) {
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
      { id, channels, rate, ratio, warp },
      channels.map((ch) => ch.buffer),
    )
  })
}

// An audition can be a tiny slice of a long recording. Always retain its
// source bounds in the preparation key, even in a constant tempo section.
// This association is local to the preview object, never a project field.
export const previewSource = new WeakMap<Clip, Clip>()
const keys = new WeakMap<Clip, WeakMap<TempoMap, string>>()
// Recompute once per load so an in-place transpose or edit cannot reuse a
// stale variant. Scheduler lookups remain allocation-free within that pass.
function variantsKey(clip: Clip, project: TimeBase | number, refresh = false) {
  const map = timing(project)
  let entries = keys.get(clip)
  if (!entries) keys.set(clip, (entries = new WeakMap()))
  const saved = entries.get(map)
  if (saved && !refresh) return saved
  const steady = map.steady(clip.start, clip.start + clip.duration)
  const base = clip.sourceBpm || map.base.bpm
  const constant = steady && !clip.sourceTempos?.length && !previewSource.has(clip)
  const source = { bpm: base, tempos: clip.sourceTempos }
  const key = [
    clip.pitch ?? 0,
    !!clip.reverse,
    tuningKey(clip.tuning),
    keyOf(clip.repair),
    constant
      ? clip.sourceBpm
        ? base / steady
        : 1
      : JSON.stringify([
          clip.offset || 0,
          clip.duration,
          source,
          joinTempo(map.base, [{ from: clip.start, to: clip.start + clip.duration }]),
        ]),
  ].join('/')
  entries.set(map, key)
  return key
}
function sameRates(a: TimeBase, b: TimeBase) {
  return (
    Math.abs(a.bpm - b.bpm) < 1e-7 &&
    (a.tempos || []).length === (b.tempos || []).length &&
    (a.tempos || []).every((v, j) => {
      const w = b.tempos![j]
      return (
        Math.abs(v.beat - w.beat) < 1e-7 &&
        Math.abs(v.bpm - w.bpm) < 1e-7 &&
        !!v.ramp === !!w.ramp &&
        v.arrival === w.arrival
      )
    })
  )
}
async function mappedBuffer(
  ctx: BaseAudioContext,
  clip: Clip,
  map: TempoMap,
  buffer: AudioBuffer,
  rate: number,
) {
  const source = { bpm: clip.sourceBpm || map.base.bpm, tempos: clip.sourceTempos }
  const target = joinTempo(map.base, [{ from: clip.start, to: clip.start + clip.duration }])
  const native = timing(source).seconds(clip.duration)
  const duration = timing(target).seconds(clip.duration)
  const hz = buffer.sampleRate
  const frames = Math.max(1, Math.round(duration * rate * hz))
  if (frames * buffer.numberOfChannels > 64_000_000)
    throw Error('This region is too long to follow the tempo changes. Split it into smaller parts.')
  // A take played at the tempo it was recorded at needs no reprocessing.
  if (!clip.reverse && rate === 1 && sameRates(source, target)) return { buffer, rate, stretch: 1 }
  const a = Math.round((clip.offset || 0) * hz),
    n = Math.max(1, Math.round(native * hz))
  if (n * buffer.numberOfChannels > 64_000_000)
    throw Error('Split this long recording into smaller regions first.')
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => {
    const data = new Float32Array(n)
    data.set(buffer.getChannelData(i).subarray(a, a + n))
    return clip.reverse ? data.reverse() : data
  })
  const converted = await resize(channels, hz, frames / n, {
    source,
    target,
    duration: clip.duration,
    pitch: rate,
    reverse: !!clip.reverse,
    frames,
  })
  const copy = ctx.createBuffer(channels.length, frames, hz)
  converted.forEach((data, i) => copy.copyToChannel(data, i))
  return { buffer: copy, rate, stretch: 1, region: true }
}

export async function prepareClip(
  ctx: BaseAudioContext,
  clip: Clip,
  project: TimeBase | number,
  bounded = false,
) {
  const source = await sourceBuffer(ctx, clip.audio!)
  // Work in the original performance's timeline, so edits and note overrides
  // remain aligned when a clip is split, reversed or tempo-matched.
  const buffer = await tunedBuffer(ctx, await repaired(source, clip.repair), clip.tuning)
  // Playing back at a higher rate raises pitch. First lengthen the sample
  // proportionally so the clip stays in sync and preserves its beat count.
  const rate = 2 ** ((clip.pitch ?? 0) / 12)
  const map = timing(project)
  const bpm = map.steady(clip.start, clip.start + clip.duration)
  if (bounded || !bpm || clip.sourceTempos?.length) return mappedBuffer(ctx, clip, map, buffer, rate)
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

export function lookup(pool: AudioPool, clip: Clip, bpm: TimeBase | number) {
  return clip.audio ? pool.get(clip.audio)?.get(variantsKey(clip, bpm)) : undefined
}

export async function loadClips(ctx: BaseAudioContext, project: Project) {
  const pool: AudioPool = new Map()
  const pending: Promise<void>[] = []
  for (const track of project.tracks)
    for (const clip of track.clips) {
      if (!clip.audio) continue
      const url = clip.audio,
        key = variantsKey(clip, project, true)
      if (!cache.has(url)) cache.set(url, new Map())
      if (!pool.has(url)) pool.set(url, new Map())
      const versions = cache.get(url)!
      let result = versions.get(key)
      if (!result) {
        result = prepareClip(ctx, { ...clip }, project, previewSource.has(clip)).catch((err) => {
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
  const samples = new Set(
    project.tracks.flatMap((t) => [
      t.sampler?.audio,
      ...(t.zones || []).map((z) => z.sample.audio),
      ...(t.pads || []).map((p) => p.sample?.audio),
    ]),
  )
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
