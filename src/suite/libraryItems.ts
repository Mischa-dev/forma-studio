import { useEffect, useMemo, useState } from 'react'
import { home } from '../home'
import { loopEntries, presetEntries, instrumentEntries, sampleEntry, type Entry as Sound } from '../browse'
import { getSounds } from '../soundSources'
import { factory } from '../orbit/presets'
import { localPatches } from '../orbit/Library'
import { fxPresets } from '../fx'
import { savedChains } from '../chains'
import { brushes, savedBrushes } from '../photo/brushes'
import { errorText, fonts, gradeSchema, names, type Workspace } from './model'
import { assets } from './creative'
import { kits, swatches } from './identity'
import { looks } from './grade'
import { useAddedFonts, fontLabel } from './fonts'
import { type SavedLook, Files, load, savedLooks, shelfList } from './storage'
import { type Entry as MediaFile, type AccountShelf, accountList } from './accountShelf'
import { projects } from './links'
import { collect } from './mood'
import { type LibraryItem, everywhere, takes, usePalettes, visual } from './library'

const sound = (e: Sound): LibraryItem => ({
  id: 'sound:' + e.id,
  shelf: 'Sounds',
  name: e.name,
  about: [e.pack, e.category, e.bpm && e.bpm + ' BPM'].filter(Boolean).join(' · '),
  terms: [e.kind, e.key, ...e.tags].join(' '),
  // Loops written as notes, and instruments, need Music to play them.
  works: e.sample ? ['studio', 'video', 'board'] : ['studio'],
  sound: e,
})
const file = (e: MediaFile): LibraryItem => ({
  id: 'file:' + e.id,
  shelf: e.mime.startsWith('audio/') ? 'Sounds' : 'Pictures',
  name: e.name,
  about: e.owner ? 'Your account' : 'From ' + names[e.app],
  terms: [e.mime.split('/')[0], 'media shelf', e.owner, e.credit?.creator].join(' '),
  works: takes(e.mime),
  file: e,
})
/** What comes with Forma. */
const builtin: LibraryItem[] = [
  ...factory.map(({ preset, tags, category }, n) =>
    sound({
      kind: 'Instruments',
      id: 'orbit-' + n,
      name: preset.orbit.name,
      category,
      pack: 'Orbit',
      tags: [...tags, 'synth', 'patch'],
      voice: preset,
    }),
  ),
  ...presetEntries.map(sound),
  ...instrumentEntries.map(sound),
  ...fonts.map((f): LibraryItem => ({
    id: 'font:' + f,
    shelf: 'Fonts',
    name: fontLabel(f),
    about: 'Comes with Forma',
    works: visual,
    font: f,
  })),
  ...kits.map((k): LibraryItem => ({
    id: 'kit:' + k.name,
    shelf: 'Colors',
    name: k.name,
    about: 'Style kit',
    works: everywhere,
    colors: swatches(k),
  })),
  ...Object.entries(looks)
    .filter(([, look]) => Object.keys(look).length)
    .map(([name, look]): LibraryItem => ({
      id: 'look:' + name,
      shelf: 'Presets',
      name,
      about: 'Look',
      terms: 'color grade filter',
      works: ['photo', 'video'],
      look,
    })),
  ...assets.map((a): LibraryItem => ({
    id: 'asset:' + a.id,
    shelf: 'Presets',
    name: a.name,
    about: a.category,
    terms: a.tags + ' creative artwork',
    works: a.only ? [a.only] : visual,
    asset: a.id,
  })),
  ...brushes.map((b): LibraryItem => ({
    id: 'brush:' + b.id,
    shelf: 'Presets',
    name: b.name,
    about: 'Brush · ' + b.group,
    works: ['photo'],
    brush: b,
  })),
  ...fxPresets.map((p): LibraryItem => ({
    id: 'chain:' + p.id,
    shelf: 'Presets',
    name: p.name,
    about: 'Effect chain',
    terms: p.description,
    works: ['studio'],
    chain: { id: p.id, name: p.name, list: [] },
  })),
]
const loops = loopEntries.map(sound)
const boardLimit = 12

/** Everything in the library, as it loads. */
export function useLibrary(current?: string) {
  const [bank, setBank] = useState<LibraryItem[]>([]),
    [device, setDevice] = useState<MediaFile[]>([]),
    [account, setAccount] = useState<MediaFile[]>([]),
    [mine, setMine] = useState<SavedLook[]>([]),
    [boards, setBoards] = useState<LibraryItem[]>([]),
    [error, warn] = useState('')
  const [files] = useState(() => new Map<string, Files>())
  const families = useAddedFonts(),
    palettes = usePalettes()
  const pin = async (e: MediaFile) => setAccount((await accountList({ action: e.pinned ? 'unpin' : 'pin', id: e.id })).items)
  const refresh = async () => setDevice(await shelfList())
  useEffect(() => {
    let live = true
    const step = <T,>(work: Promise<T>, then: (v: T) => void) =>
      void work.then((v) => live && then(v)).catch((e) => live && warn(errorText(e)))
    step(getSounds(), (rows) => setBank(rows.map((r) => sound(sampleEntry(r)))))
    step(shelfList(), setDevice)
    step(savedLooks(), setMine)
    if (home.hosted && home.user) step(accountList(), (v: AccountShelf) => setAccount(v.items))
    step(
      (async () => {
        const recent = (await projects())
          .filter((p) => p.kind === 'board' && p.id !== current)
          .sort((a, b) => b.updated - a.updated)
          .slice(0, boardLimit)
        for (const board of recent) {
          if (!live) return
          // One board that can't be opened shouldn't hide the others.
          const doc = await load(board.id).then(
            (r) => r.doc,
            () => undefined,
          )
          if (!doc || !live) continue
          files.set(board.id, new Files(board.id))
          const found = collect(doc),
            about = 'On “' + board.name + '”'
          const rows = [
            ...[...found.pictures, ...found.videos, ...found.sounds].map(({ name, src }): LibraryItem => ({
              id: 'board:' + board.id + ':' + src.id,
              shelf: src.mime.startsWith('audio/') ? 'Sounds' : 'Pictures',
              name,
              about,
              terms: src.mime.split('/')[0] + ' moodboard',
              works: takes(src.mime),
              pinned: { board: board.id, src },
            })),
            ...found.palettes.map((p): LibraryItem => ({
              id: 'board:' + board.id + ':' + p.id,
              shelf: 'Colors',
              name: p.name,
              about,
              terms: 'moodboard palette',
              works: everywhere,
              colors: p.colors,
            })),
          ]
          setBoards((list) => [...list, ...rows])
        }
      })(),
      () => {},
    )
    return () => {
      live = false
      files.forEach((f) => f.dispose())
      files.clear()
    }
  }, [])
  // Things kept in the browser's small storage, read once per opening.
  const [local] = useState((): LibraryItem[] => [
    ...localPatches().map((q) => ({
      ...sound({
        kind: 'Instruments',
        id: 'patch:' + q.orbit.name,
        name: q.orbit.name,
        category: 'Patch',
        pack: 'Your synth sounds',
        tags: ['synth'],
        voice: q,
      }),
    })),
    ...savedBrushes().map((b): LibraryItem => ({
      id: 'brush:' + b.id,
      shelf: 'Presets',
      name: b.name,
      about: 'Your brush',
      works: ['photo'],
      brush: b,
    })),
    ...savedChains().map((c): LibraryItem => ({
      id: 'chain:' + c.id,
      shelf: 'Presets',
      name: c.name,
      about: 'Your effect chain',
      works: ['studio'],
      chain: c,
    })),
  ])
  const added = families.map((f) => f.family).join('\n')
  const items = useMemo(
    () => [
      // Your own things come first, then what Forma comes with.
      ...account.map(file),
      ...device.map(file),
      ...boards,
      ...palettes.map((p): LibraryItem => ({
        id: 'palette:' + p.id,
        shelf: 'Colors',
        name: p.name,
        about: 'Saved colors',
        works: everywhere,
        colors: p.colors,
        own: true,
      })),
      ...(added ? added.split('\n') : []).map((f): LibraryItem => ({
        id: 'font:' + f,
        shelf: 'Fonts',
        name: f,
        about: 'Added by you',
        works: visual,
        font: f,
      })),
      ...mine.flatMap((l): LibraryItem[] => {
        const look = gradeSchema.safeParse(l.grade)
        return look.success
          ? [
              {
                id: 'look:' + l.id,
                shelf: 'Presets',
                name: l.name,
                about: 'Your look',
                terms: 'color grade filter',
                works: ['photo', 'video'],
                look: look.data,
              },
            ]
          : []
      }),
      ...local,
      ...bank,
      ...loops,
      ...builtin,
    ],
    [account, device, boards, palettes, added, mine, local, bank],
  )
  return { items, error, files, pin, refresh }
}
/** The items a workspace can use come first. */
export const usableFirst = (items: LibraryItem[], app: Workspace) => [
  ...items.filter((i) => i.works.includes(app)),
  ...items.filter((i) => !i.works.includes(app)),
]
