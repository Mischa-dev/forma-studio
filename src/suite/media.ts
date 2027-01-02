import { noteDownload } from '../demo/flag'
import { creditOf } from './credit'
import { openable } from '../convertMedia'
import { ObjectMatte, matteMime } from './objectMatte'
import type { Files } from './storage'
import { adoptFonts } from './fonts'
import { looksOf } from './richText'
import { fromWide, nearest, paper, paperSettings } from './paper'
import { type Source, type Doc, type Item, nano, round, clamp, fit, item, isBuiltinFont, mediaMimes, allItems, mediaOf } from './model'

export function canvas(w = 1, h = 1) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}
export function draw(c: HTMLCanvasElement, read = false) {
  const ctx = c.getContext('2d', read ? { ...paperSettings(), willReadFrequently: true } : paperSettings())
  if (!ctx) throw Error('Canvas ran out of memory. Try a smaller size.')
  return ctx
}
export function encode(c: HTMLCanvasElement, mime = 'image/png', quality = 0.95) {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob(
      (b) => (b ? resolve(b) : reject(Error('Cannot export this size. Try a smaller image.'))),
      mime,
      quality,
    ),
  )
}
export function safeFilename(s: string) {
  return (
    s
      .replace(/[\x00-\x1f\\/?%*:|"<>]/g, '-')
      .trim()
      .slice(0, 120) || 'Forma'
  )
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.download = safeFilename(name)
  a.href = URL.createObjectURL(blob)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  noteDownload(name)
}
export function mini(c: CanvasImageSource, w: number, h: number, max = 240) {
  const size = fit(w, h, max, max)
  const surface = canvas(size.w, size.h)
  draw(surface).drawImage(c, 0, 0, surface.width, surface.height)
  return surface.toDataURL('image/webp', 0.8)
}
export function getPeaks(b: AudioBuffer, count = 1800) {
  const n = Math.min(b.length, count),
    peaks: number[] = []
  const block = Math.ceil(b.length / n),
    channels = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))
  for (let i = 0; i < b.length; i += block) {
    let p = 0
    const step = Math.max(1, Math.floor(block / 512))
    for (const channel of channels)
      for (let j = i; j < Math.min(i + block, b.length); j += step) p = Math.max(p, Math.abs(channel[j]))
    peaks.push(round(Math.min(1, p)))
  }
  return peaks
}
export async function loadImage(url: string) {
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch {
    throw Error('Could not read the image. Try a PNG, JPEG or WebP.')
  }
  if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 100e6)
    throw Error('This picture is over 100 megapixels. Save a smaller copy, then try again.')
  return img
}
export function when(media: HTMLMediaElement, name: string, timeout = 20000) {
  return new Promise<void>((resolve, reject) => {
    const end = (ok: boolean) => {
      clearTimeout(timer)
      media.removeEventListener(name, finish)
      media.removeEventListener('error', fail)
      ok ? resolve() : reject(Error('This browser can’t play this file. Try an H.264 MP4 for video, or a WAV or MP3 for sound.'))
    }
    const finish = () => end(true),
      fail = () => end(false),
      timer = window.setTimeout(fail, timeout)
    media.addEventListener(name, finish, { once: true })
    media.addEventListener('error', fail, { once: true })
  })
}
export function openVideo(url: string) {
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  video.muted = true
  video.src = url
  return video
}
export function releaseMedia(media: HTMLMediaElement) {
  media.pause()
  media.removeAttribute('src')
  media.load()
}
const extensions: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  bmp: 'image/bmp',
  gif: 'image/gif',
  avif: 'image/avif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  ogv: 'video/ogg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
}
export function mimeOf(file: File) {
  const type = file.type.split(';')[0].toLowerCase()
  return mediaMimes.has(type) ? type : extensions[file.name.split('.').at(-1)!.toLowerCase()] || ''
}
export const pictureAccept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp,image/heic,image/heif,.heic,.heif'
export const boardAccept = pictureAccept + ',audio/*,video/*,.mov,.m4v'
export const videoAccept = boardAccept + ',.srt,.vtt,.lrc'
export function sourceItem(src: Source, doc: Doc, props: Partial<Item> = {}) {
  const type = src.mime.split('/')[0] as 'video' | 'image' | 'audio'
  const size = fit(src.width || doc.width, src.height || doc.height, doc.width, doc.height)
  return item(type, src.name, {
    x: doc.width / 2,
    y: doc.height / 2,
    ...size,
    source: src.id,
    duration: src.duration || 4,
    ...props,
  })
}

export class Resources {
  readonly links = new WeakMap<File, NonNullable<Source['project']>>()
  readonly images = new Map<string, HTMLImageElement>()
  readonly sounds = new Map<string, AudioBuffer>()
  readonly thumbs = new Map<string, string>()
  readonly mattes = new Map<string, ObjectMatte>()
  /** Runs when text drawn earlier may have used a stand-in font. */
  fontsChanged?: () => void
  private typeset = new Set<string>()
  private loading = new Map<string, Promise<void>>()
  private decoding = new Map<string, Promise<AudioBuffer>>()
  private decoder?: OfflineAudioContext
  constructor(readonly files: Files) {}
  private async decode(blob: Blob) {
    this.decoder ??= new OfflineAudioContext(2, 1, 48000)
    return this.decoder.decodeAudioData(await blob.arrayBuffer())
  }
  private keepSound(id: string, data: AudioBuffer) {
    this.sounds.set(id, data)
    let bytes = 0
    for (const [key, v] of Array.from(this.sounds.entries()).reverse()) {
      bytes += v.numberOfChannels * v.length * 4
      if (bytes > 300 * 1024 ** 2 && key !== id) this.sounds.delete(key)
    }
    return data
  }
  async audio(src: Source) {
    const old = this.sounds.get(src.id)
    if (old) return old
    const running = this.decoding.get(src.id)
    if (running) return running
    const request = this.files
      .blob(src)
      .then((blob) => this.decode(blob))
      .then((buf) => this.keepSound(src.id, buf))
      .finally(() => this.decoding.delete(src.id))
    this.decoding.set(src.id, request)
    return request
  }
  async add(picked: File) {
    const file = await openable(picked)
    const mime = mimeOf(file)
    if (!mime) throw Error('Forma can’t use “' + file.name + '” here. Try a picture, sound or video.')
    if (!file.size || file.size > 2 ** 31) throw Error('Choose a nonempty media file under 2 GB.')
    const src: Source = {
      id: nano(),
      name: file.name.slice(0, 240),
      ...(creditOf(picked)?{credit:creditOf(picked)}:{}),
      width: 0,
      height: 0,
      duration: 0,
      mime,
      bytes: file.size,
    }
    const blob = file.type !== mime ? file.slice(0, file.size, mime) : file
    const link = this.links.get(picked)
    if (link) src.project = link
    this.files.add(src, blob)
    if (mime.startsWith('image/')) {
      const img = await this.image(src)
      src.width = img.naturalWidth
      src.height = img.naturalHeight
    } else {
      const video = mime.startsWith('video/')
      const url = await this.files.url(src)
      const media = video ? openVideo(url) : new Audio(url)
      try {
        if (media.readyState < 1) await when(media, 'loadedmetadata')
        if (video && media instanceof HTMLVideoElement) {
          src.width = media.videoWidth
          src.height = media.videoHeight
          if (!src.width) throw Error('This browser can’t play this kind of video. Convert it to an H.264 MP4, then try again.')
          if (media.readyState < 2) await when(media, 'loadeddata')
          this.thumbs.set(src.id, mini(media, src.width, src.height))
        }
        if (Number.isFinite(media.duration)) src.duration = round(media.duration, 6)
      } finally {
        releaseMedia(media)
      }
      // Preserve streaming on large media. Audio for the final mix is decoded only when requested.
      if (src.duration < 600 && file.size < 130 * 1024 ** 2) {
        try {
          const audio = await this.audio(src)
          src.hasAudio = true
          src.peaks = getPeaks(audio)
          if (!src.duration || !video) src.duration = round(audio.duration, 6)
        } catch {
          if (video) {
            const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny')
            const demux = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
            try {
              src.hasAudio = !!(await demux.getPrimaryAudioTrack())
            } catch {
            } finally {
              demux.dispose()
            }
          }
        }
      }
      if (!src.duration) {
        const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny')
        const demux = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
        try {
          src.duration = (await demux.computeDuration()) - Math.max(0, await demux.getFirstTimestamp())
        } finally {
          demux.dispose()
        }
      }
      if (!video) src.hasAudio = true
      if (!(src.duration >= 0.001 && src.duration <= 86400 && src.width <= 65536 && src.height <= 65536))
        throw Error('Could not read this duration. Try a standard MP4, WebM, WAV or MP3 file.')
    }
    return src
  }
  discard(id: string) {
    this.files.discard(id)
    this.images.delete(id)
    this.sounds.delete(id)
    this.mattes.delete(id)
    this.thumbs.delete(id)
  }
  async image(src: Source) {
    if (!this.images.has(src.id)) await this.load(src)
    const img = this.images.get(src.id)
    if (!img) throw Error('“' + src.name + '” couldn’t be opened. Use File → Replace media to choose it again.')
    return img
  }
  private async fetchMatte(src: Source) {
    this.mattes.set(src.id, await ObjectMatte.read(await this.files.blob(src)))
  }
  private async fetchImage(src: Source) {
    const img = await loadImage(await this.files.url(src))
    this.images.set(src.id, img)
    this.thumbs.set(src.id, mini(img, img.naturalWidth, img.naturalHeight))
  }
  async load(src: Source) {
    const matte = src.mime === matteMime
    if (matte ? this.mattes.has(src.id) : this.images.has(src.id) || !src.mime.startsWith('image/')) return
    if (!this.loading.has(src.id))
      this.loading.set(
        src.id,
        (matte ? this.fetchMatte(src) : this.fetchImage(src)).finally(() => this.loading.delete(src.id)),
      )
    return this.loading.get(src.id)!
  }
  async loadFonts(d: Doc) {
    await adoptFonts(d, this.files)
    const styles = new Map(allItems(d.items)
        .filter((i) => i.text)
        .flatMap(looksOf)
        .map((i) => [fontFor(i), i.font]),
    )
    const fresh = [...styles].filter(([style]) => !this.typeset.has(style) || !document.fonts.check(style))
    if (!fresh.length) return
    await Promise.all(
      fresh.map(async ([style, family]) => {
        const loaded = document.fonts.load(style)
        // Text in a damaged added font still shows, in the stand-in.
        await (family && !isBuiltinFont(family) ? loaded.catch(() => []) : loaded)
        this.typeset.add(style)
      }),
    )
    this.fontsChanged?.()
  }
  async ready(d: Doc) {
    const used = new Set(allItems(d.items).flatMap(mediaOf))
    await Promise.all(d.sources.filter((s) => used.has(s.id)).map((src) => this.load(src)))
    await this.loadFonts(d)
  }
}
export function fontFor(i: Item, size = i.size || 48) {
  return (
    (i.italic ? 'italic ' : '') +
    (i.weight || 400) +
    ' ' +
    size +
    'px "' +
    (i.font || 'Inter Variable') +
    // An added font may be missing here. Fall back to one that every device has.
    (i.font && !isBuiltinFont(i.font) ? '", "Inter Variable' : '') +
    '", sans-serif'
  )
}
export function rgb(color: string) {
  const v = Number.parseInt(nearest(color).slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
export function colorHex(r: number, g: number, b: number) {
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.round(clamp(v, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function sample(c: HTMLCanvasElement, x: number, y: number) {
  const p = draw(c).getImageData(
    clamp(Math.floor(x), 0, c.width - 1),
    clamp(Math.floor(y), 0, c.height - 1),
    1,
    1,
  ).data
  if (paper().space === 'display-p3') return fromWide([p[0] / 255, p[1] / 255, p[2] / 255])
  return colorHex(p[0], p[1], p[2])
}
