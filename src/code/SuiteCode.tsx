import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { WorkProps } from '../suite/workbench'
import { errorText, getTime, timecode, type Doc } from '../suite/model'
import { snapshot } from '../sdk/capture'
import CodePanel from './CodePanel'
import type { Look } from './ask'
import { browserFiles } from './files'
import type { Draft, Host } from './session'

/** The Code panel of Photo, Video and Boards. */
export default function SuiteCode({ w }: WorkProps) {
  const host: Host = {
    current: () => w.s.doc,
    editable: () => w.s.editable,
    files: browserFiles,
    add(result) {
      for (const { source, bytes } of result.files) w.s.files.add(source, new Blob([bytes as BlobPart], { type: source.mime }))
    },
    commit(result, label) {
      if (!w.s.editable) return false
      const before = w.s.doc
      w.s.edit(result.project as Doc, label)
      if (result.changes.length) w.s.tell('Done. ' + result.changes.length + (result.changes.length === 1 ? ' change' : ' changes') + '. Undo takes them back.')
      return w.s.doc !== before || result.project === before
    },
    tell: w.s.tell,
  }
  const look: Look = async ({ result }, area) => {
    const d = result.project as Doc
    const at = d.kind === 'video' ? Math.min(Math.max(0, area.time ?? middle(d)), Math.max(0, getTime(d) - 1 / d.fps)) : 0
    const { width, height } = area
    const zoomed = d.kind !== 'board' && !!width && !!height && width > 0 && height > 0
    // Draw it large enough that the asked part is sharp.
    const grow = zoomed ? Math.min(4, 1000 / Math.max(width, height)) : 1
    const full = await snapshot(w, d, at, zoomed ? { w: d.width * Math.min(1, grow), h: d.height * Math.min(1, grow) } : { w: 1100, h: 1100 })
    let c = full
    if (zoomed) {
      const k = full.width / d.width
      c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(width * k))
      c.height = Math.max(1, Math.round(height * k))
      c.getContext('2d')!.drawImage(full, -(area.left || 0) * k, -(area.top || 0) * k)
    }
    // JPEG has no transparency. A mid gray shows both light and dark edges.
    const flat = document.createElement('canvas')
    flat.width = c.width
    flat.height = c.height
    const ctx = flat.getContext('2d')!
    ctx.fillStyle = '#8a8a8a'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(c, 0, 0)
    return {
      data: flat.toDataURL('image/jpeg', 0.85).split(',')[1],
      label: (d.kind === 'video' ? 'The film at ' + at.toFixed(2) + ' of ' + getTime(d).toFixed(2) + ' seconds' : 'The draft') + (zoomed ? ', from ' + (area.left || 0) + ', ' + (area.top || 0) + ', ' + width + ' by ' + height : ''),
    }
  }
  return <CodePanel name={w.s.id} host={host} look={look} close={w.close} preview={(draft) => <Picture w={w} draft={draft} />} />
}
/** A moment with something to see: most clips have faded in by then. */
const middle = (d: Doc) => {
  const visible = d.items.filter((i) => !i.hidden && i.type !== 'audio')
  const times = visible.map((i) => i.start + i.duration * 0.6)
  const count = (t: number) => visible.filter((i) => i.start <= t && t < i.start + i.duration).length
  return times.sort((a, b) => count(b) - count(a) || a - b)[0] ?? 0
}

function Picture({ w, draft }: WorkProps & { draft: Draft }) {
  const d = draft.result.project as Doc
  const canvas = useRef<HTMLCanvasElement>(null)
  const [at, seek] = useState(() => middle(d))
  const [state, set] = useState('Rendering…')
  const length = getTime(d)
  useEffect(() => {
    let stop = false
    set('Rendering…')
    const timer = setTimeout(
      () =>
        snapshot(w, d, d.kind === 'video' ? Math.min(at, Math.max(0, length - 1 / d.fps)) : 0, { w: 760, h: 560 }).then(
          (c) => {
            const el = canvas.current
            if (stop || !el) return
            el.width = c.width
            el.height = c.height
            el.getContext('2d')!.drawImage(c, 0, 0)
            set('')
          },
          (e) => !stop && set(errorText(e)),
        ),
      d.kind === 'video' ? 100 : 0,
    )
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [d, at])
  return (
    <>
      <div className="code-picture checker">
        <canvas ref={canvas} aria-label="Preview of the draft" />
        {state && (
          <span role="status">
            {state === 'Rendering…' && <LoaderCircle className="ask-rotate" size={14} />} {state}
          </span>
        )}
      </div>
      {d.kind === 'video' && length > 0 && (
        <label className="code-time">
          <input type="range" aria-label="Preview time" min={0} max={length} step={1 / d.fps} value={Math.min(at, length)} onChange={(e) => seek(+e.target.value)} />
          <small>{timecode(at, d.fps)}</small>
        </label>
      )}
    </>
  )
}
