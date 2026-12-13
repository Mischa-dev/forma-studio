import type { CanvasSink, WrappedCanvas } from 'mediabunny'
import type { FlowRequest, FlowResponse } from './flow'
import { canvas, draw } from '../suite/media'

// Walk actual media timestamps rather than assuming a constant camera rate.
// Never cross the clip's out point to invent an in-between after a trim.
export async function* flowFrames(
  sink: CanvasSink,
  stamps: Iterable<number>,
  stop: number,
): AsyncGenerator<WrappedCanvas | null, void, unknown> {
  let worker: Worker | undefined
  let iterator: ReturnType<CanvasSink['canvases']> | undefined,
    first: WrappedCanvas | undefined,
    second: WrappedCanvas | undefined
  let current = -Infinity
  let surface: HTMLCanvasElement | undefined
  try {
    for (const time of stamps) {
      if (!first) {
        first = (await sink.getCanvas(time)) ?? undefined
        if (!first) {
          yield null
          continue
        }
        iterator = sink.canvases(first.timestamp + 0.000001, stop)
      }
      // Consume at most to the requested sample plus a single future frame.
      for (;;) {
        if (!second && iterator) {
          const got = await iterator.next()
          if (got.done) iterator = undefined
          else {
            if (got.value.timestamp <= first.timestamp + 1e-7) continue
            second = got.value
          }
        }
        if (!second || second.timestamp > time + 1e-7) break
        first = second
        second = undefined
      }
      if (
        !second ||
        second.timestamp >= stop - 1e-7 ||
        time - first.timestamp < 0.00001 ||
        second.timestamp - first.timestamp > 0.3 ||
        time >= first.timestamp + first.duration + 0.001
      ) {
        yield first
        continue
      }
      const { width, height } = first.canvas
      if (width * height > 2500000 || second.canvas.width !== width || second.canvas.height !== height)
        throw Error('Use a constant frame size up to 2.5 MP, or turn off optical flow on this clip.')
      if (!surface || surface.width !== width || surface.height !== height) surface = canvas(width, height)
      const context = draw(surface, true)
      const transfer: Transferable[] = []
      const req: FlowRequest = {
        width,
        height,
        at: (time - first.timestamp) / (second.timestamp - first.timestamp),
      }
      if (current !== first.timestamp) {
        const read = (pic: WrappedCanvas) => {
          context.clearRect(0, 0, width, height)
          context.drawImage(pic.canvas, 0, 0)
          const pixels = context.getImageData(0, 0, width, height).data
          transfer.push(pixels.buffer)
          return pixels
        }
        req.a = read(first)
        req.b = read(second)
        current = first.timestamp
      }
      const task = (worker ??= new Worker(new URL('./flow.worker.ts', import.meta.url), { type: 'module' }))
      const pixels = await new Promise<Uint8ClampedArray>((resolve, reject) => {
        task.onerror = () => reject(Error('The optical flow worker could not start.'))
        task.onmessage = ({ data }: MessageEvent<FlowResponse>) =>
          data.pixels
            ? resolve(data.pixels)
            : reject(Error(data.error || 'Unable to create this intermediate frame.'))
        task.postMessage(req, transfer)
      })
      context.putImageData(
        new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), width, height),
        0,
        0,
      )
      yield { ...first, canvas: surface, timestamp: time }
    }
  } finally {
    worker?.terminate()
    if (surface) surface.width = surface.height = 1
    await iterator?.return()
  }
}
