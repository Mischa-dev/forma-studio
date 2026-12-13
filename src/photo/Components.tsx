import { useState } from 'react'
import type { WorkProps } from '../suite/workbench'
import { type Doc, errorText } from '../suite/model'
import { canLink, instance, detach, syncComponent } from './design'
import '../suite/creative.css'
import './design.css'

export default function Components({ w }: WorkProps) {
  const [doc] = useState(w.d)
  const eligible = doc.items.filter((i) => canLink(i) && !i.locked)
  const [id, pick] = useState(eligible.find((i) => i === w.record)?.id || eligible[0]?.id || '')
  const [chosen, select] = useState<string[]>([])
  const [style, styleOn] = useState(true),
    [content, contentOn] = useState(false)
  const [error, warn] = useState('')
  const source = eligible.find((i) => i.id === id)
  if (!source) return <p>Add or unlock text, a shape, a vector path or an image to create a component.</p>
  const others = doc.items.filter(
    (i) => i !== source && !!source.component && i.component === source.component && i.type === source.type,
  )
  const stale = doc !== w.d
  function apply(make: () => Doc, label: string, copy = false) {
    try {
      if (w.d !== doc) throw Error('The project changed. Reopen Linked components.')
      const next = make()
      w.s.edit(next, label)
      w.s.select(copy ? next.items.at(-1)!.id : id)
      w.close()
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <div className="cr-pane">
      <label>
        Source layer
        <select
          aria-label="Component source"
          value={id}
          onChange={(e) => {
            pick(e.target.value)
            select([])
            warn('')
          }}
        >
          {eligible.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.type}
              {i.component ? ' · linked' : ''}
            </option>
          ))}
        </select>
      </label>
      <small>
        Make an editable copy, then change either layer in Photo. Return here to send specific changes to
        other instances. Nothing propagates automatically.
      </small>
      <div className="s-strip">
        <button
          className="s-action grow"
          disabled={stale || doc.items.length >= 3000}
          onClick={() => apply(() => instance(doc, source), 'Create linked instance', true)}
        >
          Make linked copy
        </button>
        {source.component && (
          <button
            className="s-secondary"
            disabled={stale}
            onClick={() => apply(() => detach(doc, source), 'Detach component')}
          >
            Detach source
          </button>
        )}
      </div>
      {!!others.length && (
        <>
          <b>Update instances</b>
          <div className="cr-scroll">
            {others.map((i) => (
              <label key={i.id}>
                <input
                  type="checkbox"
                  disabled={i.locked}
                  checked={chosen.includes(i.id)}
                  onChange={(e) =>
                    select(e.target.checked ? [...chosen, i.id] : chosen.filter((x) => x !== i.id))
                  }
                />
                <span>
                  {i.name} {i.locked ? '· locked' : i.hidden ? '· hidden' : ''}{' '}
                  {i.text && '· ' + i.text.slice(0, 60)}
                </span>
              </label>
            ))}
          </div>
          <div className="cr-scroll">
            <label>
              <input type="checkbox" checked={style} onChange={(e) => styleOn(e.target.checked)} />
              Appearance · type, fills, strokes and shadows
            </label>
            <label>
              <input type="checkbox" checked={content} onChange={(e) => contentOn(e.target.checked)} />
              Content ·{' '}
              {source.type === 'image'
                ? 'embedded image and development'
                : source.type === 'text'
                  ? 'text and path'
                  : 'shape or vector geometry'}
            </label>
          </div>
          <small>
            Each instance keeps its transform, crop, warp, layer mask and color grade. Check alignment after
            changing an image. Undo reverts the whole update.
          </small>
          <button
            className="s-action"
            disabled={stale || !chosen.length || !(content || style)}
            onClick={() =>
              apply(() => syncComponent(doc, source, chosen, style, content), 'Update linked components')
            }
          >
            Update selected ({chosen.length})
          </button>
        </>
      )}
      {(stale || error) && (
        <p role="alert">{stale ? 'The project changed. Reopen Linked components.' : error}</p>
      )}
    </div>
  )
}
