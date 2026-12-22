import { type Doc, type Source, type Item, type Point, clamp, round, timecode, fit } from '../suite/model'
import { type Resources, openVideo, when, releaseMedia, canvas, draw } from '../suite/media'
import { type Ctx } from '../suite/render'
import { type ShotPlan } from '../suite/shotPlan'

export const isClip = (i: Item) => i.type === 'audio' || i.type === 'video'
export const cue = (d: Doc) => {
  const item = d.items.find((i) => i.id === d.score?.item && i.type === 'audio')
  const src = item && d.sources.find((s) => s.id === item.source)
  const { repeat = false, fade = 0 } = d.score || {}
  if (!item || !src || src.duration <= item.offset) return
  const sound: NonNullable<ShotPlan['soundtrack']> = {
    name: item.name,
    offset: item.offset,
    duration: Math.min(src.duration - item.offset, item.duration),
    volume: Math.min(1, item.volume),
    repeat,
    fade,
    project: src.project,
  }
  return { item, src, sound }
}
export function cardTrim(i: Item, s: Source, from: number, to: number) {
  const start = clamp(from, 0, Math.max(0, s.duration - 0.05)),
    end = Math.min(s.duration, Math.max(start + 0.05, to))
  return { offset: round(start, 6), duration: Math.max(0.001, round(end - start, 6)) }
}
export function soundtrackLevel(sound: NonNullable<ShotPlan['soundtrack']>, time: number, total: number) {
  const tail = sound.repeat ? total : Math.min(total, sound.duration)
  const volume = sound.volume * (sound.fade ? clamp((tail - time) / sound.fade, 0, 1) : 1)
  return {
    at: sound.offset + (sound.repeat ? time % sound.duration : Math.min(sound.duration, time)),
    volume,
    active: time < tail,
  }
}
export async function videoPicture(v: HTMLVideoElement, t: number, max = 960) {
  const at = clamp(t, 0, Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.01) : 86400)
  if (v.readyState < 1) await when(v, 'loadedmetadata')
  if (Math.abs(v.currentTime - at) > 0.0001 || v.seeking) {
    v.currentTime = at
    if (v.seeking) await when(v, 'seeked')
  }
  if (v.readyState < 2) await when(v, 'loadeddata')
  if (!v.videoWidth) throw Error('That frame couldn’t be read. Move a little along the video and try again.')
  const dim = fit(v.videoWidth, v.videoHeight, max, max)
  const c = canvas(dim.w, dim.h)
  draw(c).drawImage(v, 0, 0, c.width, c.height)
  return c
}
// Posters use range playback, even for hosted media. Keep at most 36 MP per
// board in memory and limit concurrent media decoders when many cards open.
type Posters = {
  images: Map<string, HTMLCanvasElement>
  requests: Map<string, Promise<void>>
  pixels: number
}
const posters = new WeakMap<Resources, Posters>()
const key = (i: Item) => i.source + ':' + (i.poster || 0)
export async function loadPosters(r: Resources, d: Doc) {
  let state = posters.get(r)
  if (!state) {
    state = { images: new Map(), requests: new Map(), pixels: 0 }
    posters.set(r, state)
  }
  const queue = d.items.filter((i) => i.type === 'video' && !i.hidden && i.source)
  async function read(i: Item, s: Source, state: Posters) {
    const video = openVideo(await r.files.url(s))
    try {
      const image = await videoPicture(
        video,
        i.poster || 0,
        Math.min(960, Math.sqrt(34e6 / Math.max(1, queue.length))),
      )
      state.images.set(key(i), image)
      state.pixels += image.width * image.height
      for (const [id, c] of state.images) {
        if (state.pixels <= 36e6) break
        state.images.delete(id)
        state.pixels -= c.width * c.height
      }
    } finally {
      releaseMedia(video)
    }
  }
  let cursor = 0
  const run = async () => {
    while (cursor < queue.length) {
      const i = queue[cursor++],
        s = d.sources.find((s) => s.id === i.source)
      if (!s || state!.images.has(key(i))) continue
      if (!state!.requests.has(key(i))) {
        state!.requests.set(
          key(i),
          read(i, s, state!).finally(() => state!.requests.delete(key(i))),
        )
      }
      await state!.requests.get(key(i))?.catch(() => {})
    }
  }
  await Promise.all([run(), run()])
}
export function label(
  g: Ctx,
  value: string,
  x: number,
  y: number,
  w: number,
  size: number,
  color: string,
  mono = false,
) {
  g.fillStyle = color
  g.font = (mono ? '500 ' : '600 ') + size + 'px "' + (mono ? 'IBM Plex Mono' : 'Inter Variable') + '"'
  while (value.length && g.measureText(value).width > w) value = value.slice(0, -1)
  g.textBaseline = 'middle'
  g.fillText(value, x, y)
}
export function mediaCard(g: Ctx, i: Item, d: Doc, r: Resources, screen: boolean) {
  const s = d.sources.find((s) => s.id === i.source),
    { w, h } = i
  if (!s) return
  const image = i.type === 'video' ? posters.get(r)?.images.get(key(i)) : undefined
  const a = i.type === 'audio',
    score = d.score?.item === i.id
  const color = a ? (score ? '#c0fa6f' : '#7be4c8') : '#b69ffc'
  const { size, info, pad } = barSize(i)
  g.save()
  g.beginPath()
  g.roundRect(0, 0, w, h, Math.min(i.radius ?? 15, h / 8, w / 8))
  g.clip()
  g.fillStyle = '#15181d'
  g.fillRect(0, 0, w, h)
  if (a) {
    const peaks = s.peaks || []
    const height = h - info - pad * 1.2,
      bar = Math.max(0.25, w / 240)
    g.fillStyle = score ? '#273326' : '#173330'
    g.fillRect(0, 0, w, h - info)
    if (peaks.length) {
      const start = i.offset / s.duration,
        end = (i.offset + i.duration) / s.duration
      for (let n = 0; n < 240; n++) {
        const value = peaks[Math.floor((n * peaks.length) / 240)] || 0
        g.fillStyle = n / 240 < start || n / 240 > end ? '#49575c' : color
        const tall = Math.max(1, value * height)
        g.fillRect(n * bar, (h - info - tall) / 2, bar * 0.69, tall)
      }
    } else label(g, 'AUDIO', pad, (h - info) / 2, w - size * 3, size * 0.86, color, true)
  } else if (image) {
    const ph = screen ? h - info : h
    const k = Math.max(w / image.width, ph / image.height)
    g.drawImage(
      image,
      (w - k * image.width) / 2,
      (ph - k * image.height) / 2,
      k * image.width,
      k * image.height,
    )
    if (!screen) {
      g.restore()
      return
    }
  } else label(g, 'VIDEO', pad, (h - info) / 2, w - size * 3, size * 0.86, color, true)
  g.fillStyle = '#17191d'
  g.fillRect(0, h - info, w, info)
  const mid = h - info / 2
  playMark(g, i, color)
  const time = timecode(i.duration, d.fps, false)
  label(g, time, w - 4.1 * size, mid, size * 4, 0.68 * size, color, true)
  label(g, i.name, pad + size * 1.98, mid, w - 7.4 * size, size * 0.8, '#f0f0f2')
  if (score) {
    g.fillStyle = '#131815'
    g.beginPath()
    g.roundRect(pad * 0.61, pad * 0.61, 6.45 * size, 1.04 * size, size * 0.15)
    g.fill()
    label(g, 'SOUNDTRACK', pad, pad * 0.61 + 0.51 * size, 6 * size, size * 0.7, color, true)
  }
  g.restore()
}
export function playButton(i: Item, p: Point) {
  const { size, pad } = barSize(i)
  return Math.hypot(p.x - pad - size * 0.7, p.y - i.h + size * 1.25) < size * 1.2
}
/** The strip along the bottom of a card that plays or opens something. */
export function barSize(i: Pick<Item, 'w' | 'h'>) {
  const size = Math.min(24, i.w * 0.047, i.h * 0.117)
  return { size, info: size * 2.5, pad: Math.min(size * 0.86, i.h * 0.12) }
}
export function playMark(g: Ctx, i: Item, color: string) {
  const { size, info, pad } = barSize(i)
  const radius = size * 0.7,
    mid = i.h - info / 2
  g.fillStyle = color
  g.beginPath()
  g.arc(pad + radius, mid, radius, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#101317'
  g.beginPath()
  g.moveTo(pad + 0.8 * radius, mid - 0.42 * radius)
  g.lineTo(pad + 1.47 * radius, mid)
  g.lineTo(pad + 0.8 * radius, mid + 0.42 * radius)
  g.fill()
}
