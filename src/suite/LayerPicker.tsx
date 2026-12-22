import { useEffect, useMemo, useState, useRef } from 'react'
import {
  Copy,
  Image as ImageIcon,
  Folder,
  Layers,
  Check,
  Video,
  Music2,
  Type,
  PenLine,
  Search,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react'
import { type Item, type Doc, names, errorText, sizeText, round } from './model'
import type { WorkProps } from './workbench'
import { IconButton, Select, Help, Num } from './widgets'
import { type Available } from './links'
import { Files, load } from './storage'
import { copyable, copyLayers, selectedFiles, type Placement } from './layerTransfer'
import { bounds, enclose, move } from './geometry'
import { tween } from '../video/timeline'
import { Resources } from './media'
import { Painter } from './render'
import { openLink } from './LinksPanel'
import { ProjectThumb } from './ProjectThumb'

function SelectionPreview({ doc, row, items }: { doc: Doc; row: Available; items: Item[] }) {
  const [data, paint] = useState('')
  const [error, show] = useState('')
  useEffect(() => {
    let active = true
    paint('')
    show('')
    if (
      !items.length ||
      items.some((i) => ['audio', 'video', 'motion'].includes(i.type)) ||
      selectedFiles(doc, items).reduce((n, s) => n + s.bytes, 0) > 67108864
    )
      return
    const files = new Files(row.id),
      media = new Resources(files),
      painter = new Painter(media)
    async function render() {
      const selected = items.map((i) => (doc.kind === 'video' ? tween(i, i.start) : i))
      const area = enclose(selected.map(bounds))
      const scale = Math.min(2, 600 / area.w, 380 / area.h)
      const frame = {
        ...doc,
        width: area.w,
        height: area.h,
        background: 'transparent' as const,
        items: selected.map((i) => move(i, -area.x, -area.y)),
      }
      if (doc.kind === 'board') {
        const { boardImage } = await import('../board/operations')
        const output = await boardImage({ media, paint: painter }, { ...doc, items }, area, scale)
        if (active) paint(output.toDataURL())
      } else {
        await media.ready(frame)
        if (active)
          paint(
            painter
              .render(frame, {
                width: Math.max(1, Math.round(area.w * scale)),
                height: Math.max(1, Math.round(area.h * scale)),
                preview: true,
              })
              .toDataURL(),
          )
      }
    }
    const timer = setTimeout(
      () =>
        void render().catch((e) => {
          if (active) show(errorText(e))
        }),
      150,
    )
    return () => {
      active = false
      clearTimeout(timer)
      files.dispose()
      painter.clear()
    }
  }, [doc, items, row.id])
  return (
    <>
      <div className="lr-display lr-compose checker">
        {data ? <img alt="Selected artwork" src={data} /> : <ProjectThumb row={row} />}
        <span>{data ? 'Selection' : 'Project cover'}</span>
      </div>
      {error && <Help>{error}</Help>}
    </>
  )
}
type Opened = { revision: number; doc: Doc }
function Selection({ w, row, data }: { row: Available; data: Opened } & WorkProps) {
  const { s } = w,
    src = data.doc,
    dst = w.d
  const [selected, select] = useState<string[]>([])
  const [filter, filterBy] = useState('')
  const [mode, place] = useState<Placement>(
    src.kind === 'board' || dst.kind === 'board' ? 'Center selection' : 'Fit canvas',
  )
  const [at, seek] = useState(w.tools?.time?.() || 0)
  const [seconds, keep] = useState(5)
  const [masters, preserve] = useState(false)
  const [group, together] = useState(true),
    [markers, cues] = useState(false)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const abort = useRef<AbortController | undefined>(undefined)
  const rows = useMemo(() => copyable(src, dst.kind), [src, dst.kind])
  const layers = useMemo(() => rows.filter((i) => selected.includes(i.id)), [rows, selected])
  const files = useMemo(() => selectedFiles(src, layers, masters), [src, layers, masters])
  const accepted = useMemo(
    () =>
      rows.filter((i) =>
        (i.name + ' ' + i.groupName + ' ' + i.type).toLowerCase().includes(filter.trim().toLowerCase()),
      ),
    [rows, filter],
  )
  const groupName = (i: Item) =>
    src.kind === 'video' ? src.lanes.find((l) => l.id === i.lane)?.name : i.groupName
  const sections = new Map<string, Item[]>()
  for (const i of accepted.slice().reverse()) {
    const name = groupName(i) || 'Layers'
    if (!sections.has(name)) sections.set(name, [])
    sections.get(name)!.push(i)
  }
  function toggle(items: Item[]) {
    const set = new Set(selected),
      all = items.every((i) => set.has(i.id))
    for (const i of items) {
      if (all) set.delete(i.id)
      else set.add(i.id)
    }
    select([...set])
  }
  async function copy() {
    const ctrl = new AbortController()
    abort.current = w.abort = ctrl
    wait(true)
    warn('')
    try {
      const count = await copyLayers(
        w,
        row.id,
        data.revision,
        src,
        selected,
        { mode, at, seconds, group, markers, masters, position: w.tools?.center?.() },
        ctrl.signal,
      )
      s.tell('Copied ' + count + (count === 1 ? ' editable layer.' : ' editable layers.'))
      w.close()
    } catch (e) {
      if (!ctrl.signal.aborted) warn(errorText(e))
    } finally {
      abort.current = undefined
      w.abort = undefined
      wait(false)
    }
  }
  useEffect(() => () => abort.current?.abort(), [])
  const duration =
    src.kind === 'video' && layers.length
      ? Math.max(...layers.map((i) => i.start + i.duration)) - Math.min(...layers.map((i) => i.start))
      : 0
  return (
    <div className="lr-picker lr-composer">
      <section className="lr-left">
        <div className="s-find">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search layers"
            placeholder="Filter layers"
            value={filter}
            onChange={(e) => filterBy(e.target.value)}
          />
        </div>
        <div className="s-strip">
          <button className="s-chip" disabled={!accepted.length || busy} onClick={() => toggle(accepted)}>
            Select {filter ? 'matches' : 'all'}
          </button>
          <button className="s-chip" disabled={!selected.length || busy} onClick={() => select([])}>
            Clear
          </button>
          <small>
            {layers.length} of {rows.length}
          </small>
        </div>
        <div className="lr-scroll lr-layers">
          {[...sections].map(([name, items]) => (
            <div key={name}>
              {(name !== 'Layers' || sections.size > 1) && (
                <button
                  type="button"
                  className="lr-group"
                  onClick={() => toggle(items)}
                  disabled={busy}
                  aria-label={'Toggle group ' + name}
                >
                  <Folder size={14} />
                  <span>{name}</span>
                  <b>{items.length}</b>
                </button>
              )}
              {items.map((i) => {
                const Icon =
                  i.type === 'text' || i.type === 'caption'
                    ? Type
                    : i.type === 'image'
                      ? ImageIcon
                      : i.type === 'video'
                        ? Video
                        : i.type === 'audio'
                          ? Music2
                          : i.type === 'draw' || i.type === 'path'
                            ? PenLine
                            : i.type === 'adjust'
                              ? SlidersHorizontal
                              : Layers
                const active = selected.includes(i.id)
                return (
                  <button
                    className="lr-layer"
                    key={i.id}
                    type="button"
                    aria-label={'Copy ' + i.name}
                    aria-pressed={active}
                    onClick={() => toggle([i])}
                    disabled={busy}
                  >
                    <Icon size={15} style={{ color: i.color }} />
                    <span title={i.name}>
                      {i.name}
                      <small>
                        {i.type}
                        {src.kind === 'video'
                          ? ' · ' + round(i.start, 2) + ' s / ' + round(i.duration, 2) + ' s'
                          : ''}
                      </small>
                    </span>
                    <i>{active && <Check size={13} />}</i>
                  </button>
                )
              })}
            </div>
          ))}
          {!accepted.length && (
            <Help>
              {filter
                ? 'No matching layers.'
                : 'No visible compatible layers here. Choose another project or link a rendered copy.'}
            </Help>
          )}
        </div>
      </section>
      <section className="lr-link-controls">
        <SelectionPreview doc={src} row={row} items={layers} />
        <Select
          label="Layout"
          value={mode}
          values={['Fit canvas', 'Center selection', 'Original size']}
          set={place}
        />
        {dst.kind === 'video' ? (
          <>
            <Num label="Start at" value={at} min={0} max={86399} step={0.01} unit="s" set={seek} />
            {src.kind === 'video' ? (
              <>
                <Help>
                  {round(duration, 2)} s on new tracks. Clip timing, effects and motion stay editable.
                </Help>
                {!!src.markers.length && (
                  <label className="s-strip">
                    <input type="checkbox" checked={markers} onChange={(e) => cues(e.target.checked)} />
                    Copy markers in this range
                  </label>
                )}
              </>
            ) : (
              <Num
                label="Duration"
                min={1 / dst.fps}
                max={86400}
                step={0.01}
                unit="s"
                value={seconds}
                set={keep}
              />
            )}
          </>
        ) : (
          <>
            {src.kind === 'video' && <Help>Graphics use their first frame. Use Add link for footage.</Help>}
            <label className="s-strip">
              <input type="checkbox" checked={group} onChange={(e) => together(e.target.checked)} />
              Group copied layers
            </label>
            {dst.kind === 'photo' && layers.some((i) => i.develop) && (
              <label className="s-strip">
                <input type="checkbox" checked={masters} onChange={(e) => preserve(e.target.checked)} />
                Include the editable image masters
              </label>
            )}
          </>
        )}
        {!!files.length && (
          <details className="lr-files">
            <summary>
              Includes {files.length} full {files.length === 1 ? 'original' : 'originals'} ·{' '}
              {sizeText(files.reduce((n, s) => n + s.bytes, 0))}
            </summary>
            <p>Includes material outside trims, crops and masks.</p>
            {files.map((f) => (
              <small key={f.id}>
                {f.name} · {sizeText(f.bytes)}
              </small>
            ))}
          </details>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="s-action"
          aria-label="Copy selected layers"
          disabled={!selected.length || busy}
          onClick={() => void copy()}
        >
          <Copy size={14} />
          {busy
            ? 'Copying…'
            : selected.length
              ? 'Copy ' + layers.length + (layers.length === 1 ? ' layer' : ' layers')
              : 'Copy selected layers'}
        </button>
      </section>
    </div>
  )
}
export function LayerPicker({ w, list, generation }: { list: Available[]; generation: number } & WorkProps) {
  const options = list.filter((r) => r.kind !== 'studio')
  const [id, choose] = useState(''),
    [data, set] = useState<Opened>(),
    [error, warn] = useState('')
  const row = options.find((r) => r.id === id) || options[0]
  useEffect(() => {
    set(undefined)
    warn('')
    if (!row) return
    let active = true
    load(row.id)
      .then((r) => {
        if (!r.doc) throw Error('Could not load these layers.')
        if (active) set({ doc: r.doc, revision: r.revision })
      })
      .catch((e) => {
        if (active) warn(errorText(e))
      })
    return () => {
      active = false
    }
  }, [row?.id, row?.version, generation])
  if (!row)
    return (
      <div className="lr-empty">
        <Layers size={24} />
        <Help>Save a project in Photo, Video or Boards to copy its layers here.</Help>
      </div>
    )
  return (
    <>
      <div className="s-strip lr-origin">
        <select
          aria-label="Source project"
          className="grow"
          value={row.id}
          onChange={(e) => choose(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {names[o.kind]} · {o.name}
            </option>
          ))}
        </select>
        <IconButton label="Open source in a new tab" icon={ArrowUpRight} run={() => openLink(row)} />
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : data ? (
        <Selection w={w} key={row.id + '-' + data.revision} row={row} data={data} />
      ) : (
        <Help>Loading layers…</Help>
      )}
    </>
  )
}
