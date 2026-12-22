// CMYK pictures for print shops. Both kinds carry the print profile, so the
// shop's software knows exactly what the inks mean.
export type Print = {
  /** Four bytes a pixel: cyan, magenta, yellow, black. 255 is full ink. */
  inks: Uint8Array<ArrayBuffer>
  width: number
  height: number
  /** Pixels per inch. */
  dpi: number
  profile: Uint8Array<ArrayBuffer>
  profileName: string
}
async function pack(data: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
/** Store each pixel as its difference from the one before, which packs far better. */
function differences(data: Uint8Array, width: number, from: number, rows: number) {
  const row = width * 4,
    out = data.slice(from * row, (from + rows) * row)
  for (let y = 0; y < rows; y++)
    for (let x = row - 1, at = y * row; x >= 4; x--) out[at + x] -= out[at + x - 4]
  return out
}
export async function writeTiff({ inks, width, height, dpi, profile }: Print) {
  const rows = Math.max(1, Math.min(height, Math.floor(4e6 / (width * 4)))),
    strips: Uint8Array<ArrayBuffer>[] = []
  for (let y = 0; y < height; y += rows)
    strips.push(await pack(differences(inks, width, y, Math.min(rows, height - y))))
  const n = strips.length,
    tags = 16,
    extra = 8 + 2 + tags * 12 + 4
  // Everything that does not fit in a tag follows the list of tags.
  const bits = extra,
    resolution = bits + 8,
    offsets = resolution + 16,
    counts = offsets + n * 4,
    icc = counts + n * 4,
    data = icc + profile.length + (profile.length & 1)
  const head = new DataView(new ArrayBuffer(data))
  head.setUint16(0, 0x4949)
  head.setUint16(2, 42, true)
  head.setUint32(4, 8, true)
  head.setUint16(8, tags, true)
  let at = 10
  const tag = (id: number, kind: number, count: number, value: number) => {
    head.setUint16(at, id, true)
    head.setUint16(at + 2, kind, true)
    head.setUint32(at + 4, count, true)
    if (kind === 3 && count === 1) head.setUint16(at + 8, value, true)
    else head.setUint32(at + 8, value, true)
    at += 12
  }
  const short = 3,
    long = 4,
    ratio = 5
  let pos = data
  const places = strips.map((s) => {
    const was = pos
    pos += s.length + (s.length & 1)
    return was
  })
  tag(254, long, 1, 0)
  tag(256, long, 1, width)
  tag(257, long, 1, height)
  tag(258, short, 4, bits)
  tag(259, short, 1, 8) // Deflate
  tag(262, short, 1, 5) // Separated inks
  tag(273, long, n, n === 1 ? places[0] : offsets)
  tag(277, short, 1, 4)
  tag(278, long, 1, rows)
  tag(279, long, n, n === 1 ? strips[0].length : counts)
  tag(282, ratio, 1, resolution)
  tag(283, ratio, 1, resolution + 8)
  tag(296, short, 1, 2) // Inches
  tag(317, short, 1, 2) // Differences
  tag(332, short, 1, 1) // CMYK
  tag(34675, 7, profile.length, icc)
  for (let k = 0; k < 4; k++) head.setUint16(bits + k * 2, 8, true)
  for (const p of [resolution, resolution + 8]) {
    head.setUint32(p, Math.round(dpi * 100), true)
    head.setUint32(p + 4, 100, true)
  }
  strips.forEach((s, k) => {
    head.setUint32(offsets + k * 4, places[k], true)
    head.setUint32(counts + k * 4, s.length, true)
  })
  new Uint8Array(head.buffer).set(profile, icc)
  const parts: BlobPart[] = [head.buffer]
  for (const s of strips) {
    parts.push(s)
    if (s.length & 1) parts.push(new Uint8Array(1))
  }
  return new Blob(parts, { type: 'image/tiff' })
}
export async function writePdf({ inks, width, height, dpi, profile }: Print) {
  const parts: BlobPart[] = [],
    places: number[] = []
  let bytes = 0
  const write = (s: string | Uint8Array<ArrayBuffer>) => {
    parts.push(s)
    bytes += s.length
  }
  const object = (body: string, stream?: Uint8Array<ArrayBuffer>) => {
    places.push(bytes)
    write(places.length + ' 0 obj\n<< ' + body + (stream ? ' /Length ' + stream.length : '') + ' >>\n')
    if (stream) {
      write('stream\n')
      write(stream)
      write('\nendstream\n')
    }
    write('endobj\n')
  }
  const w = +((width * 72) / dpi).toFixed(3),
    h = +((height * 72) / dpi).toFixed(3),
    box = '[0 0 ' + w + ' ' + h + ']'
  write('%PDF-1.4\n')
  write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  object('/Type /Catalog /Pages 2 0 R')
  object('/Type /Pages /Count 1 /Kids [3 0 R]')
  object(
    '/Type /Page /Parent 2 0 R /MediaBox ' +
      box +
      ' /TrimBox ' +
      box +
      ' /Resources << /XObject << /Art 5 0 R >> >> /Contents 4 0 R',
  )
  object('', new TextEncoder().encode('q ' + w + ' 0 0 ' + h + ' 0 0 cm /Art Do Q'))
  object(
    '/Type /XObject /Subtype /Image /Width ' +
      width +
      ' /Height ' +
      height +
      ' /ColorSpace [/ICCBased 6 0 R] /BitsPerComponent 8 /Filter /FlateDecode' +
      ' /DecodeParms << /Predictor 2 /Colors 4 /BitsPerComponent 8 /Columns ' +
      width +
      ' >>',
    await pack(differences(inks, width, 0, height)),
  )
  object('/N 4 /Alternate /DeviceCMYK /Filter /FlateDecode', await pack(profile))
  const start = bytes
  write('xref\n0 ' + (places.length + 1) + '\n0000000000 65535 f \n')
  for (const p of places) write(String(p).padStart(10, '0') + ' 00000 n \n')
  write('trailer\n<< /Size ' + (places.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}
