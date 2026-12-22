import { nearest } from '../suite/paper'
import { useState } from 'react'
import type { Artboard, Doc, Item } from '../suite/model'
import { type Slot, slotList } from './design'
import './design.css'
export default function ArtStack({
  doc,
  row,
  selected,
  patch,
}: {
  doc: Doc
  row: Artboard
  selected: Item[]
  patch: (x: Partial<Artboard>) => void
}) {
  const [id, choose] = useState('')
  const [revision, resetOffsets] = useState(0)
  const list = slotList(doc, row),
    layerByID = new Map(doc.items.map((i) => [i.id, i]))
  const index = list.findIndex((x) => x.id === id)
  const key = index >= 0 ? index : list.length - 1
  const active = list[key]
  const included = new Set(list.map((p) => p.id))
  const extra = doc.items.filter((i) => !included.has(i.id))
  const ordered = Array.from(list).reverse()
  const update = (stack: Slot[]) => patch({ stack })
  const swap = (by: number) => {
    const stack = list.slice()
    stack.splice(key + by, 0, ...stack.splice(key, 1))
    choose(active.id)
    update(stack)
  }
  return (
    <div className="ph-stack">
      <div className="s-strip">
        <button
          className="s-secondary grow"
          aria-pressed={!!row.stack}
          onClick={() => patch({ stack: row.stack ? undefined : list })}
        >
          {row.stack ? 'Use canvas order' : 'Customize layers'}
        </button>
        <button
          className="s-secondary"
          disabled={!selected.length}
          onClick={() => {
            resetOffsets((r) => r + 1)
            update(selected.map(({ id }) => ({ id })))
            choose('')
          }}
        >
          Selection only
        </button>
      </div>
      {row.stack && (
        <>
          <small>
            Top layer first. Reorder and offset here without moving the original. Hidden layers stay hidden.
            Clip and adjustment layers use this stack. Clipped layers without a visible base are omitted.
          </small>
          <label>
            Layer stack ({list.length})
            <select
              aria-label="Artboard layer"
              value={active?.id || ''}
              onChange={(e) => choose(e.target.value)}
            >
              {!list.length && <option value="">No layers</option>}
              {ordered.map((x) => {
                const i = layerByID.get(x.id)!
                return (
                  <option value={i.id} key={i.id}>
                    {i.groupName ? i.groupName + ' / ' : ''}
                    {i.name}
                    {i.hidden ? ' · hidden' : ''}
                    {i.component ? ' · linked' : ''}
                  </option>
                )
              })}
            </select>
          </label>
          {active && (
            <>
              <div className="s-strip">
                <button className="s-secondary" disabled={key === list.length - 1} onClick={() => swap(1)}>
                  Raise
                </button>
                <button className="s-secondary" disabled={key === 0} onClick={() => swap(-1)}>
                  Lower
                </button>
                <button className="s-secondary" onClick={() => update(list.filter((x) => x !== active))}>
                  Exclude layer
                </button>
              </div>
              {layerByID.get(active.id)?.type !== 'adjust' && (
                <div className="ph-offset">
                  {(['dx', 'dy'] as const).map((field) => (
                    <label key={field}>
                      Offset {field === 'dx' ? 'X' : 'Y'}
                      <input
                        type="number"
                        key={active.id + ':' + revision}
                        defaultValue={active[field] ?? 0}
                        onChange={(e) =>
                          update(list.map((x) => (x === active ? { ...x, [field]: +e.target.value } : x)))
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
          {extra.length > 0 && (
            <label>
              Include a layer
              <select
                aria-label="Include layer"
                value=""
                onChange={(e) => {
                  const id = e.target.value
                  update([...list, { id }])
                  choose(id)
                }}
              >
                <option value="" disabled>
                  Choose from canvas…
                </option>
                {extra.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      <div className="s-strip">
        <select
          aria-label="Artboard background"
          value={row.background ? (row.background === 'transparent' ? 'transparent' : 'solid') : 'canvas'}
          onChange={(e) =>
            patch({
              background:
                e.target.value === 'canvas'
                  ? undefined
                  : e.target.value === 'solid'
                    ? '#ffffff'
                    : 'transparent',
            })
          }
        >
          <option value="canvas">Canvas background</option>
          <option value="transparent">Transparent</option>
          <option value="solid">Solid color</option>
        </select>
        {row.background && row.background !== 'transparent' && (
          <input
            aria-label="Artboard color"
            type="color"
            value={nearest(row.background)}
            onChange={(e) => patch({ background: e.target.value })}
          />
        )}
      </div>
    </div>
  )
}
