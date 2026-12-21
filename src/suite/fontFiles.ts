import type { Font } from 'fontkit'
import { fontLimit, fontName, isBuiltinFont, type Face } from './model'

// Reads what a font file says about itself. No DOM, so it also runs in tests.
export type ReadFont = Omit<Face, 'id'> & {
  data: Uint8Array<ArrayBuffer>
  restricted: boolean
  style: string
}
const widths = [
  'Ultra Condensed',
  'Extra Condensed',
  'Condensed',
  'Semi Condensed',
  '',
  'Semi Expanded',
  'Expanded',
  'Extra Expanded',
  'Ultra Expanded',
]
// The names Forma's own interface depends on.
const reserved = (name: string) =>
  isBuiltinFont(name) || isBuiltinFont(name + ' Variable') || name === 'Bravura'

const tag = (b: Uint8Array, at = 0) => String.fromCharCode(...b.subarray(at, at + 4))
export function fontMime(b: Uint8Array) {
  return (
    { '\0\x01\0\0': 'font/ttf', true: 'font/ttf', OTTO: 'font/otf', wOFF: 'font/woff', wOF2: 'font/woff2' }[
      tag(b)
    ] || ''
  )
}
export const isCollection = (b: Uint8Array) => tag(b) === 'ttcf'
export const isFontFile = (file: { name: string; type: string }) =>
  /\.(ttf|otf|ttc|otc|woff2?)$/i.test(file.name) || /^font\//.test(file.type)

/** Browsers load one font per file, but computers often ship a family in one. */
export function splitCollection(b: Uint8Array): Uint8Array<ArrayBuffer>[] {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const count = Math.min(view.getUint32(8), 200)
  return Array.from({ length: count }, (_, n) => {
    const start = view.getUint32(12 + n * 4)
    const tables = view.getUint16(start + 4)
    const rows = Array.from({ length: tables }, (_, t) => {
      const at = start + 12 + t * 16
      return { at, offset: view.getUint32(at + 8), length: view.getUint32(at + 12) }
    })
    const header = 12 + tables * 16
    const size = rows.reduce((sum, r) => sum + Math.ceil(r.length / 4) * 4, header)
    if (size > b.length + header) throw Error('Unreadable font collection.')
    const out = new Uint8Array(size)
    out.set(b.subarray(start, start + header))
    const write = new DataView(out.buffer)
    let offset = header
    rows.forEach((r, t) => {
      out.set(b.subarray(r.offset, r.offset + r.length), offset)
      write.setUint32(12 + t * 16 + 8, offset)
      offset += Math.ceil(r.length / 4) * 4
    })
    return out
  })
}

export function cleanFamily(raw: string) {
  const name = raw
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} ._&+'’()-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .slice(0, 80)
    .trim()
  const safe = fontName.safeParse(name).success ? name : 'My font'
  return reserved(safe) ? safe + ' (added)' : safe
}
const weight = (n: number) => Math.round(Math.min(1000, Math.max(1, n)))

export async function readFont(data: Uint8Array<ArrayBuffer>, filename: string): Promise<ReadFont> {
  const mime = fontMime(data)
  if (!mime) throw Error('Not a font file.')
  if (data.length > fontLimit) throw Error('Fonts can be up to 32 MB.')
  const { create } = await import('fontkit')
  const font: Font = create(data)
  const os2 = font['OS/2']
  const english = (row?: Record<string, string>) => row?.en || (row && Object.values(row)[0]) || ''
  const { records } = font.name
  let family = english(records.preferredFamily) || font.familyName || filename.replace(/\.\w+$/, '')
  const width = widths[(os2?.usWidthClass || 5) - 1]
  if (width && !/condensed|expanded|compressed|narrow|wide|extended/i.test(family)) family += ' ' + width
  const axis = font.variationAxes?.wght
  // Very old fonts count weights from 1 to 9.
  const plain = os2?.usWeightClass || 400
  const single = weight(plain < 10 ? plain * 100 : plain)
  return {
    name: filename.slice(0, 240),
    mime,
    bytes: data.length,
    family: cleanFamily(family),
    from: axis ? weight(axis.min) : single,
    to: axis ? weight(axis.max) : single,
    italic: !!(os2?.fsSelection?.italic || os2?.fsSelection?.oblique || font.italicAngle),
    postscript: font.postscriptName?.slice(0, 128) || undefined,
    // The maker asks that this file is not passed on inside documents.
    restricted: !!os2?.fsType?.noEmbedding,
    style: english(records.preferredSubfamily) || font.subfamilyName || '',
    data,
  }
}

type Styled = Pick<Face, 'family' | 'from' | 'to' | 'italic'>
export const styleKey = (f: Styled) => [f.family, f.from, f.to, f.italic ? 'i' : ''].join('|')
/** A variable font already draws every weight that its static copies do. */
export function withoutCovered<T extends Styled>(list: T[]) {
  return list.filter(
    (f) =>
      f.from !== f.to ||
      !list.some(
        (v) =>
          v.family === f.family && v.italic === f.italic && v.to > v.from && v.from <= f.from && v.to >= f.to,
      ),
  )
}
/** Two different fonts can claim one family and weight. Name the later one in full. */
export function separate(list: ReadFont[], taken: (key: string) => string | undefined) {
  const seen = new Map<string, string | undefined>()
  return list.map((f) => {
    const key = styleKey(f)
    const other = seen.has(key) ? seen.get(key) : taken(key)
    const next =
      other && f.postscript && other !== f.postscript && f.style
        ? { ...f, family: cleanFamily(f.family + ' ' + f.style) }
        : f
    seen.set(styleKey(next), next.postscript)
    return next
  })
}
/** The file a browser would draw this weight and slant with. */
export function pickFace<T extends Styled>(list: T[], family: string, weight = 400, italic = false) {
  const distance = (f: T) =>
    (f.italic === italic ? 0 : 10000) +
    Math.max(f.from - weight, weight - f.to, 0) * 2 +
    (f.to < weight ? 0 : 1)
  return list.filter((f) => f.family === family).sort((a, b) => distance(a) - distance(b))[0]
}
