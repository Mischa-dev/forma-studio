import type { LinearImage } from './profile'

// The editable negative is an ordinary, metadata-free 16-bit linear RGB PNG.
// Stream rows to zlib so a large camera image doesn't need a second complete
// uncompressed buffer. Prints can also contain 16-bit alpha, encoded in sRGB.
const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let x = i
  for (let b = 0; b < 8; b++) x = (x & 1 ? 0xedb88320 : 0) ^ (x >>> 1)
  crcTable[i] = x >>> 0
}
function word(n: number) {
  const a = new Uint8Array(4)
  new DataView(a.buffer).setUint32(0, n)
  return a
}
function chunk(name: string, bytes = new Uint8Array()) {
  const type = new TextEncoder().encode(name)
  let check = 0xffffffff
  for (const part of [type, bytes])
    for (let i = 0; i < part.length; i++) check = crcTable[(check ^ part[i]) & 255] ^ (check >>> 8)
  return [word(bytes.length), type, bytes, word(check ^ 0xffffffff)]
}
export class Png16 {
  private out: BlobPart[] = []
  private stream = new CompressionStream('deflate')
  private write = this.stream.writable.getWriter()
  private count = 0
  private drain: Promise<void>
  private step: number
  constructor(
    readonly width: number,
    readonly height: number,
    readonly linear: boolean,
    readonly alpha = false,
  ) {
    this.step = alpha ? 8 : 6
    const header = new Uint8Array([...word(width), ...word(height), 16, alpha ? 6 : 2, 0, 0, 0])
    this.out.push(signature, ...chunk('IHDR', header), ...chunk('gAMA', word(linear ? 100000 : 45455)))
    if (!linear) this.out.push(...chunk('sRGB', new Uint8Array([0])))
    this.drain = this.take()
  }
  private async take() {
    const reader = this.stream.readable.getReader()
    for (;;) {
      const result = await reader.read()
      if (result.done) return
      this.out.push(...chunk('IDAT', result.value))
    }
  }
  async rows(rgb: Uint16Array, alpha?: Uint8ClampedArray) {
    const width = this.width,
      stride = width * this.step + 1
    const rows = rgb.length / (width * 3)
    if (
      !Number.isInteger(rows) ||
      this.count + rows > this.height ||
      (this.alpha && alpha?.length !== width * rows)
    )
      throw Error('Invalid print strip.')
    this.count += rows
    const bytes = new Uint8Array(stride * rows)
    for (let row = 0; row < rows; row++) {
      let at = row * stride
      bytes[at++] = 1
      for (let x = 0, p = row * width; x < width; x++, p++) {
        for (let k = 0; k < 3; k++) {
          const v = rgb[p * 3 + k]
          const a = x ? rgb[p * 3 + k - 3] : 0
          bytes[at++] = (v >> 8) - (a >> 8)
          bytes[at++] = (v & 255) - (a & 255)
        }
        if (this.alpha) bytes[at++] = bytes[at++] = alpha![p] - (x ? alpha![p - 1] : 0)
      }
    }
    await this.write.write(bytes)
  }
  async finish() {
    if (this.count !== this.height) throw Error('Incomplete print.')
    await this.write.close()
    await this.drain
    return new Blob([...this.out, ...chunk('IEND')], { type: 'image/png' })
  }
}
export async function saveNegative(image: LinearImage, progress?: (amount: number) => void) {
  const { width, height, rgb } = image
  const png = new Png16(width, height, true)
  for (let y = 0; y < height; y += 96) {
    const end = Math.min(height, y + 96)
    await png.rows(rgb.subarray(y * width * 3, end * width * 3))
    progress?.(end / height)
  }
  return png.finish()
}
const failure = () =>
  Error('This master is missing or damaged. Use the visible print, or develop the original file again.')
// Deliberately reads only our own master layout. Ordinary image imports use
// the browser decoder. Cap the inflated output at the exact declared size.
export async function loadNegative(file: Blob): Promise<LinearImage> {
  if (file.size > 410 * 1024 ** 2 || file.size < 60) throw failure()
  const header = new DataView(await file.slice(0, 49).arrayBuffer())
  if (
    signature.some((b, i) => header.getUint8(i) !== b) ||
    header.getUint32(8) !== 13 ||
    header.getUint32(12) !== 0x49484452 ||
    header.getUint16(24) !== 0x1002 ||
    header.getUint8(28) !== 0 ||
    header.getUint32(37) !== 0x67414d41 ||
    header.getUint32(41) !== 100000
  )
    throw failure()
  const width = header.getUint32(16),
    height = header.getUint32(20)
  if (!width || !height || width > 16384 || height > 16384 || width * height > 55000000) throw failure()
  const parts: BlobPart[] = []
  let pos = 49,
    scan = new DataView(new ArrayBuffer(0)),
    base = 0
  while (pos + 12 <= file.size) {
    if (pos - base + 8 > scan.byteLength) {
      base = pos
      scan = new DataView(await file.slice(pos, pos + 128 * 1024).arrayBuffer())
    }
    const n = scan.getUint32(pos - base),
      tag = scan.getUint32(pos - base + 4)
    if (n + pos + 12 > file.size || parts.length > 80000) throw failure()
    if (tag === 0x49444154) parts.push(file.slice(pos + 8, pos + 8 + n))
    else if (tag === 0x49454e44) break
    else throw failure()
    pos += n + 12
  }
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))
  const reader = stream.getReader()
  const rgb = new Uint16Array(width * height * 3),
    row = new Uint8Array(width * 6 + 1)
  let at = 0,
    out = 0,
    ok = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (let off = 0; off < value.length;) {
        const count = Math.min(value.length - off, row.length - at)
        row.set(value.subarray(off, off + count), at)
        at += count
        off += count
        if (at === row.length) {
          if (out >= rgb.length || row[0] !== 1) throw failure()
          for (let j = 7; j < row.length; j++) row[j] += row[j - 6]
          for (let j = 1; j < row.length; j += 2) rgb[out++] = (row[j] << 8) | row[j + 1]
          at = 0
        }
      }
    }
    if (at !== 0 || out !== rgb.length) throw failure()
    ok = true
    return { width, height, rgb }
  } finally {
    if (!ok) await reader.cancel().catch(() => {})
  }
}
