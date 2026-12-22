import { blank } from '../music'
import { fetchSound } from '../soundSources'
import LibraryPanel, { type Use } from './LibraryPanel'
import { colorSelection, fontSelection } from './applyTo'
import { withLook } from './ColorTools'
import { attachCredit, creditSchema } from './credit'
import { placeAsset } from './creative'
import { chooseStyle, swatches } from './identity'
import type { LibraryItem } from './library'
import { docSchema } from './model'
import type { WorkProps } from './workbench'

/** The library in Photo, Video and Boards. */
export default function SuiteLibrary({ w }: WorkProps) {
  const kind = w.d.kind
  const font = fontSelection(w, 'Font from library')
  const bring = async (file: File) => {
    w.close()
    await w.bring([file])
  }
  function use(item: LibraryItem, file: () => Promise<File>): Use {
    if (item.file || item.pinned) return { label: 'Add', run: async () => bring(await file()) }
    if (item.sound?.sample) {
      const { sample } = item.sound
      return {
        label: 'Add',
        run: async () => {
          const blob = await fetchSound(sample)
          const ext = /\.\w+$/.exec(sample.url)?.[0] || '.mp3'
          const credit = creditSchema.safeParse({
            title: sample.name,
            creator: sample.credit,
            license: sample.license,
            source: sample.source,
          })
          await bring(attachCredit(new File([blob], sample.name + ext, { type: blob.type }), credit.data))
        },
      }
    }
    if (item.font)
      return font
        ? {
            label: 'Use',
            run: () => {
              font(item.font!)
              return 'Used ' + item.name + '.'
            },
          }
        : { note: 'Select text to use it' }
    if (item.look) {
      const ids = new Set(w.movable.filter((i) => i.type !== 'audio').map((i) => i.id))
      return ids.size
        ? {
            label: 'Use',
            run: () => {
              w.s.update(
                {
                  items: w.d.items.map((i) => (ids.has(i.id) ? { ...i, grade: withLook(item.look!, i) } : i)),
                },
                'Look · ' + item.name,
              )
              return 'Used the look “' + item.name + '”.'
            },
          }
        : { note: kind === 'video' ? 'Select a clip to use it' : 'Select a layer to use it' }
    }
    if (item.asset)
      return {
        label: 'Add',
        run: () => {
          const time = w.tools?.time?.() ?? 0
          const { doc, rows } = placeAsset(w.d, time, { id: item.asset! })
          if (!docSchema.safeParse(doc).success) throw Error('This project has no room for another graphic.')
          const selection = rows.map((i) => i.id)
          w.s.edit(doc, 'Place ' + item.name)
          w.s.select(selection)
          w.close()
          w.tools?.afterPlan?.({ doc, selection, time, steps: [item.name] })
        },
      }
    if (item.brush && w.tools?.brush)
      return {
        label: 'Paint',
        run: () => {
          w.close()
          w.tools!.brush!(item.brush!)
        },
      }
    return { note: '' }
  }
  return (
    <LibraryPanel
      app={kind}
      current={w.s.id}
      use={use}
      color={colorSelection(w, 'Color from library')}
      colorUse="what’s selected"
      palette={() => ({ name: w.d.name, colors: [...new Set(swatches(chooseStyle(w.d)))] })}
      song={blank}
    />
  )
}
