import { tone } from '../suite/paper'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { ArrowLeft, Download, HardDrive } from 'lucide-react'
import { Color, Slider, Help } from '../suite/widgets'
import { canvas, draw, download, encode, mini, safeFilename } from '../suite/media'
import { type Doc, errorText } from '../suite/model'
import { type Workbench } from '../suite/workbench'
import { toShelf } from '../suite/storage'
import { visibleBounds } from './trim'
import { distanceField, outlinePixels, maxBorder, stickerSize } from './stickerMask'

function stamp(w: Workbench, d: Doc) {
  const sheet = w.paint.render(d, { background: 'transparent' })
  try {
    const ctx = draw(sheet)
    const box = visibleBounds(
      sheet.width,
      sheet.height,
      (y, n) => ctx.getImageData(0, y, sheet.width, n).data,
    )
    if (!box) throw Error('Show a layer with visible artwork before making a sticker.')
    // Crop before reducing the resolution. A small logo on a poster should
    // keep its original detail, not become a thumbnail of a thumbnail.
    const scale = Math.min(1, stickerSize / Math.max(box.w, box.h))
    const source = canvas(box.w * scale, box.h * scale)
    const out = draw(source)
    out.imageSmoothingQuality = 'high'
    out.drawImage(sheet, box.x, box.y, box.w, box.h, 0, 0, source.width, source.height)
    const field = distanceField(
      out.getImageData(0, 0, source.width, source.height).data,
      source.width,
      source.height,
    )
    return { source, field, scaled: scale < 1 }
  } finally {
    sheet.width = sheet.height = 1
  }
}

export function StickerOutput({ w, back }: { w: Workbench; back: () => void }) {
  const [doc] = useState(w.d)
  const [art, display] = useState<ReturnType<typeof stamp>>()
  const [border, stroke] = useState(12),
    [padding, pad] = useState(8),
    [color, pick] = useState('#ffffff')
  const [error, warn] = useState(''),
    [renderError, fail] = useState(''),
    [busy, save] = useState(false)
  const output = useRef<HTMLCanvasElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const space = border + padding
  useEffect(() => {
    let live = true
    first.current?.focus()
    w.media
      .ready(doc)
      .then(() => {
        if (live) display(stamp(w, doc))
      })
      .catch((e) => {
        if (live) warn(errorText(e))
      })
    return () => {
      live = false
    }
  }, [w, doc])
  useLayoutEffect(() => {
    if (!art || !output.current) return
    try {
      const { source, field } = art
      const ctx = draw(output.current)
      const mask = ctx.createImageData(field.width, field.height)
      outlinePixels(mask.data, field, border, tone(color))
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      ctx.putImageData(mask, space - maxBorder, space - maxBorder)
      ctx.drawImage(source, space, space)
      fail('')
      warn('')
    } catch (e) {
      fail(errorText(e))
    }
  }, [art, border, color, space])

  async function send(shelf: boolean) {
    const result = output.current
    if (!result || busy || renderError) return
    save(true)
    const name = safeFilename(doc.name).slice(0, 100) + ' sticker.png'
    try {
      const thumb = shelf ? mini(result, result.width, result.height) : undefined
      const png = await encode(result)
      if (shelf) {
        await toShelf(png, name, 'photo', undefined, thumb)
        w.s.tell('Added “' + name + '” to the media shelf')
      } else download(png, name)
      w.close()
    } catch (e) {
      warn(errorText(e))
    } finally {
      save(false)
    }
  }
  return (
    <>
      <div className="s-strip">
        <button ref={first} className="s-secondary" disabled={busy} onClick={back}>
          <ArrowLeft size={15} /> Back
        </button>
        <strong>Sticker PNG</strong>
        {art && (
          <span className="s-meta">
            {art.source.width + 2 * space} × {art.source.height + 2 * space} px
          </span>
        )}
      </div>
      {(renderError || error) && <p role="alert">{renderError || error}</p>}
      {!art && !error && <span role="status">Tracing visible layers…</span>}
      {art && (
        <>
          <div className="s-preview checker">
            <canvas
              aria-label="Sticker preview"
              width={art.source.width + 2 * space}
              height={art.source.height + 2 * space}
              ref={output}
              style={{ width: '100%', height: '100%', display: 'block', objectFit: 'contain' }}
            />
          </div>
          <Color label="Border color" value={color} set={pick} />
          <Slider
            label="Border width"
            value={border}
            set={(n) => stroke(Math.round(n))}
            min={1}
            max={maxBorder}
            reset={12}
            unit="px"
          />
          <Slider
            label="Clear margin"
            value={padding}
            set={(n) => pad(Math.round(n))}
            min={0}
            max={64}
            reset={8}
            unit="px"
          />
          <Help>
            Uses visible layers without the canvas color.{' '}
            {art.scaled && 'Artwork fits within ' + stickerSize + ' px. '}For a shaped edge, cut out the
            subject first with Shift + M.
          </Help>
          <div className="s-strip">
            <button className="s-secondary" disabled={busy || !!renderError} onClick={() => void send(true)}>
              <HardDrive size={15} />
              Add to shelf
            </button>
            <button
              className="s-action grow"
              disabled={busy || !!renderError}
              onClick={() => void send(false)}
            >
              <Download size={15} />
              Save sticker
            </button>
          </div>
        </>
      )}
    </>
  )
}
