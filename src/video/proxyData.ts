import type { Source } from '../suite/model'
export type InputFile = Blob | string
export const proxySizes = [426, 640, 960, 1280] as const
export type ProxySize = (typeof proxySizes)[number]
export type PreviewVideo = {
  blob: Blob
  width: number
  height: number
  codec: string
  created: number
  fingerprint: string
  audio: boolean
}
export type ProxyTask = { data: InputFile; limit: ProxySize; src: Source }
export type ProxyReport = { progress: number } | { error: string } | { video: PreviewVideo }

export const proxyFingerprint = (src: Source) =>
  [1, src.id, src.mime, src.bytes, src.width, src.height, src.duration, src.builtin || ''].join(':')
export function proxyDimensions({ width, height }: Pick<Source, 'width' | 'height'>, limit: ProxySize) {
  const scale = Math.min(1, limit / Math.max(1, width, height))
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}
export function proxyBudget(src: Source, limit: ProxySize) {
  const { width, height } = proxyDimensions(src, limit)
  const bitrate = Math.round(Math.min(3600000, Math.max(460000, width * height * 4.4)))
  return {
    width,
    height,
    bitrate,
    bytes: Math.ceil(src.duration * (bitrate + (src.hasAudio === false ? 0 : 128000)) * 0.13),
  }
}
export const maxProxyBytes = 512 * 1024 ** 2
// Muxers seek back to write duration, index and track metadata. Immutable Blob
// slices keep the backing video chunks out of the JavaScript heap on browsers
// which support disk-backed blobs. Each write can replace an earlier range.
export class PreviewTarget {
  private result = new Blob()
  write({ position, data }: { position: number; data: Uint8Array<ArrayBuffer> }) {
    const n = this.result.size
    if (position < 0 || position + data.length > maxProxyBytes || position > n + 16 * 1024 ** 2)
      throw Error('The preview exceeds 512 MB. Try a smaller proxy size.')
    const prefix = position === n ? this.result : this.result.slice(0, position)
    const next: BlobPart[] = [prefix]
    if (position > n) next.push(new Uint8Array(position - n))
    next.push(data)
    if (position + data.length < n) next.push(this.result.slice(position + data.length))
    this.result = new Blob(next)
  }
  file(type: string) {
    return this.result.slice(0, this.result.size, type)
  }
}
