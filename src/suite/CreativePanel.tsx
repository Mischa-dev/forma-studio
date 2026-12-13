import { useEffect, useState } from 'react'
import { assets, placeAsset } from './creative'
import { snapshot } from '../sdk/capture'
import { docSchema, errorText, fonts } from './model'
import type { WorkProps } from './workbench'
import './creative.css'

export default function Creative({ w, shelfQuery }: WorkProps & { shelfQuery?: string }) {
  const doc = w.d
  const all = assets.filter((a) => !a.only || a.only === doc.kind)
  const [localQuery, setQuery] = useState(''),
    [id, choose] = useState(doc.kind === 'board' ? 'brief' : doc.kind === 'video' ? 'slate' : 'helix')
  const [title, setTitle] = useState(''),
    [subtitle, setSub] = useState(''),
    [tempo, setTempo] = useState(doc.bpm)
  const [color, setColor] = useState('#d4fc64'),
    [image, show] = useState(''),
    [error, warn] = useState('')
  const [font, setFont] = useState<(typeof fonts)[number] | undefined>()
  const query = shelfQuery ?? localQuery
  const list = all.filter((a) =>
    query
      .toLowerCase()
      .split(/\s+/)
      .every((term) =>
        [...Object.values(a), ...(a.category === 'Type' ? fonts : [])].join(' ').toLowerCase().includes(term),
      ),
  )
  const active = list.find((a) => a.id === id) || list[0]
  const key = active?.id,
    time = w.tools?.time?.() ?? 0
  const make = () =>
    placeAsset(doc, time, {
      id: key,
      title,
      subtitle,
      color,
      tempo,
      font: active?.category === 'Type' ? font : undefined,
    })
  useEffect(() => {
    let current = true
    show('')
    warn('')
    if (!key) return
    const timer = setTimeout(async () => {
      try {
        const { doc: d, rows } = make()
        const preview = await snapshot(w, { ...d, items: rows, background: '#15161c' }, time + 1.3)
        if (current) show(preview.toDataURL())
      } catch (e) {
        if (current) warn(errorText(e))
      }
    }, 100)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, title, subtitle, color, tempo, doc, time, font])
  function apply() {
    try {
      const result = make()
      if (doc !== w.d) throw Error('The document has changed. Review the updated preview.')
      if (!docSchema.safeParse(result.doc).success) throw Error('Check the project size and asset settings.')
      const selection = result.rows.map((i) => i.id)
      w.s.edit(result.doc, 'Place ' + active.name)
      w.s.select(selection)
      w.close()
      w.tools?.afterPlan?.({ doc: result.doc, selection, time, steps: [active.name] })
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <div className="cr-pane">
      {shelfQuery === undefined && (
        <input
          type="search"
          aria-label="Find creative assets"
          value={query}
          placeholder="Search artwork, type and presets…"
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="cr-grid">
        <div className="cr-list">
          {list.map((a) => (
            <button type="button" key={a.id} aria-pressed={a === active} onClick={() => choose(a.id)}>
              {a.name}
              <small>{a.category}</small>
            </button>
          ))}
          {!list.length && 'No matching artwork.'}
        </div>
        <div className="cr-edit">
          <div className="cr-preview">
            {active && image ? (
              <img src={image} alt={active.name + ' preview'} />
            ) : key && !error ? (
              'Rendering…'
            ) : (
              'Select a preset'
            )}
          </div>
          {active && (
            <>
              <div className="s-strip">
                <b className="grow">{active.name}</b>Accent
                <input
                  type="color"
                  aria-label="Asset color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
              </div>
              {['Type', 'Layout'].includes(active.category) && (
                <>
                  <input
                    aria-label="Asset title"
                    placeholder={active.category === 'Layout' ? active.name : 'Title'}
                    value={title}
                    maxLength={48}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <input
                    aria-label="Asset subtitle"
                    placeholder={active.category === 'Layout' ? 'First card details' : 'Subtitle'}
                    value={subtitle}
                    maxLength={80}
                    onChange={(e) => setSub(e.target.value)}
                  />
                </>
              )}
              {active.category === 'Type' && (
                <label>
                  Title typeface
                  <select
                    aria-label="Title typeface"
                    value={font || ''}
                    onChange={(e) => setFont(fonts.find((name) => name === e.target.value))}
                  >
                    <option value="">Use preset</option>
                    {fonts.map((name, i) => (
                      <option key={name} value={name}>
                        {name}
                        {i < 5 ? ' · bundled' : ' · device'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {key === 'arrangement' && (
                <label>
                  Tempo · {tempo} BPM · Edit sections in Board actions → Song & project map
                  <input
                    type="range"
                    min="20"
                    max="400"
                    value={tempo}
                    onChange={(e) => setTempo(+e.target.value)}
                  />
                </label>
              )}
            </>
          )}
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="s-strip">
        <small className="grow">
          Forma Originals · Editable layers{doc.kind === 'video' ? ' at playhead' : ''}
        </small>
        <button type="button" className="s-action" onClick={apply} disabled={!active || !!error}>
          Place in project
        </button>
      </div>
    </div>
  )
}
