import { home } from '../home'
import { openable } from '../convertMedia'
import type { Project } from '../model'
import { type Doc, validID } from './model'
import { canvas, draw, encode } from './media'
import { savePreview } from './storage'

export const previewURL = (id: string, stamp: string) => '/api/covers/' + id + '?v=' + stamp
type Source = HTMLCanvasElement | ImageBitmap
export async function previewBlob(src: Source) {
  if (!src.width || !src.height) throw Error('No preview available.')
  const ratio = Math.min(1, 640 / src.width, 448 / src.height)
  const out = canvas(src.width * ratio, src.height * ratio)
  const c = draw(out)
  c.fillStyle = '#18191c'
  c.fillRect(0, 0, out.width, out.height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(src, 0, 0, out.width, out.height)
  const file = await encode(out, 'image/jpeg', 0.83)
  return file.size > 172032 ? encode(out, 'image/jpeg', 0.58) : file
}
export async function sendPreview(
  id: string,
  mode: 'auto' | 'custom' | 'reset',
  file?: Blob,
  revision = 0,
  keepalive = true,
) {
  if (!validID(id)) return
  if (!home.hosted) {
    if (file) await savePreview(id, file)
    return
  }
  const response = await fetch('/api/covers/' + id, {
    method: 'POST',
    headers: { 'X-Forma': 'studio', 'X-Cover': mode, 'X-Revision': String(revision) },
    body: file,
    keepalive: keepalive && !!file && file.size < 56000,
  })
  if (!response.ok) throw Error('Could not update the preview. Check your access and try again.')
}
export async function customCover(id: string, picked: File) {
  const file = await openable(picked)
  if (!/^(image\/(png|jpeg|webp|avif|gif|bmp))$/.test(file.type))
    throw Error('Choose a PNG, JPEG, WebP or another supported picture.')
  if (file.size > 64 * 1024 * 1024) throw Error('Choose a cover image under 64 MB.')
  const img = await createImageBitmap(file)
  try {
    await sendPreview(id, 'custom', await previewBlob(img))
  } finally {
    img.close()
  }
}

export async function visualCover(doc: Doc, render: () => Promise<HTMLCanvasElement | undefined>) {
  if (!doc.items.some((i) => !i.hidden)) return
  const src = await render()
  if (src) return previewBlob(src)
}

/** A miniature of the saved arrangement. No sample names or recording bytes are needed. */
export function musicCover(project: Project) {
  const shown = project.tracks.filter((t) => t.clips.length).slice(0, 9)
  if (!shown.length) return
  const w = 640,
    h = 348,
    c = canvas(w, h),
    g = draw(c)
  g.fillStyle = '#181a1e'
  g.fillRect(0, 0, w, h)
  const end = Math.max(1, ...shown.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
  const size = Math.min(89, (h - 40) / shown.length)
  const top = (h - size * shown.length) / 2
  const scale = (w - 40) / end
  g.fillStyle = '#24262b'
  for (let x = 20; x < w; x += Math.max(18, scale)) g.fillRect(x, 0, 1, h)
  for (const [idx, t] of shown.entries()) {
    const y = top + idx * size
    for (const clip of t.clips) {
      const x = 20 + clip.start * scale,
        w = Math.max(2, clip.duration * scale - 2),
        h = size - 4
      g.save()
      g.beginPath()
      g.roundRect(x, y, w, h, Math.min(5, w / 3))
      g.clip()
      g.fillStyle = t.color
      g.globalAlpha = t.mute || clip.muted ? 0.3 : 0.94
      g.fillRect(x, y, w, h)
      g.fillStyle = '#121317'
      g.globalAlpha = 0.64
      if (clip.peaks?.length) {
        const levels = clip.peaks
        for (let dx = 0; dx < w; dx += 1.5) {
          const height = Math.max(1, (h - 6) * levels[Math.floor((dx * levels.length) / w)])
          g.fillRect(x + dx, y + (h - height) / 2, 1.5, height)
        }
      } else if (clip.notes.length) {
        let low = 127,
          high = 0
        for (const n of clip.notes) {
          low = Math.min(low, n.pitch)
          high = Math.max(high, n.pitch)
        }
        for (const n of clip.notes) {
          const dy = high === low ? 0.5 : (high - n.pitch) / (high - low)
          g.fillRect(
            x + n.start * scale,
            y + 4 + dy * (h - 11),
            Math.max(2, n.duration * scale - 1),
            Math.min(5, h / 9),
          )
        }
      }
      g.restore()
    }
  }
  return c
}
