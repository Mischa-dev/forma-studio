import make from 'libheif-js/libheif-wasm/libheif-bundle.mjs'
import { incomplete } from './whole'

/** The part of libheif's C interface used here. Errors come back in the first argument. */
type Heif = {
  HEAPU8: Uint8Array
  _malloc(size: number): number
  _free(at: number): void
  _heif_context_alloc(): number
  _heif_context_free(context: number): void
  _heif_context_read_from_memory_without_copy(error: number, context: number, at: number, size: number, options: number): void
  _heif_context_get_primary_image_handle(error: number, context: number, handle: number): void
  _heif_image_handle_release(handle: number): void
  _heif_image_handle_get_width(handle: number): number
  _heif_image_handle_get_height(handle: number): number
  _heif_image_handle_has_alpha_channel(handle: number): number
  _heif_image_handle_get_raw_color_profile_size(handle: number): number
  _heif_image_handle_get_raw_color_profile(error: number, handle: number, to: number): void
  _heif_image_handle_get_nclx_color_profile(error: number, handle: number, to: number): void
  _heif_nclx_color_profile_free(profile: number): void
  _heif_decoding_options_alloc(): number
  _heif_decoding_options_free(options: number): void
  _heif_decode_image(error: number, handle: number, to: number, space: number, chroma: number, options: number): void
  _heif_image_get_plane_readonly(image: number, channel: number, stride: number): number
  _heif_image_release(image: number): void
}
export type Photo = {
  width: number
  height: number
  /** Red, green, blue and alpha as they were saved, in the photo's own colors. */
  data: Uint8ClampedArray<ArrayBuffer>
  alpha: boolean
  /** The color profile inside the photo. */
  profile?: Uint8Array<ArrayBuffer>
  /** Display P3, the wider color that iPhones use. */
  wide: boolean
}

const RGB = 1,
  RGBA = 11,
  interleaved = 10,
  /** Where `strict_decoding` sits in `heif_decoding_options`. Later versions only add to its end. */
  strict = 21
export const largest = 100e6

let ready: Promise<Heif> | undefined
/** Open the main photo of a HEIC file, turned the way it was taken. */
export async function decodeHeic(file: Uint8Array): Promise<Photo> {
  const heif = await (ready ??= Promise.resolve(make() as Heif))
  // Results are written here: an error, then one address, then one number.
  const out = heif._malloc(32),
    bytes = heif._malloc(file.length)
  const number = (at: number) => new DataView(heif.HEAPU8.buffer).getUint32(at, true)
  const check = () => {
    if (number(out)) throw Error(incomplete)
  }
  const context = heif._heif_context_alloc()
  let handle = 0,
    image = 0
  try {
    if (!bytes) throw Error('This photo needs more memory than the browser has left.')
    heif.HEAPU8.set(file, bytes)
    heif._heif_context_read_from_memory_without_copy(out, context, bytes, file.length, 0)
    check()
    heif._heif_context_get_primary_image_handle(out, context, out + 16)
    check()
    handle = number(out + 16)
    const width = heif._heif_image_handle_get_width(handle),
      height = heif._heif_image_handle_get_height(handle)
    if (width * height > largest) throw Error('This picture is over 100 megapixels. Save a smaller copy, then try again.')

    let profile: Photo['profile'],
      wide = false
    const size = heif._heif_image_handle_get_raw_color_profile_size(handle)
    if (size > 128 && size < 4 * 1024 ** 2) {
      const at = heif._malloc(size)
      heif._heif_image_handle_get_raw_color_profile(out, handle, at)
      if (!number(out)) profile = heif.HEAPU8.slice(at, at + size)
      heif._free(at)
      // Only a color profile fits these numbers, never one for gray or print.
      if (profile && String.fromCharCode(...profile.subarray(16, 20)) !== 'RGB ') profile = undefined
      if (profile) wide = new TextDecoder('latin1').decode(profile).replace(/\0/g, '').includes('Display P3')
    } else {
      heif._heif_image_handle_get_nclx_color_profile(out, handle, out + 16)
      if (!number(out)) {
        const at = number(out + 16)
        wide = [11, 12].includes(number(at + 4))
        heif._heif_nclx_color_profile_free(at)
      }
    }

    // Phones save a photo as many small tiles. Without this, a tile that can't be read is left blank.
    const options = heif._heif_decoding_options_alloc()
    heif.HEAPU8[options + strict] = 1
    heif._heif_decode_image(out, handle, out + 16, RGB, RGBA, options)
    heif._heif_decoding_options_free(options)
    check()
    image = number(out + 16)
    const from = heif._heif_image_get_plane_readonly(image, interleaved, out + 20),
      stride = number(out + 20)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      data.set(heif.HEAPU8.subarray(from + y * stride, from + y * stride + width * 4), y * width * 4)
    return { width, height, data, alpha: !!heif._heif_image_handle_has_alpha_channel(handle), profile, wide }
  } finally {
    if (image) heif._heif_image_release(image)
    if (handle) heif._heif_image_handle_release(handle)
    heif._heif_context_free(context)
    heif._free(bytes)
    heif._free(out)
  }
}

/** Put a color profile into a JPEG, in place of any it has. */
export function profiled(jpeg: Uint8Array<ArrayBuffer>, profile: Uint8Array<ArrayBuffer>) {
  const name = new TextEncoder().encode('ICC_PROFILE\0')
  const parts: Uint8Array<ArrayBuffer>[] = [jpeg.subarray(0, 2)]
  const room = 65519,
    count = Math.ceil(profile.length / room)
  const ours = Array.from({ length: count }, (_, i) => {
    const piece = profile.subarray(i * room, (i + 1) * room),
      size = piece.length + 16
    const head = new Uint8Array(18)
    head.set([255, 0xe2, size >> 8, size & 255])
    head.set(name, 4)
    head.set([i + 1, count], 16)
    return [head, piece]
  }).flat()
  // The picture information comes first: E0 and E1, then the profile, then the rest.
  let at = 2,
    placed = false
  while (at + 4 <= jpeg.length && jpeg[at] === 255 && jpeg[at + 1] !== 0xda) {
    const kind = jpeg[at + 1],
      end = at + 2 + jpeg[at + 2] * 256 + jpeg[at + 3]
    if (!placed && kind !== 0xe0 && kind !== 0xe1) {
      parts.push(...ours)
      placed = true
    }
    const old = kind === 0xe2 && name.every((v, i) => jpeg[at + 4 + i] === v)
    if (!old) parts.push(jpeg.subarray(at, end))
    at = end
  }
  if (!placed) parts.push(...ours)
  parts.push(jpeg.subarray(at))
  return parts
}
