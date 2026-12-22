import { useSyncExternalStore } from 'react'
import type { Entry as Sound } from '../browse'
import type { Chain } from '../chains'
import type { Brush } from '../photo/brushes'
import type { Entry as MediaFile } from './accountShelf'
import type { Grade, Source, Workspace } from './model'
import { names } from './model'

// One list of everything reusable. Each kind of thing stays where it is
// already saved: the library only gathers it, so nothing is stored twice.
export const shelves = ['Sounds', 'Pictures', 'Fonts', 'Colors', 'Presets'] as const
export type ShelfName = (typeof shelves)[number]
export const shelfNames: Record<ShelfName, string> = {
  Sounds: 'Sounds',
  Pictures: 'Pictures and video',
  Fonts: 'Fonts',
  Colors: 'Colors',
  Presets: 'Presets',
}
export type LibraryItem = {
  id: string
  shelf: ShelfName
  name: string
  about: string
  terms?: string
  /** The workspaces that can use it. */
  works: readonly Workspace[]
  sound?: Sound
  file?: MediaFile
  /** Media that sits on a board. */
  pinned?: { board: string; src: Source }
  font?: string
  colors?: string[]
  look?: Grade
  asset?: string
  brush?: Brush
  chain?: Chain
  /** Saved here by hand, so it can be removed here. */
  own?: boolean
}
export const everywhere: readonly Workspace[] = ['studio', 'photo', 'video', 'board']
export const visual: readonly Workspace[] = ['photo', 'video', 'board']
/** Which workspaces can take a file of this type. */
export const takes = (mime: string): readonly Workspace[] =>
  mime.startsWith('image/')
    ? visual
    : mime.startsWith('video/') || mime.startsWith('audio/')
      ? ['studio', 'video', 'board']
      : []
export function worksIn(works: readonly Workspace[]) {
  const list = works.map((k) => names[k])
  return 'Works in ' + (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' : '') + list.at(-1)
}

const plain = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]/g, ' ')
    .trim()
const single = (word: string) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word)
const texts = new WeakMap<LibraryItem, { name: string; all: string }>()
/** Items that match every word, best first. Without words, the order stays as it is. */
export function searchLibrary(items: LibraryItem[], query: string) {
  const text = plain(query)
  if (!text) return items
  const words = text.split(/\s+/).map(single)
  return items
    .flatMap((item) => {
      let t = texts.get(item)
      if (!t) {
        const name = plain(item.name)
        t = { name, all: plain([item.name, item.about, shelfNames[item.shelf], item.terms || ''].join(' ')) }
        texts.set(item, t)
      }
      if (!words.every((w) => t.all.includes(w))) return []
      const score =
        t.name === text
          ? 4
          : t.name.startsWith(text)
            ? 3
            : words.every((w) => t.name.includes(w))
              ? 2
              : words.some((w) => t.name.includes(w))
                ? 1
                : 0
      return [{ item, score }]
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item)
}

/** Something small that is kept on this device and watched by open panels. */
function kept<T>(key: string, read: (value: unknown) => T) {
  let text: string | null | undefined,
    value: T = read(undefined)
  const listeners = new Set<() => void>()
  const get = () => {
    let now: string | null = null
    try {
      now = localStorage.getItem(key)
    } catch {}
    if (now === text) return value
    text = now
    try {
      value = read(JSON.parse(now || 'null'))
    } catch {
      value = read(undefined)
    }
    return value
  }
  const subscribe = (fn: () => void) => {
    listeners.add(fn)
    window.addEventListener('storage', fn)
    return () => {
      listeners.delete(fn)
      window.removeEventListener('storage', fn)
    }
  }
  return {
    get,
    /** Throws when the browser has no room left. */
    set(next: unknown) {
      localStorage.setItem(key, JSON.stringify(next))
      listeners.forEach((fn) => fn())
    },
    use: () => useSyncExternalStore(subscribe, get),
  }
}
const ids = (v: unknown) => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
// Music's sound browser already keeps its hearts here, so a sound that is a
// favorite there is a favorite here too.
const hearts = kept('forma-hearts', ids)
const stars = kept('forma-favorites', ids)
export function isFavorite(item: LibraryItem, h = hearts.get(), s = stars.get()) {
  return item.sound ? h.has(item.sound.id) : !!item.file?.pinned || s.has(item.id)
}
export function useFavorites() {
  const h = hearts.use(),
    s = stars.use()
  return (item: LibraryItem) => isFavorite(item, h, s)
}
export function toggleFavorite(item: LibraryItem) {
  const list = item.sound ? hearts : stars,
    id = item.sound?.id ?? item.id
  const next = new Set(list.get())
  if (!next.delete(id)) next.add(id)
  list.set([...next])
}

export type Palette = { id: string; name: string; colors: string[] }
const palettes = kept('forma-palettes', (v): Palette[] =>
  Array.isArray(v)
    ? v.flatMap((p) => {
        const colors = Array.isArray(p?.colors)
          ? p.colors.filter((c: unknown): c is string => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c))
          : []
        return typeof p?.id === 'string' && typeof p.name === 'string' && colors.length
          ? [{ id: p.id, name: p.name.slice(0, 80), colors: colors.slice(0, 24) }]
          : []
      })
    : [],
)
export const usePalettes = palettes.use
export function savePalette(p: Palette) {
  palettes.set([p, ...palettes.get().filter((q) => q.id !== p.id)])
}
export function dropPalette(id: string) {
  palettes.set(palettes.get().filter((p) => p.id !== id))
}
