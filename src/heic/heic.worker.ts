import { decodeHeic, profiled } from './decode'

self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  try {
    const photo = await decodeHeic(new Uint8Array(await file.arrayBuffer()))
    const space = photo.wide ? 'display-p3' : 'srgb'
    const c = new OffscreenCanvas(photo.width, photo.height),
      ctx = c.getContext('2d', { colorSpace: space })
    if (!ctx) throw Error('This photo needs more memory than the browser has left.')
    ctx.putImageData(new ImageData(photo.data, photo.width, photo.height, { colorSpace: space }), 0, 0)
    const type = photo.alpha ? 'image/png' : 'image/jpeg'
    let blob = await c.convertToBlob({ type, quality: 0.95 })
    // The numbers were kept as the camera wrote them, so its own profile still describes them.
    if (!photo.alpha && photo.profile)
      blob = new Blob(profiled(new Uint8Array(await blob.arrayBuffer()), photo.profile), { type })
    self.postMessage({ blob })
  } catch (e) {
    self.postMessage({ error: e instanceof Error && /\.$/.test(e.message) ? e.message : '' })
  }
}
