import { insert } from './browse'
import { fxPresets, makeFxPreset } from './fx'
import { uid } from './model'
import type { Studio } from './studio'
import { localCopy } from './suite/accountShelf'
import LibraryPanel, { type Use } from './suite/LibraryPanel'
import type { LibraryItem } from './suite/library'
import { toShelf, type Transfer } from './suite/storage'

type Props = { s: Studio; attach: (data: Transfer) => Promise<unknown>; close: () => void }
/** The library in Music. */
export default function MusicLibrary({ s, attach, close }: Props) {
  const ready = () => {
    if (s.recording || s.grid) throw Error('Finish recording and return to the arrangement first.')
  }
  function use(item: LibraryItem, file: () => Promise<File>): Use {
    if (item.sound)
      return {
        label: 'Add track',
        run: async () => {
          ready()
          await insert(s, item.sound!, true)
          close()
        },
      }
    if (item.file || item.pinned)
      return {
        label: 'Add',
        run: async () => {
          ready()
          const f = await file()
          // A movie to score is read from this device, so it needs a copy here.
          const { id } = item.file ? await localCopy(item.file, f) : await toShelf(f, f.name, 'board')
          await attach({ files: [f], ids: [id], name: f.name.replace(/\.[^.]*$/, ''), bpm: item.file?.bpm })
          close()
        },
      }
    if (item.chain) {
      const { id, list } = item.chain
      return {
        label: 'Use',
        run: () => {
          const track = s.current.current.tracks.find((t) => t.id === s.track.id)
          if (!track) throw Error('Select a track first.')
          const fx = fxPresets.some((p) => p.id === id)
            ? makeFxPreset(id)
            : list.map((f) => ({ ...f, id: uid() }))
          s.modTrack(track, { fx })
          return 'Put “' + item.name + '” on the “' + track.name + '” track. Undo brings back its old effects.'
        },
      }
    }
    return { note: '' }
  }
  return (
    <LibraryPanel
      app="studio"
      use={use}
      color={(color) => void s.modTrack(s.track, { color })}
      colorUse={'the “' + s.track.name + '” track'}
      song={() => s.current.current}
      sync
    />
  )
}
