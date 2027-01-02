// A color table as an ICC device link, the form in which Photoshop keeps the
// table of a Color Lookup layer. The .cube file beside it only shows where the
// table came from: without this profile, the layer changes nothing.

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const u16 = (n: number) => [(n >> 8) & 255, n & 255]
const u32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const padded = (bytes: number[]) => [...bytes, ...Array<number>(-bytes.length & 3).fill(0)]
/** Text in one language. */
const words = (s: string) => [
  ...ascii('mluc'), ...u32(0), ...u32(1), ...u32(12), ...ascii('enUS'), ...u32(s.length * 2), ...u32(28),
  ...[...s].flatMap((c) => u16(c.charCodeAt(0))),
]
/** `table` holds red, green and blue from 0 to 1, with red changing fastest. */
export function deviceLink(table: ArrayLike<number>, size: number) {
  const straight = [...ascii('curv'), ...u32(0), ...u32(0)],
    curves = [...straight, ...straight, ...straight],
    clutAt = 32 + curves.length,
    clut = new Uint8Array(20 + size ** 3 * 6)
  clut.fill(size, 0, 3)
  clut[16] = 2
  let p = 20
  // Here blue changes fastest.
  for (let r = 0; r < size; r++)
    for (let g = 0; g < size; g++)
      for (let b = 0; b < size; b++)
        for (let k = 0; k < 3; k++) {
          const n = Math.round(Math.min(1, Math.max(0, table[3 * (r + size * (g + size * b)) + k])) * 65535)
          clut[p++] = n >> 8
          clut[p++] = n & 255
        }
  const fill = -clut.length & 3
  const start = [
    ...ascii('mAB '), ...u32(0), 3, 3, 0, 0,
    ...u32(32), ...u32(0), ...u32(0), ...u32(clutAt), ...u32(clutAt + clut.length + fill),
    ...curves,
  ]
  const lut = new Uint8Array(start.length + clut.length + fill + curves.length)
  lut.set(start)
  lut.set(clut, start.length)
  lut.set(curves, start.length + clut.length + fill)
  const from = [...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...padded(words('RGB')), ...padded(words('RGB'))]
  const tags: [string, ArrayLike<number>][] = [
    ['desc', padded(words('Forma color lookup'))],
    ['cprt', padded(words('No copyright'))],
    ['pseq', [...ascii('pseq'), ...u32(0), ...u32(2), ...from, ...from]],
    ['A2B0', lut],
  ]
  let at = 128 + 4 + tags.length * 12
  const places = tags.flatMap(([name, body]) => {
    const row = [...ascii(name), ...u32(at), ...u32(body.length)]
    at += body.length
    return row
  })
  const head = [
    ...u32(at), ...u32(0), ...u32(0x04200000), ...ascii('linkRGB RGB '),
    ...[2000, 1, 1, 0, 0, 0].flatMap(u16), ...ascii('acsp'), ...Array<number>(28).fill(0),
    // The white that every profile is described against.
    ...u32(0xf6d6), ...u32(0x10000), ...u32(0xd32d), ...Array<number>(48).fill(0),
    ...u32(tags.length), ...places,
  ]
  const out = new Uint8Array(at)
  out.set(head)
  let to = head.length
  for (const [, body] of tags) {
    out.set(body, to)
    to += body.length
  }
  return out
}
