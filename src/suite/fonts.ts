import { useEffect, useSyncExternalStore } from 'react'
import { addedFonts, allItems, isBuiltinFont, nano, sizeText, fontLimit, type Doc, type Face, type Item } from './model'
import { changeFonts, libraryFonts, type Files, type LibraryFont } from './storage'
import {
  isCollection,
  isFontFile,
  pickFace,
  readFont,
  separate,
  splitCollection,
  styleKey,
  withoutCovered,
  type ReadFont,
} from './fontFiles'

// Every added font this tab knows: the ones on this device, and the ones that
// came inside a project. Projects carry copies, so sharing one just works.
type Entry = { face: LibraryFont; blob: Blob; mine: boolean; css: FontFace }
const known = new Map<string, Entry>()
let version = 0
const listeners = new Set<() => void>()
function changed() {
  version++
  measured.clear()
  listeners.forEach((fn) => fn())
}
export function onFonts(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
/** Changes whenever a font becomes available. Use it to draw text again. */
export const useFontVersion = () => useSyncExternalStore(onFonts, () => version)
export const fontLabel = (name: string) => name.replace(' Variable', '')

function register(face: LibraryFont, blob: Blob, mine: boolean) {
  const css = new FontFace(face.family, 'url(' + URL.createObjectURL(blob) + ')', {
    weight: face.from === face.to ? String(face.from) : face.from + ' ' + face.to,
    style: face.italic ? 'italic' : 'normal',
  })
  const key = styleKey(face)
  const old = known.get(key)
  if (old) document.fonts.delete(old.css)
  document.fonts.add(css)
  known.set(key, { face, blob, mine, css })
}

let library: Promise<void> | undefined
/** Resolves once this device's own fonts can be used. */
export function fontsReady() {
  return (library ??= libraryFonts()
    .then((rows) => {
      for (const { face, blob } of rows) register(face, blob, true)
      if (rows.length) changed()
    })
    // Without storage, Forma still has its built-in fonts.
    .catch(() => {}))
}
const adopting = new WeakMap<object, Promise<void>>()
/** Make the fonts inside a project usable in this tab. */
export async function adoptFonts(doc: Pick<Doc, 'fonts'>, files: Pick<Files, 'blob'>) {
  await fontsReady()
  const { fonts } = doc
  if (!fonts?.length) return
  if (!adopting.has(fonts))
    adopting.set(
      fonts,
      (async () => {
        const fresh = fonts.filter((f) => !known.has(styleKey(f)))
        const blobs = await Promise.all(fresh.map((f) => files.blob(f).catch(() => undefined)))
        let added = false
        fresh.forEach((face, n) => {
          const blob = blobs[n]
          if (!blob || known.has(styleKey(face))) return
          register(face, blob, false)
          added = true
        })
        if (added) changed()
        // Try again next time, for example after a dropped connection.
        if (blobs.includes(undefined)) adopting.delete(fonts)
      })(),
    )
  await adopting.get(fonts)
}

const faces = () => [...known.values()].map((e) => ({ ...e.face, blob: e.blob }))
export function faceFor(i: Pick<Item, 'font' | 'weight' | 'italic'>) {
  return i.font ? pickFace(faces(), i.font, i.weight, i.italic) : undefined
}
export const faceByPostscript = (name: string) => faces().find((f) => f.postscript === name)
export const familyNamed = (name: string) =>
  faces().find((f) => f.family.toLowerCase() === name.toLowerCase())?.family

// Copies placed in one project keep their file names while it is open.
const copies = new WeakMap<object, Map<string, string>>()
const familyLimit = 20 * 1024 * 1024
/** Keep doc.fonts in step with the text: add what it uses, drop what it doesn't. */
export function embedFonts(doc: Doc, files: Pick<Files, 'add'>, before?: Doc): Doc {
  if (before && doc.items === before.items && doc.style === before.style && doc.fonts === before.fonts)
    return doc
  const used = addedFonts(doc)
  if (!used.size && !doc.fonts?.length) return doc
  const have = new Set<string>()
  const rows = (doc.fonts ?? []).filter((f) => {
    const key = styleKey(f)
    if (!used.has(f.family) || have.has(key)) return false
    have.add(key)
    return true
  })
  if (!copies.has(files)) copies.set(files, new Map())
  const ids = copies.get(files)!
  for (const family of used) {
    let list = [...known.values()].filter((e) => e.face.family === family && !e.face.restricted)
    // Large families, such as Chinese or Japanese ones, only bring the styles in use.
    if (list.reduce((n, e) => n + e.face.bytes, 0) > familyLimit) {
      const wanted = new Set(
        [
          ...allItems(doc.items).filter((i) => i.font === family),
          ...(doc.style
            ? [
                { weight: doc.style.weight, italic: false },
                { weight: 500, italic: false },
              ]
            : []),
        ].map((i) => {
          const face = pickFace(
            list.map((e) => e.face),
            family,
            i.weight,
            i.italic,
          )
          return face && styleKey(face)
        }),
      )
      list = list.filter((e) => wanted.has(styleKey(e.face)))
    }
    for (const { face, blob } of list) {
      const key = styleKey(face)
      if (have.has(key) || rows.length >= 200) continue
      have.add(key)
      if (!ids.has(key)) ids.set(key, nano())
      const { restricted, ...rest } = face
      const copy: Face = { ...rest, id: ids.get(key)! }
      files.add(copy, blob)
      rows.push(copy)
    }
  }
  const same = rows.length === (doc.fonts?.length ?? 0) && rows.every((f, n) => f === doc.fonts![n])
  return same ? doc : { ...doc, fonts: rows.length ? rows : undefined }
}

// A font can also be installed on the computer without Forma holding its file.
const measured = new Map<string, boolean>()
function installed(family: string) {
  const cached = measured.get(family)
  if (cached !== undefined) return cached
  const ctx = document.createElement('canvas').getContext('2d')!
  const width = (font: string) => {
    ctx.font = '72px ' + font
    return ctx.measureText('mmmwwwiiiAVQ@&091').width
  }
  const found = ['serif', 'monospace'].some((base) => width('"' + family + '", ' + base) !== width(base))
  measured.set(family, found)
  return found
}
export const hasFont = (family: string) =>
  isBuiltinFont(family) || [...known.values()].some((e) => e.face.family === family) || installed(family)
export const missingFonts = (doc: Doc) => [...addedFonts(doc)].filter((f) => !hasFont(f))

export type FontGroup = { family: string; styles: number; restricted: boolean; mine: boolean }
export function addedFamilies(): FontGroup[] {
  const groups = new Map<string, FontGroup>()
  for (const { face, mine } of known.values()) {
    const g = groups.get(face.family)
    groups.set(face.family, {
      family: face.family,
      styles: (g?.styles || 0) + 1,
      restricted: !!(g?.restricted || face.restricted),
      mine: mine || !!g?.mine,
    })
  }
  return [...groups.values()].sort((a, b) => a.family.localeCompare(b.family))
}
/** Added families, loading this device's fonts on first use. */
export function useAddedFonts() {
  useFontVersion()
  useEffect(() => void fontsReady(), [])
  return addedFamilies()
}

export type Installed = { families: string[]; failed: string[] }
async function install(found: ReadFont[]): Promise<string[]> {
  await fontsReady()
  const list = separate(
    withoutCovered(found.sort((a, b) => b.to - b.from - (a.to - a.from))),
    (key) => known.get(key)?.face.postscript,
  )
  const added: { face: LibraryFont; blob: Blob }[] = []
  const replaced: string[] = []
  for (const { data, style, restricted, ...rest } of list) {
    const face: LibraryFont = { ...rest, id: nano(), ...(restricted ? { restricted } : {}) }
    const blob = new Blob([data], { type: face.mime })
    const old = known.get(styleKey(face))
    if (old?.mine) replaced.push(old.face.id)
    added.push({ face, blob })
  }
  if (!added.length) return []
  await changeFonts(added, replaced)
  for (const { face, blob } of added) register(face, blob, true)
  changed()
  return [...new Set(added.map((x) => x.face.family))]
}
// The browser is stricter than the parser. Never save a font it won't draw.
async function usable(font: ReadFont) {
  await new FontFace('forma-check', font.data).load()
  return font
}
async function readAll(data: Uint8Array<ArrayBuffer>, name: string) {
  const parts = isCollection(data) ? splitCollection(data) : [data]
  return Promise.all(parts.map(async (part) => usable(await readFont(part, name))))
}
async function unpack(file: File) {
  const { unzipSync } = await import('fflate')
  let size = 0
  const inside = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (x) => {
      if (!isFontFile({ name: x.name, type: '' }) || /(^|\/)(\.|__MACOSX)/.test(x.name)) return false
      size += x.originalSize
      if (size > 300 * 1024 * 1024) throw Error('This download has more than 300 MB of fonts.')
      return true
    },
  })
  return Object.entries(inside).map(
    ([name, data]) => new File([data as Uint8Array<ArrayBuffer>], name.split('/').at(-1)!),
  )
}
const isZip = (file: File) => /\.zip$/i.test(file.name)
export const fontAccept = '.ttf,.otf,.ttc,.otc,.woff,.woff2,.zip'
/** Font sites hand out ZIP files. Tell one apart from a Forma project. */
export async function holdsFonts(file: File) {
  if (!isZip(file) || file.size > 300 * 1024 * 1024) return false
  const { unzipSync } = await import('fflate')
  let fonts = false,
    project = false
  try {
    unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: ({ name }) => {
        if (name === 'project.json') project = true
        else if (isFontFile({ name, type: '' })) fonts = true
        return false
      },
    })
  } catch {
    return false
  }
  return fonts && !project
}
/** Save font files on this device and offer them in every font list. */
export async function installFonts(files: File[]): Promise<Installed> {
  const failed: string[] = []
  const found: ReadFont[] = []
  for (const file of files) {
    const list = isZip(file) ? await unpack(file).catch(() => []) : [file]
    if (!list.length) failed.push(file.name)
    for (const font of list)
      try {
        // A collection holds many fonts, each checked against the limit later.
        if (font.size > fontLimit * 4) throw Error('Fonts can be up to ' + sizeText(fontLimit) + '.')
        found.push(...(await readAll(new Uint8Array(await font.arrayBuffer()), font.name)))
      } catch {
        failed.push(font.name)
      }
  }
  return { families: await install(found), failed }
}
export function fontMessage({ families, failed }: Installed) {
  const names =
    families.length > 3 ? families.length + ' fonts' : families.join(', ').replace(/, ([^,]*)$/, ' and $1')
  const added = families.length
    ? 'Added ' + names + '. Find ' + (families.length > 1 ? 'them' : 'it') + ' in any font list.'
    : ''
  const missed = failed.length
    ? (failed.length > 2 ? failed.length + ' files' : failed.join(' and ')) + ' could not be read as a font.'
    : ''
  return [added, missed].filter(Boolean).join(' ')
}
export async function removeFont(family: string) {
  const mine = [...known.values()].filter((e) => e.mine && e.face.family === family)
  await changeFonts(
    [],
    mine.map((e) => e.face.id),
  )
  // Open projects may still draw with it, so it only leaves the saved list.
  for (const e of mine) e.mine = false
  changed()
}

// Chrome and Edge can list the fonts installed on a computer, once allowed.
type LocalFont = { family: string; fullName: string; postscriptName: string; blob: () => Promise<Blob> }
type LocalAccess = { queryLocalFonts?: () => Promise<LocalFont[]> }
export const canListLocal = () => typeof (window as LocalAccess).queryLocalFonts === 'function'
let local = new Map<string, LocalFont[]>()
export const localFamilies = () => [...local.keys()]
export async function listLocal() {
  const rows = await (window as LocalAccess).queryLocalFonts!()
  if (!rows.length) throw Error('Allow Forma to see your fonts in the browser’s site settings.')
  local = new Map()
  for (const f of rows) local.set(f.family, [...(local.get(f.family) ?? []), f])
  changed()
}
/** Copy an installed family into Forma, so it travels with projects. */
export async function takeLocal(name: string): Promise<string> {
  const wanted = new Map((local.get(name) ?? []).map((f) => [f.postscriptName, f]))
  const found = new Map<string, ReadFont>()
  for (const [id, font] of wanted) {
    if (found.has(id)) continue
    try {
      const data = new Uint8Array(await (await font.blob()).arrayBuffer())
      for (const face of await readAll(data, font.fullName))
        if (face.postscript && wanted.has(face.postscript)) found.set(face.postscript, face)
    } catch {
      // Some system fonts use formats only the system reads. Those stay on this computer.
    }
  }
  const families = await install([...found.values()])
  const family = families.find((f) => f === name) ?? families.sort((a, b) => a.length - b.length)[0]
  if (family) return family
  if (installed(name)) return name
  throw Error(fontLabel(name) + ' can’t be used in Forma. Try adding its font file.')
}
