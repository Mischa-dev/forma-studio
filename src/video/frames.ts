import { sourceTime } from './speed'
import { fileStart, frameSlack, inputFile, videoFile } from './source'
import { Input, CanvasSink } from 'mediabunny'
import { type Item, type Source, type MaskWindow, type WindowKey, clamp } from '../suite/model'
import { canvas, draw, type Resources } from '../suite/media'
import { type Image, drawSource } from '../suite/render'
import { type Match, type Motion } from './tracker'
import type { Request, Result } from './tracker.worker'

export async function openClip(source: Source, i: Item, media: Resources) {
  let input: Input | undefined, sink: CanvasSink | undefined, image: Image | undefined
  let first = 0,
    start = 0,
    step = 0
  const time = (at: number) => Math.max(first, start + footage(at) + frameSlack)
  const close = () => input?.dispose()
  const footage = (at: number) => clamp(sourceTime(i, i.start + at), 0, Math.max(0, source.duration - 0.0002))
  function render(img: Image, limit: number) {
    const k = Math.min(1, limit / Math.max(i.w, i.h)),
      out = canvas(i.w * k, i.h * k)
    const g = draw(out, true)
    g.scale(out.width / i.w, out.height / i.h)
    g.imageSmoothingQuality = 'high'
    drawSource(g, i, img)
    return out
  }
  try {
    if (i.type === 'video') {
      input = inputFile(await videoFile(media.files, source))
      const track = await input.getPrimaryVideoTrack()
      if (!track || !(await track.canDecode()))
        throw Error('The clip needs browser video decoding for this tool.')
      first = await track.getFirstTimestamp()
      start = await fileStart(input)
      const { averagePacketRate: rate } = await track.computePacketStats(90)
      if (rate >= 1) step = 1 / rate
      sink = new CanvasSink(track, { width: Math.min(source.width || 1200, 1450), alpha: true, poolSize: 3 })
    } else {
      await media.load(source)
      image = media.images.get(source.id)
      if (!image) throw Error('A picture couldn’t be opened. Use File → Replace media to choose it again.')
    }
  } catch (e) {
    close()
    throw e
  }
  /** The uncropped picture, and when the footage starts to show it. */
  const whole = (picture: Image, timestamp: number) => ({
    picture,
    at: Math.max(0, timestamp - start),
    view: () => render(picture, 720),
  })
  return {
    close,
    footage,
    /** How long each picture of the footage lasts, or 0 when that isn't known. */
    step,
    /** Complete pictures at moments of the footage, in rising order. Use each before asking for the next. */
    async *whole(times: number[]): AsyncGenerator<Whole> {
      if (image) return yield whole(image, start + (times[0] || 0))
      for await (const p of sink!.canvasesAtTimestamps(
        times.map((t) => Math.max(first, start + t + frameSlack)),
      ))
        if (p) yield whole(p.canvas, p.timestamp)
    },
    async frame(at: number) {
      const picture = image || (await sink!.getCanvas(time(at)))?.canvas
      if (!picture) throw Error('Missing frame. Step back one frame.')
      return render(picture, 1000)
    },
    async *read(times: number[], signal: AbortSignal) {
      if (!sink) throw Error('Select a moving picture.')
      let n = 0
      for await (const picture of sink.canvasesAtTimestamps(times.map(time))) {
        if (signal.aborted) return
        if (!picture)
          throw Error('The next frame couldn’t be read. Move the playhead a little and try again.')
        yield { at: times[n++], img: render(picture.canvas, 540) }
      }
    },
  }
}
type Whole = { picture: Image; at: number; view: () => HTMLCanvasElement }
export type Reader = Awaited<ReturnType<typeof openClip>>
export async function runTrack(
  reader: Reader,
  mask: MaskWindow,
  from: WindowKey,
  motion: Motion,
  times: number[],
  signal: AbortSignal,
  update: (match: Match, frame: HTMLCanvasElement, n: number) => void,
) {
  const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' })
  let key = from
  // Only send the mask geometry needed for the region of interest. A long
  // track can have thousands of keys, unrelated to the current frame pair.
  const shape = { ...mask, keys: [from] }
  try {
    let index = 0
    for await (const { at, img } of reader.read(times, signal)) {
      if (signal.aborted) return
      const { width, height } = img
      const pixels = draw(img, true).getImageData(0, 0, width, height).data
      const data: Request = { pixels, width, height, at, key, mask: shape, motion }
      const reply = await new Promise<Result>((resolve, reject) => {
        const stop = () => resolve({})
        signal.addEventListener('abort', stop, { once: true })
        worker.onerror = (e) => {
          signal.removeEventListener('abort', stop)
          reject(Error(e.message || 'Tracking worker unavailable.'))
        }
        worker.onmessage = ({ data: q }: MessageEvent<Result>) => {
          signal.removeEventListener('abort', stop)
          resolve(q)
        }
        worker.postMessage(data, [pixels.buffer])
      })
      if (signal.aborted) return
      if (reply.error) throw Error(reply.error)
      if (!index++) continue
      if (!reply.match) return false
      key = reply.match.key
      update(reply.match, img, index - 1)
    }
    return true
  } finally {
    worker.terminate()
  }
}
