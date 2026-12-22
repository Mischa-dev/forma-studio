import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { type Doc } from '../suite/model'
import { type Resources, canvas, draw, mini } from '../suite/media'
import { Painter } from '../suite/render'
import { spectrumAt } from '../suite/analysis'
import { movieFrame } from './composite'
import { Frames } from './encode'
import { changes } from './gifFrames'
import { mix } from './mix'
import { gifLimit } from './destinations'

export type GifConfig = { width: number; height: number; fps: number; from: number; to: number }
export async function encodeGif(
  r: Resources,
  d: Doc,
  { width, height, fps, from, to }: GifConfig,
  signal: AbortSignal,
  progress: (value: number, message: string) => void,
) {
  if (to - from > gifLimit + 1e-6)
    throw Error('A GIF can be up to ' + gifLimit + ' seconds long. Set a shorter in and out.')
  const count = Math.max(1, Math.round((to - from) * fps))
  const target = canvas(width, height),
    ctx = draw(target, true),
    paint = new Painter(r),
    frames = new Frames(r, d, from, fps, count),
    gif = GIFEncoder()
  const shown = new Uint8ClampedArray(width * height * 4)
  const motion = d.items.some((i) => i.type === 'motion' && !i.hidden)
  let thumb = '',
    last = 0,
    sound: AudioBuffer | undefined
  try {
    await r.ready(d)
    if (motion) sound = await mix(r, d, from, to - from, signal)
    for (let n = 0; n < count; n++) {
      signal.throwIfAborted()
      const t = from + n / fps
      movieFrame(paint, d, t, await frames.read(n), target, sound && spectrumAt(sound, n / fps))
      // GIF has no soft edges, so anything see-through sits on black.
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, width, height)
      ctx.restore()
      const { data } = ctx.getImageData(0, 0, width, height)
      const { kept, fresh } = changes(data, shown, !n)
      // One color is kept back to mean "leave this pixel alone".
      const palette = fresh.length ? quantize(fresh, 255, { format: 'rgb565' }) : [[0, 0, 0]]
      const clear = palette.length,
        index = new Uint8Array(kept.length).fill(clear)
      if (fresh.length) {
        const colors = applyPalette(fresh, palette, 'rgb565')
        for (let k = 0, c = 0; k < kept.length; k++) if (!kept[k]) index[k] = colors[c++]
      }
      gif.writeFrame(index, width, height, {
        palette: [...palette, [0, 0, 0]],
        delay: 1000 / fps,
        repeat: 0,
        transparent: n > 0,
        transparentIndex: clear,
        dispose: 1,
      })
      if (n === Math.min(count - 1, Math.round(fps * 0.75))) thumb = mini(target, width, height)
      if (performance.now() - last > 100 || n === count - 1) {
        last = performance.now()
        progress((n + 1) / count, 'Frame ' + (n + 1) + ' / ' + count)
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    }
    gif.finish()
    return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), thumb }
  } finally {
    await frames.close()
    paint.clear()
  }
}
