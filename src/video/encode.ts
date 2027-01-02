import { flowFrames } from './flowSource'
import { fileStart, frameSlack, inputFile, videoFile } from './source'
import {
  Input,
  CanvasSink,
  CanvasSource,
  AudioBufferSource,
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  canEncodeVideo,
  canEncodeAudio,
  type WrappedCanvas,
  type VideoCodec,
} from 'mediabunny'
import { type Doc, type Item, type Source, getTime } from '../suite/model'
import { type Resources, canvas, mini, openVideo, releaseMedia, when } from '../suite/media'
import { type Image, Painter } from '../suite/render'
import { spectrumAt } from '../suite/analysis'
import { audioInRange, mix, mixRate, type Held } from './mix'
import { movieFrame } from './composite'
import { type Framing, innerSize, putInFrame } from './framing'
import { openDestination, type SaveTo } from './exportFile'
import { sourceTime, stack, active, end, monitorTime } from './timeline'

export type Compression = 'H.264' | 'HEVC' | 'AV1'
const mp4Codecs = { 'H.264': 'avc', HEVC: 'hevc', AV1: 'av1' } as const
export type OutputConfig = {
  width: number
  height: number
  fps: number
  format: 'MP4' | 'WebM'
  mbps: number
  /** How an MP4 is compressed. H.264 unless chosen. */
  codec?: Compression
  audio: boolean
  from: number
  to: number
  /** How to fit the movie into a frame of another shape. */
  frame?: Framing
}
type FrameIterator = AsyncGenerator<WrappedCanvas | null, void, unknown>
let aac: Promise<void> | undefined
/** The kinds of MP4 this browser and computer can make at a size. */
export async function mp4Choices(size: Pick<OutputConfig, 'width' | 'height' | 'fps' | 'mbps'>) {
  const { width, height, fps, mbps } = size
  const options = { width, height, bitrate: Math.round(mbps * 1e6), frameRate: fps }
  const names = Object.keys(mp4Codecs) as Compression[]
  const able = await Promise.all(names.map((name) => canEncodeVideo(mp4Codecs[name], options)))
  return names.filter((_, k) => able[k])
}
async function audioEncoder(codec: 'aac' | 'opus') {
  const options = { sampleRate: mixRate, numberOfChannels: 2, bitrate: 192000 }
  if (codec === 'aac' && !(await canEncodeAudio('aac', options))) {
    await (aac ??= import('@mediabunny/aac-encoder').then((m) => m.registerAacEncoder()))
  }
  if (!(await canEncodeAudio(codec, options)))
    throw Error(
      'This browser cannot encode ' +
        codec.toUpperCase() +
        ' audio. Try another container or export WAV separately.',
    )
  return new AudioBufferSource({ codec, bitrate: options.bitrate })
}
export class Frames {
  private inputs = new Map<string, Input>()
  private readers = new Map<string, FrameIterator>()
  constructor(
    private r: Resources,
    private d: Doc,
    private from: number,
    private fps: number,
    private count: number,
  ) {}
  private async iterator(i: Item, index: number) {
    const src = this.d.sources.find((s) => s.id === i.source)!
    let input = this.inputs.get(src.id)
    if (!input) {
      input = inputFile(await videoFile(this.r.files, src))
      this.inputs.set(src.id, input)
    }
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode()))
      throw Error('Could not decode ' + src.name + ' for export. Try H.264 MP4 or VP9 WebM.')
    const first = await track.getFirstTimestamp(),
      origin = await fileStart(input)
    const time = (n: number) => this.from + n / this.fps
    const to = Math.min(this.count, Math.ceil((end(i) - this.from) * this.fps - 0.0000001))
    // Optical flow blends by the exact moment, so it needs no slack.
    const slack = i.flow ? 0.000001 : frameSlack
    function* stamps() {
      for (let k = index; k < to; k++) yield Math.max(first, origin + sourceTime(i, time(k)) + slack)
    }
    const sink = new CanvasSink(track, { poolSize: 3, alpha: true })
    const iterator = i.flow
      ? flowFrames(sink, stamps(), origin + sourceTime(i, end(i)))
      : sink.canvasesAtTimestamps(stamps())
    this.readers.set(i.id, iterator)
    return iterator
  }
  async read(index: number) {
    const t = this.from + index / this.fps,
      visible = stack(this.d, t).filter((i) => i.type === 'video'),
      wanted = new Set(visible.map((i) => i.id))
    for (const [id, iterator] of this.readers)
      if (!wanted.has(id)) {
        await iterator.return()
        this.readers.delete(id)
      }
    const media = new Map<string, Image>()
    for (const i of visible) {
      const iterator = this.readers.get(i.id) || (await this.iterator(i, index))
      const value = (await iterator.next()).value
      if (!value)
        throw Error(
          'Missing video frame in “' +
            i.name +
            '” at ' +
            t.toFixed(3) +
            ' s. Check the trim and the source file.',
        )
      media.set(i.id, value.canvas)
    }
    return media
  }
  async close() {
    for (const iterator of this.readers.values()) await iterator.return().catch(() => {})
    for (const input of this.inputs.values()) input.dispose()
    this.readers.clear()
    this.inputs.clear()
  }
}
// The monitor can still play local footage on LAN HTTP. Without WebCodecs,
// seek one independent native element per visible clip, leaving playback alone.
async function nativeStills(r: Resources, d: Doc, t: number, opened: HTMLVideoElement[]) {
  const frames = new Map<string, Image>()
  for (const i of stack(d, t)) {
    if (i.type !== 'video') continue
    const src = d.sources.find((s) => s.id === i.source)
    if (!src) throw Error('A video in this project is missing. Use File → Replace media to choose it again.')
    if (i.flow) throw Error('Optical flow needs WebCodecs. Use HTTPS or localhost in a compatible browser.')
    const el = openVideo(await r.files.url(src))
    opened.push(el)
    if (el.readyState < 2) await when(el, 'loadeddata')
    const at = Math.min(sourceTime(i, t), Math.max(0, el.duration - 0.00001))
    if (at > 0) {
      const pending = when(el, 'seeked')
      el.currentTime = at
      await pending
    }
    frames.set(i.id, el)
  }
  return frames
}
export async function still(r: Resources, d: Doc, t: number, scale = 1) {
  const time = monitorTime(t, getTime(d))
  const opened: HTMLVideoElement[] = []
  const media = new Frames(r, d, time, d.fps, 1),
    painter = new Painter(r)
  try {
    await r.ready(d)
    const target = canvas(d.width * scale, d.height * scale)
    const sound = d.items.some((i) => i.type === 'motion' && active(i, time))
      ? await mix(r, d, Math.max(0, time - 0.05), 0.12)
      : undefined
    movieFrame(
      painter,
      d,
      time,
      typeof VideoDecoder === 'undefined' ? await nativeStills(r, d, time, opened) : await media.read(0),
      target,
      sound ? spectrumAt(sound, Math.min(0.05, time)) : undefined,
    )
    return target
  } finally {
    for (const element of opened) releaseMedia(element)
    await media.close()
  }
}
export async function encodeMovie(
  r: Resources,
  d: Doc,
  cfg: OutputConfig,
  signal: AbortSignal,
  progress: (value: number, message: string) => void,
  // With a file, the movie is written there and no blob is returned.
  save?: SaveTo,
) {
  const { width, height, fps, format, mbps, from, to } = cfg
  const count = Math.max(1, Math.round((to - from) * fps))
  const estimate = ((count / fps) * mbps * 1e6) / 8
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    width % 2 ||
    height % 2 ||
    width * height > 16777216
  )
    throw Error('Use even frame dimensions up to 16 megapixels.')
  const mp4 = format === 'MP4',
    bitrate = Math.round(mbps * 1e6)
  const candidates: VideoCodec[] = mp4 ? [mp4Codecs[cfg.codec || 'H.264']] : ['vp9', 'vp8']
  let codec: VideoCodec | undefined
  for (const c of candidates)
    if (await canEncodeVideo(c, { width, height, bitrate, frameRate: fps })) {
      codec = c
      break
    }
  if (!codec)
    throw Error(
      'Your browser cannot encode ' +
        (mp4 && cfg.codec ? cfg.codec + ' ' : '') +
        format +
        ' at this size. Try a smaller frame or another format in an up-to-date Chromium browser over HTTPS.',
    )
  progress(0, 'Loading sources…')
  const sound = audioInRange(d, from, to).length > 0
  const audio = sound && cfg.audio ? await audioEncoder(mp4 ? 'aac' : 'opus') : undefined
  const motion = sound && d.items.some((i) => i.type === 'motion' && !i.hidden)
  const target = canvas(width, height),
    paint = new Painter(r)
  const size = cfg.frame && innerSize(d, width, height, cfg.frame.fit),
    inner = size ? canvas(size.w, size.h) : target
  const destination = await openDestination(estimate, save)
  const output = new Output({
    format: mp4
      ? new Mp4OutputFormat({ fastStart: destination.disk ? false : 'in-memory' })
      : new WebMOutputFormat(),
    target: destination.target,
  })
  const video = new CanvasSource(target, { codec, bitrate, keyFrameInterval: 2 })
  output.addVideoTrack(video, { frameRate: fps })
  if (audio) output.addAudioTrack(audio)
  const frames = new Frames(r, d, from, fps, count)
  let thumb = ''
  try {
    await r.ready(d)
    signal.throwIfAborted()
    await output.start()
    const batch = fps * 3
    const held: Held = new Map()
    let last = 0
    for (let first = 0; first < count; first += batch) {
      signal.throwIfAborted()
      const next = Math.min(count, first + batch),
        offset = first / fps
      const samples =
        audio || motion ? await mix(r, d, from + offset, (next - first) / fps, signal, held) : undefined
      async function writeVideo() {
        for (let n = first; n < next; n++) {
          signal.throwIfAborted()
          const media = await frames.read(n),
            t = from + n / fps
          const data = motion && samples ? spectrumAt(samples, n / fps - offset) : undefined
          movieFrame(paint, d, t, media, inner, data)
          if (cfg.frame) putInFrame(target, inner, cfg.frame)
          if (n === Math.min(Math.round(0.75 * fps), count - 1)) thumb = mini(target, width, height)
          await video.add(n / fps, 1 / fps)
          if (performance.now() - last > 100 || n === count - 1) {
            last = performance.now()
            progress((n + 1) / count, 'Frame ' + (n + 1) + ' / ' + count)
            await new Promise<void>((resolve) => setTimeout(resolve, 0))
          }
        }
      }
      // Keep the two encoders close together in time for bounded muxer buffering.
      await Promise.all([audio && samples ? audio.add(samples) : Promise.resolve(), writeVideo()])
    }
    video.close()
    audio?.close()
    progress(1, 'Finalizing ' + format + '…')
    await output.finalize()
    return {
      blob: await destination.finish(mp4 ? 'video/mp4' : 'video/webm'),
      thumb,
    }
  } catch (e) {
    await destination.discard()
    if (output.state === 'started') await output.cancel().catch(() => {})
    throw e
  } finally {
    await frames.close()
    paint.clear()
  }
}

// A freeze is an independent still of the ungraded source, so all clip
// transforms and adjustments stay editable and resolution is retained.
export async function sourceStill(r: Resources, src: Source, t: number) {
  const input = inputFile(await videoFile(r.files, src))
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('This browser cannot decode the source frame.')
    const first = await track.getFirstTimestamp(),
      start = await fileStart(input)
    const hit = await new CanvasSink(track, { alpha: true }).getCanvas(Math.max(first, start + t + frameSlack))
    if (!hit) throw Error('Frame missing. Try moving the playhead one frame earlier.')
    const c = canvas(hit.canvas.width, hit.canvas.height)
    c.getContext('2d')!.drawImage(hit.canvas, 0, 0)
    return c
  } finally {
    input.dispose()
  }
}
