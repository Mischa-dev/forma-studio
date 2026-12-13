import { useState, useEffect } from 'react'
import { zipSync } from 'fflate'
import { encode, download, safeFilename } from '../suite/media'
import { nano, docSchema, errorText, type Artboard } from '../suite/model'
import { enclose, bounds } from '../suite/geometry'
import type { WorkProps } from '../suite/workbench'
import { snapshot } from '../sdk/capture'
import { artDocument, slotList } from './design'
import ArtStack from './ArtStack'
import '../suite/creative.css'

export default function Artboards({ w }: WorkProps) {
  const [doc] = useState(w.d)
  const [rows, set] = useState(doc.artboards || []),
    [hidden, hide] = useState(!!doc.hideArtboards)
  const [index, pick] = useState(0),
    [error, warn] = useState(''),
    [image, show] = useState(''),
    [busy, wait] = useState(false)
  const row = rows[index]
  const next = { ...doc, artboards: rows, hideArtboards: hidden }
  const valid = docSchema.safeParse(next).success
  useEffect(() => {
    let live = true
    show('')
    warn('')
    if (!row || !valid) return
    const id = setTimeout(
      () =>
        void snapshot(w, artDocument(doc, row), 0)
          .then((c) => {
            if (live) show(c.toDataURL())
          })
          .catch((e) => {
            if (live) warn(errorText(e))
          }),
      160,
    )
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [row, valid])
  function add(mode: string) {
    const { width, height } = doc
    const s = Math.min(width, height)
    const b =
      mode === 'Selection'
        ? enclose(w.selected.map(bounds))
        : mode === 'Square'
          ? { x: (width - s) / 2, y: (height - s) / 2, w: s, h: s }
          : { x: 0, y: 0, w: width, h: height }
    set([
      ...rows,
      {
        id: nano(),
        name: mode + ' ' + (rows.length + 1),
        x: Math.floor(b.x),
        y: Math.floor(b.y),
        w: Math.max(1, Math.ceil(b.x + b.w) - Math.floor(b.x)),
        h: Math.max(1, Math.ceil(b.y + b.h) - Math.floor(b.y)),
      },
    ])
    pick(rows.length)
  }
  function patch(p: Partial<Artboard>) {
    set(rows.map((a) => (a === row ? { ...a, ...p } : a)))
  }
  async function save(all: boolean) {
    wait(true)
    warn('')
    try {
      const packed: Record<string, Uint8Array> = {}
      await w.media.ready(doc)
      let bytes = 0
      for (const [j, a] of (all ? rows : [row]).entries()) {
        const canvas = w.paint.render(artDocument(doc, a))
        const png = await encode(canvas)
        canvas.width = canvas.height = 1
        if (!all) {
          download(png, a.name + '.png')
          return
        }
        bytes += png.size
        if (bytes > 256 * 1024 ** 2) throw Error('Export individual artboards to stay within browser memory.')
        packed[String(j + 1).padStart(2, '0') + '-' + safeFilename(a.name) + '.png'] = new Uint8Array(
          await png.arrayBuffer(),
        )
      }
      download(
        new Blob([new Uint8Array(zipSync(packed, { level: 0 }))], { type: 'application/zip' }),
        doc.name + '-artboards.zip',
      )
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="cr-pane ph-boards">
      <small>
        Use all canvas layers or a separate layer stack for each PNG. Guides stay out of the export.
      </small>
      <div className="s-strip">
        {['Canvas', 'Selection', 'Square'].map((label) => (
          <button
            type="button"
            key={label}
            className="s-secondary"
            disabled={rows.length >= 64 || (label === 'Selection' && !w.selected.length)}
            onClick={() => add(label)}
          >
            + {label}
          </button>
        ))}
      </div>
      {row && (
        <>
          <select aria-label="Choose artboard" value={index} onChange={(e) => pick(+e.target.value)}>
            {rows.map((a, j) => (
              <option key={a.id} value={j}>
                {j + 1} · {a.name}
              </option>
            ))}
          </select>
          <div className="cr-preview">{image && <img alt="Artboard preview" src={image} />}</div>
          <input
            aria-label="Artboard name"
            value={row.name}
            maxLength={120}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <div className="cr-fields">
            {(['x', 'y', 'w', 'h'] as const).map((k, i) => (
              <label key={k}>
                {['Left', 'Top', 'Width', 'Height'][i]}
                <input
                  type="number"
                  value={row[k]}
                  onChange={(e) => patch({ [k]: Math.round(+e.target.value) })}
                />
              </label>
            ))}
          </div>
          <ArtStack key={row.id} doc={doc} row={row} selected={w.selected} patch={patch} />
          <div className="s-strip">
            <button
              className="s-secondary"
              disabled={rows.length >= 64 || !valid}
              onClick={() => {
                set([
                  ...rows,
                  { ...row, id: nano(), name: (row.name + ' copy').slice(0, 120), stack: slotList(doc, row) },
                ])
                pick(rows.length)
              }}
            >
              Duplicate board
            </button>
            <button
              type="button"
              className="s-secondary"
              onClick={() => {
                pick(Math.max(0, index - 1))
                set(rows.filter((a) => a !== row))
              }}
            >
              Remove
            </button>
            <button
              type="button"
              className="s-secondary"
              disabled={!valid || busy || w.d !== doc}
              onClick={() => save(false)}
            >
              Export PNG
            </button>
            <button
              type="button"
              className="s-secondary"
              disabled={!valid || busy || w.d !== doc}
              onClick={() => save(true)}
            >
              ZIP all
            </button>
          </div>
        </>
      )}
      {(!valid || error || w.d !== doc) && (
        <div role="alert">
          {w.d !== doc
            ? 'The project changed. Reopen Artboards.'
            : error || 'Check names and dimensions. Maximum 64 megapixels per frame.'}
        </div>
      )}
      <div className="s-strip">
        <button type="button" className="s-secondary" aria-pressed={!hidden} onClick={() => hide(!hidden)}>
          {hidden ? 'Show guides' : 'Hide guides'}
        </button>
        <button
          type="button"
          className="s-action grow"
          disabled={!valid || busy || w.d !== doc}
          onClick={() => {
            if (w.d !== doc) return
            w.s.edit(next, 'Artboards')
            w.close()
          }}
        >
          Apply artboards
        </button>
      </div>
    </div>
  )
}
