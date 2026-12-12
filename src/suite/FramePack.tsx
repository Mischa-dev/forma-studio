import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowLeft, Download, Scan, Crosshair } from 'lucide-react'
import { zipSync } from 'fflate'
import { type Workbench } from './workbench'
import { clamp, errorText } from './model'
import { canvas, draw, encode, download, safeFilename } from './media'
import { crops, type Crop } from './framing'
import './framePack.css'

type Snapshot = { source: HTMLCanvasElement; name: string; label: string }

export function useFramePack(w: Workbench) {
  const [frame, setFrame] = useState<Snapshot>()
  const [error, warn] = useState('')
  const launcher = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)

  function button(name: string, label: string, capture: () => Promise<HTMLCanvasElement>) {
    async function open() {
      if (busy.current) return
      busy.current = true
      warn('')
      await w.s.task('Preparing frame…', async () => {
        try {
          const source = await capture()
          crops(source.width, source.height, { x: 0.5, y: 0.5 })
          setFrame({ source, name, label })
        } catch (e) {
          warn(errorText(e))
        }
      })
      busy.current = false
    }
    return (
      <>
        <button className="s-secondary" ref={launcher} onClick={open}>
          <Scan size={16} /> Frame pack · 4 PNG crops
        </button>
        {error && <p role="alert">{error}</p>}
      </>
    )
  }
  const view = frame && (
    <FramePack
      w={w}
      frame={frame}
      back={() => {
        setFrame(undefined)
        requestAnimationFrame(() => launcher.current?.focus())
      }}
    />
  )
  return { button, view }
}

function paint(source: HTMLCanvasElement, r: Crop, output: HTMLCanvasElement) {
  const ctx = draw(output)
  ctx.clearRect(0, 0, output.width, output.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, output.width, output.height)
}

function FramePack({ w, frame, back }: { w: Workbench; frame: Snapshot; back: () => void }) {
  const { name, source, label } = frame
  const [focus, point] = useState({ x: 0.5, y: 0.5 })
  const [error, warn] = useState('')
  const [saving, setSaving] = useState(false)
  const guide = useRef<HTMLButtonElement>(null)
  const mount = useRef<HTMLSpanElement>(null)
  const previews = useRef<HTMLDivElement>(null)
  const frames = crops(source.width, source.height, focus)

  useLayoutEffect(() => {
    mount.current!.append(source)
    const dialog = guide.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
    guide.current?.focus({ preventScroll: true })
    return () => source.remove()
  }, [source])
  useLayoutEffect(() => {
    previews.current?.querySelectorAll('canvas').forEach((c, i) => paint(source, frames[i], c))
  }, [focus, source])

  function aim(e: PointerEvent<HTMLButtonElement>) {
    const r = source.getBoundingClientRect()
    if (!r.width || !r.height) return
    point({ x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) })
  }
  async function save() {
    if (saving) return
    setSaving(true)
    warn('')
    await w.s.task('Packing four PNGs…', async () => {
      try {
        const files: Record<string, Uint8Array> = {}
        for (const f of frames) {
          const out = canvas(f.w, f.h)
          try {
            paint(source, f, out)
            files[f.name + ' ' + f.w + 'x' + f.h + '.png'] = new Uint8Array(
              await (await encode(out)).arrayBuffer(),
            )
          } finally {
            out.width = out.height = 1
          }
        }
        const zip = new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], {
          type: 'application/zip',
        })
        download(zip, safeFilename(name).slice(0, 98) + ' frames.zip')
        w.close()
      } catch (e) {
        warn(errorText(e))
      }
    })
    setSaving(false)
  }
  const position = Math.round(focus.x * 100) + '% across, ' + Math.round(focus.y * 100) + '% down'
  return (
    <section className="fp-pack" aria-label="Frame pack">
      <div className="fp-row">
        <button className="s-secondary" onClick={back} disabled={saving}>
          <ArrowLeft size={15} /> Back
        </button>
        <strong>Frame pack</strong>
        <button className="s-secondary" disabled={saving} onClick={() => point({ x: 0.5, y: 0.5 })}>
          <Crosshair size={15} /> Center
        </button>
      </div>
      <div className="fp-info">
        {label} · {source.width} × {source.height} px
      </div>
      <button
        ref={guide}
        className="fp-source checker"
        aria-label="Place subject"
        aria-describedby="fp-help fp-position"
        disabled={saving}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          aim(e)
        }}
        onPointerMove={(e) => {
          if (e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId)) aim(e)
        }}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Home') return point({ x: 0.5, y: 0.5 })
          const step = e.shiftKey ? 0.1 : 0.01
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
          point((last) => ({ x: clamp(last.x + dx, 0, 1), y: clamp(last.y + dy, 0, 1) }))
        }}
        onClick={(e) => {
          if (e.detail === 0) point({ x: 0.5, y: 0.5 })
        }}
      >
        <span ref={mount} />
        <i aria-hidden="true" style={{ left: focus.x * 100 + '%', top: focus.y * 100 + '%' }} />
      </button>
      <span id="fp-help">Tap the subject or nudge with arrow keys. Hold Shift for larger steps.</span>
      <span id="fp-position" role="status">
        {position}
      </span>
      <div className="fp-previews" ref={previews}>
        {frames.map((f) => (
          <figure key={f.name}>
            <div>
              <canvas
                className="checker"
                width={Math.round((192 * f.w) / Math.max(f.w, f.h))}
                height={Math.round((192 * f.h) / Math.max(f.w, f.h))}
                aria-label={f.name + ' preview'}
              />
            </div>
            <figcaption>
              {f.name} · {f.ratio}
              <small>
                {f.w} × {f.h}
              </small>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="fp-info">Longest edge up to 2048 px. The original stays unchanged.</div>
      {error && <p role="alert">{error}</p>}
      <button className="s-action" onClick={save} disabled={saving}>
        <Download size={16} /> Download 4 PNGs (.zip)
      </button>
    </section>
  )
}
