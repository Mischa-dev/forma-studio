import { activeRepairs } from '../repair/model'
import { repaired } from '../repair/cache'
import { type Doc, type Source, type Item, getTime, clamp } from '../suite/model'
import { SoundRack, needsFilmSound } from './SoundRack'
import type { Resources } from '../suite/media'
import { type HeldClip, ahead, flows, heldClip, land, reach } from './heldPitch'
import { holdsPitch, speedValues } from './speed'
import { audible, hasAudio, byTrack, audioGain, sourceTime, end } from './timeline'

export function audioInRange(d: Doc, from: number, to: number) {
  return d.items.filter((i) => i.start < to && end(i) > from && audible(d, i) && hasAudio(d, i))
}
// Sampled finely enough that a live clip lands within a frame of its picture.
export function speedCurve(param: AudioParam, i: Item, from: number, length: number, when: number) {
  if (!i.ramp) {
    param.value = i.speed
    return
  }
  param.setValueCurveAtTime(speedValues(i, from, length), when, length)
}
// Movies are mixed a few seconds at a time. A ramped clip is resampled at exact
// source positions, so the pieces join without a click.
export function retimed(
  { buffer, origin }: Segment,
  i: Item,
  from: number,
  to: number,
): Pick<Segment, 'buffer'> {
  const length = Math.max(1, Math.round((to - from) * mixRate))
  const out = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: mixRate })
  const block = 64
  const positions = new Float64Array(Math.ceil(length / block) + 1)
  for (let j = 0; j < positions.length; j++)
    positions[j] = (sourceTime(i, from + (j * block) / mixRate) - origin) * buffer.sampleRate
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const read = buffer.getChannelData(c),
      write = out.getChannelData(c)
    for (let n = 0; n < length; n++) {
      const j = Math.floor(n / block),
        x = positions[j] + ((positions[j + 1] - positions[j]) * (n % block)) / block
      const k = Math.floor(x),
        a = read[k] || 0
      write[n] = a + ((read[k + 1] || 0) - a) * (x - k)
    }
  }
  return { buffer: out }
}
export const mixRate = 48000
type Segment = { buffer: AudioBuffer; origin: number }
export async function audioSegment(
  r: Resources,
  src: Source,
  from: number,
  to: number,
): Promise<Segment | undefined> {
  const cached = r.sounds.get(src.id)
  if (cached) return { buffer: cached, origin: 0 }
  if (src.duration <= 600 && src.bytes <= 150 * 1024 ** 2) {
    try {
      return { buffer: await r.audio(src), origin: 0 }
    } catch {
      /* Demux audio from a movie below. */
    }
  }
  const { AudioBufferSink } = await import('mediabunny')
  const { fileStart, inputFile, videoFile } = await import('./source')
  const input = inputFile(await videoFile(r.files, src))
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) return
    if (!(await track.canDecode()))
      throw Error(
        'This browser cannot decode audio from ' + src.name + '. Transcode the audio or mute this clip.',
      )
    const sink = new AudioBufferSink(track),
      base = await fileStart(input)
    const parts = sink.buffers(Math.max(base, base + from - 0.15), base + to + 0.15)
    let buffer: AudioBuffer | undefined
    for await (const part of parts) {
      const b = part.buffer
      if (!buffer)
        buffer = new AudioBuffer({
          numberOfChannels: Math.min(2, b.numberOfChannels),
          sampleRate: b.sampleRate,
          length: Math.ceil((to - from) * b.sampleRate) + 2,
        })
      const offset = Math.round((part.timestamp - base - from) * buffer.sampleRate)
      const start = Math.max(0, -offset),
        dest = Math.max(0, offset),
        take = Math.min(b.length - start, buffer.length - dest)
      if (take > 0)
        for (let j = 0; j < buffer.numberOfChannels; j++)
          buffer.copyToChannel(b.getChannelData(j).subarray(start, start + take), j, dest)
    }
    if (buffer) return { buffer, origin: from }
  } finally {
    input.dispose()
  }
}
export function fitPan(d: Doc, i: Item) {
  return clamp((i.pan || 0) + (byTrack(d, i)?.pan || 0), -1, 1)
}
export function clipGain(d: Doc, i: Item, t: number) {
  return audioGain(i, t)
}
export function gainEnvelope(param: AudioParam, d: Doc, i: Item, from: number, length: number, when: number) {
  if (!i.audioIn && !i.audioOut && !i.keys?.some((k) => k.values.volume !== undefined)) {
    param.setValueAtTime(clipGain(d, i, from), when)
    return
  }
  const count = Math.ceil(length * 100) + 1
  const values = new Float32Array(count)
  for (let j = 0; j < count; j++) values[j] = clipGain(d, i, from + (length * j) / (count - 1))
  param.setValueCurveAtTime(values, when, Math.max(0.00001, length))
}
// Only the requested time span is rendered. Movie export reuses short ranges so
// the mixer never needs an uncompressed copy of the whole outgoing film.
// Pass the same `held` to each call when mixing one film in pieces, so clips that
// keep their pitch carry on without a seam.
export type Held = Map<string, { head: Item; clip: HeldClip }>
export async function mix(
  r: Resources,
  d: Doc,
  from = 0,
  length = getTime(d) - from,
  signal?: AbortSignal,
  held: Held = new Map(),
) {
  if (length <= 0 || length > 1800) throw Error('Choose a mix range of up to 30 minutes.')
  const n = Math.max(1, Math.round(length * mixRate))
  // Warm stateful filters and detectors before an export boundary. Trim the
  // preceding signal from the result so consecutive blocks join on the sample.
  const tail = Math.max(
    0.14,
    ...d.lanes.map((l) =>
      l.sound && !l.sound.bypass
        ? Math.max(l.sound.release || 180, l.sound.duckBy ? l.sound.recovery || 400 : 0) / 1000
        : 0,
    ),
  )
  const warm = needsFilmSound(d) ? Math.min(Math.round(from * mixRate), Math.ceil(tail * 3 * mixRate)) : 0
  const context = new OfflineAudioContext(2, n + warm, mixRate)
  const rack = new SoundRack(context, context.destination)
  from -= warm / mixRate
  length += warm / mixRate
  try {
    await rack.sync(d)
    const flow = flows(d.items)
    // In order, because a cut clip carries on the sound of the one before.
    for (const i of audioInRange(d, from, from + length).sort((a, b) => a.start - b.start)) {
      signal?.throwIfAborted()
      const src = d.sources.find((s) => s.id === i.source)!
      const a = Math.max(from, i.start),
        b = Math.min(from + length, end(i))
      if (b - a < 1 / mixRate || src.hasAudio === false) continue
      const sourceAt = sourceTime(i, a)
      const keeps = holdsPitch(i)
      const data = activeRepairs(i.repair)
        ? { buffer: await repaired(await r.audio(src), i.repair, { signal }), origin: 0 }
        : keeps
          ? await audioSegment(r, src, Math.max(0, sourceAt - reach), sourceTime(i, b + ahead) + reach)
          : await audioSegment(r, src, sourceAt, sourceTime(i, b))
      if (!data) continue
      const start = a - from,
        offset = Math.max(0, sourceAt - data.origin)
      if (offset >= data.buffer.duration) continue
      const node = context.createBufferSource(),
        gain = context.createGain(),
        pan = context.createStereoPanner()
      // Whole samples, so that each piece of a film begins exactly where the last one ended.
      const first = Math.round(start * mixRate)
      const made = keeps || i.ramp
      if (keeps) {
        const { head, lands } = flow.get(i.id)!
        let old = held.get(head.id)
        if (old?.head !== head) held.set(head.id, (old = { head, clip: heldClip(mixRate, head) }))
        const channels = Array.from({ length: data.buffer.numberOfChannels }, (_, c) => data.buffer.getChannelData(c))
        const begin = Math.max(0, Math.round((from - head.start) * mixRate) + first)
        const source = { channels, rate: data.buffer.sampleRate, origin: data.origin }
        const sound = old.clip.read(begin, Math.max(1, Math.round((b - from) * mixRate) - first), source)
        if (lands) land(sound, mixRate, Math.round((end(i) - from) * mixRate) - first, sourceTime(i, end(i)), source)
        node.buffer = new AudioBuffer({ length: sound[0].length, numberOfChannels: sound.length, sampleRate: mixRate })
        sound.forEach((d, c) => node.buffer!.copyToChannel(d as Float32Array<ArrayBuffer>, c))
      } else node.buffer = i.ramp ? retimed(data, i, a, b).buffer : data.buffer
      if (!made) node.playbackRate.value = i.speed
      pan.pan.value = fitPan(d, i)
      gainEnvelope(gain.gain, d, i, a, b - a, start)
      node.connect(gain).connect(pan).connect(rack.input(i.lane!))
      node.start(keeps ? first / mixRate : start, made ? 0 : offset)
      if (!keeps) node.stop(start + b - a)
    }
    signal?.throwIfAborted()
    const samples = await context.startRendering()
    if (!warm) return samples
    const result = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: mixRate })
    for (let c = 0; c < 2; c++) result.copyToChannel(samples.getChannelData(c).subarray(warm), c)
    return result
  } finally {
    rack.dispose()
  }
}
