import { sortFile } from './fileKinds'

// Sound files from a Mac, including Logic's own recordings, are often AIFF or
// CAF. Most browsers cannot play them, but uncompressed ones hold the same
// samples as a WAV in a different order.
const compressed = () =>
  Error('This sound uses a Mac-only format. Export it as a WAV or MP3 first, then drop that in.')
const damaged = () => Error('This sound file is damaged or incomplete. Try another copy of it.')

type Sound = { rate: number; channels: number; bits: number; float: boolean; little: boolean; data: Uint8Array }

function tag(v: DataView, at: number) {
  return String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
}
function readAiff(bytes: Uint8Array): Sound {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let format: Omit<Sound, 'data'> | undefined, data: Uint8Array | undefined
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(v, at),
      size = v.getUint32(at + 4),
      body = at + 8
    if (id === 'COMM') {
      // The rate is an 80-bit number: an exponent, then a 64-bit fraction.
      const rate = (v.getUint32(body + 10) * 2 ** 32 + v.getUint32(body + 14)) * 2 ** (v.getUint16(body + 8) - 16446)
      const type = tag(v, 8) === 'AIFC' ? tag(v, body + 18) : 'NONE'
      if (!['NONE', 'twos', 'sowt', 'fl32', 'FL32', 'fl64', 'FL64', 'in24', 'in32'].includes(type))
        throw compressed()
      const float = /^fl/i.test(type)
      const bits = float ? +type.slice(2) : Math.ceil(v.getUint16(body + 6) / 8) * 8
      format = { rate, channels: v.getUint16(body), bits, float, little: type === 'sowt' }
    } else if (id === 'SSND') {
      const start = body + 8 + v.getUint32(body)
      data = bytes.subarray(start, Math.min(bytes.length, body + size))
    }
    at = body + size + (size & 1)
  }
  if (!format || !data) throw damaged()
  return { ...format, data }
}
function readCaf(bytes: Uint8Array): Sound {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let format: Omit<Sound, 'data'> | undefined
  for (let at = 8; at + 12 <= bytes.length;) {
    const id = tag(v, at),
      body = at + 12
    // A recording that was still open has an unknown length of -1.
    const size = Number(v.getBigInt64(at + 4))
    if (id === 'desc') {
      if (tag(v, body + 8) !== 'lpcm') throw compressed()
      const flags = v.getUint32(body + 12)
      format = {
        rate: v.getFloat64(body),
        channels: v.getUint32(body + 24),
        bits: v.getUint32(body + 28),
        float: !!(flags & 1),
        little: !!(flags & 2),
      }
    } else if (id === 'data') {
      if (!format) throw damaged()
      return { ...format, data: bytes.subarray(body + 4, size < 0 ? bytes.length : Math.min(bytes.length, body + size)) }
    }
    if (size < 0) break
    at = body + size
  }
  throw damaged()
}
export function macSoundToWav(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let sound: Sound
  try {
    sound = tag(v, 0) === 'caff' ? readCaf(bytes) : readAiff(bytes)
  } catch (e) {
    throw e instanceof RangeError ? damaged() : e
  }
  const { rate, channels, bits, float, little } = sound
  const width = bits / 8,
    frame = width * channels
  if (![8, 16, 24, 32, 64].includes(bits) || !(channels > 0 && channels <= 32) || !(rate >= 1000 && rate <= 768000))
    throw damaged()
  const length = Math.floor(sound.data.length / frame) * frame
  if (!length) throw damaged()
  const wav = new Uint8Array(44 + length + (length & 1)),
    head = new DataView(wav.buffer)
  const write = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  write(0, 'RIFF')
  head.setUint32(4, wav.length - 8, true)
  write(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, float ? 3 : 1, true)
  head.setUint16(22, channels, true)
  head.setUint32(24, Math.round(rate), true)
  head.setUint32(28, Math.round(rate) * frame, true)
  head.setUint16(32, frame, true)
  head.setUint16(34, bits, true)
  write(36, 'data')
  head.setUint32(40, length, true)
  const out = wav.subarray(44, 44 + length)
  if (width === 1) for (let i = 0; i < length; i++) out[i] = sound.data[i] ^ 128
  else if (little) out.set(sound.data.subarray(0, length))
  else
    for (let i = 0; i < length; i += width)
      for (let j = 0; j < width; j++) out[i + j] = sound.data[i + width - 1 - j]
  return wav
}

const rename = (file: File, ext: string) => file.name.replace(/\.[^.]*$/, '') + '.' + ext

/** Make a format most browsers can't open into one they can. */
export async function convertMedia(file: File): Promise<File> {
  if (file.type === 'audio/aiff' || file.type === 'audio/x-caf') {
    if (file.size > 1024 ** 3) throw Error('Choose a sound under 1 GB, or export it as an MP3 first.')
    const wav = macSoundToWav(new Uint8Array(await file.arrayBuffer()))
    return new File([wav], rename(file, 'wav'), { type: 'audio/wav', lastModified: file.lastModified })
  }
  if (file.type === 'image/heic' || file.type === 'image/tiff') {
    const heic = file.type === 'image/heic'
    if (heic) {
      const { incomplete, whole } = await import('./heic/whole')
      if (!(await whole(file))) throw Error(incomplete)
    }
    // Safari opens both. Other browsers may not.
    const image = await createImageBitmap(file).catch(() => undefined)
    if (!image) {
      if (!heic) throw Error('This browser can’t open TIFF pictures. Save it as a PNG or JPEG first.')
      const { openHeic } = await import('./heic/heic')
      const blob = await openHeic(file)
      return new File([blob], rename(file, blob.type === 'image/png' ? 'png' : 'jpg'), {
        type: blob.type,
        lastModified: file.lastModified,
      })
    }
    try {
      const c = document.createElement('canvas')
      c.width = image.width
      c.height = image.height
      // iPhone photos hold more color than sRGB can.
      c.getContext('2d', { colorSpace: heic ? 'display-p3' : 'srgb' })!.drawImage(image, 0, 0)
      const type = heic ? 'image/jpeg' : 'image/png'
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done, type, 0.95))
      if (!blob) throw Error('This picture is too large for the browser. Save a smaller copy first.')
      return new File([blob], rename(file, heic ? 'jpg' : 'png'), { type, lastModified: file.lastModified })
    } finally {
      image.close()
    }
  }
  return file
}

/** An iPhone photo as a picture every part of Forma can use. Any other file comes back as it is. */
export async function openable(file: File): Promise<File> {
  if (!/^image\/hei[cf]/.test(file.type) && !/\.hei[cf]$/i.test(file.name)) return file
  // Phones and messages sometimes put a JPEG behind this name.
  const { file: known, kind } = await sortFile(file)
  return kind === 'image' ? convertMedia(known) : file
}
