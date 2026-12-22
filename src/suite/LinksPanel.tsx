import { themed } from '../look/look'
import { useEffect, useRef, useState } from 'react'
import {
  Link2,
  Unlink,
  RotateCw,
  SquareArrowOutUpRight,
  Search,
  FilePlus2,
  Check,
  RefreshCw,
} from 'lucide-react'
import { type WorkProps } from './workbench'
import { type Source, type Reference, type Workspace, names, accents, errorText, mediaOf } from './model'
import {
  type Available,
  addReference,
  labels,
  projects,
  refreshReference,
  renderReference,
  supported,
} from './links'
import { following } from './live'
import { openLink } from './openLink'
import { ProjectThumb } from './ProjectThumb'
import { IconButton, Help, Tabs, Num } from './widgets'
import { LayerPicker } from './LayerPicker'
import './links.css'

export { openLink }
type Filter = { accept?: (mode: Reference['mode']) => boolean }
export function Choice({
  row,
  target,
  link,
  accept,
}: { row: Available; target: Workspace; link: (input: Reference) => void } & Filter) {
  const modes = supported(row.kind, target).filter((mode) => !accept || accept(mode))
  const [mode, set] = useState(modes[0])
  const [at, seek] = useState(0)
  if (!modes.length) return null
  const title =
    mode === 'image'
      ? 'Link image'
      : mode === 'frame'
        ? 'Link still'
        : mode === 'movie'
          ? 'Link video'
          : 'Link mix'
  return (
    <div className="lr-link-controls">
      <div className="lr-display">
        <ProjectThumb row={row} />
        <span style={{ color: themed(accents[row.kind]) }}>{names[row.kind]}</span>
      </div>
      <div className="s-strip">
        <strong title={row.name}>{row.name}</strong>
        <IconButton icon={SquareArrowOutUpRight} label="Open source in a new tab" run={() => openLink(row)} />
      </div>
      <Help>
        {[
          row.details,
          new Date(row.updated).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Help>
      {modes.length > 1 && (
        <div className="s-tabs">
          {modes.map((m) => (
            <button key={m} aria-pressed={m === mode} onClick={() => set(m)}>
              {labels[m]}
            </button>
          ))}
        </div>
      )}
      {mode === 'frame' && (
        <Num label="Frame time" min={0} max={86400} step={0.01} unit="s" value={at} set={seek} />
      )}
      <Help>
        {target === 'studio'
          ? 'Monitor copy · WebM up to 960 px'
          : mode === 'mix'
            ? 'Full song · 24-bit stereo WAV'
            : mode === 'movie'
              ? 'Rendered sequence · WebM up to 1920 px'
              : mode === 'image'
                ? 'Rendered PNG · Up to 4096 px'
                : 'PNG at the selected time'}
      </Help>
      <button
        className="s-action"
        onClick={() =>
          link({
            kind: row.kind,
            id: row.id,
            version: row.version,
            mode,
            ...(mode === 'frame' ? { at } : {}),
          })
        }
      >
        <Link2 size={15} />
        {title}
      </button>
    </div>
  )
}
export function ProjectPicker({
  list,
  target,
  link,
  accept,
}: { list: Available[]; target: Workspace; link: (input: Reference) => void } & Filter) {
  const [query, search] = useState('')
  const [id, select] = useState('')
  const options = list.filter(
    (q) =>
      supported(q.kind, target).some((mode) => !accept || accept(mode)) &&
      (q.name + ' ' + names[q.kind]).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const row = options.find((q) => q.id === id) || options[0]
  return (
    <div className="lr-picker">
      <div className="lr-left">
        <div className="s-find">
          <Search size={15} />
          <input
            type="search"
            aria-label="Find source project"
            placeholder="Find a project"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="lr-scroll">
          {options.map((q) => (
            <button
              key={q.id}
              className="lr-row"
              aria-pressed={q === row}
              onClick={() => select(q.id)}
              aria-label={'Choose ' + names[q.kind] + ' · ' + q.name}
            >
              <ProjectThumb row={q} />
              <span>
                {q.name}
                <small style={{ color: themed(accents[q.kind]) }}>{names[q.kind]}</small>
              </span>
              {q === row && <Check size={15} />}
            </button>
          ))}
          {!options.length && <Help>{query ? 'No matching projects.' : 'No compatible projects yet.'}</Help>}
        </div>
      </div>
      {row ? (
        <Choice key={row.id} row={row} target={target} link={link} accept={accept} />
      ) : (
        <div className="lr-empty">
          <FilePlus2 />
          <Help>
            {target === 'video'
              ? 'Link a song, image, board or sequence from another project.'
              : target === 'studio'
                ? 'Save a Video project to score it here.'
                : target === 'board'
                  ? 'Link a mix, movie or still to this board.'
                  : 'Save another image, board or video to place a rendered still here.'}
          </Help>
        </div>
      )}
    </div>
  )
}
export default function LinksPanel({ w }: WorkProps) {
  const { s, d } = w
  const refs = d.sources.filter((q) => q.project)
  const [list, set] = useState<Available[]>([]),
    [ready, loaded] = useState(false),
    [error, warn] = useState('')
  const [view, tab] = useState(refs.length ? 'Linked media' : 'Add link')
  const [fit, allowFit] = useState(false)
  const serial = useRef(0)
  const [generation, increment] = useState(0)
  async function refresh() {
    const n = ++serial.current
    warn('')
    try {
      const result = await projects()
      if (n === serial.current) set(result.filter((a) => a.id !== s.id))
    } catch (e) {
      if (n === serial.current) warn(errorText(e))
    } finally {
      if (n === serial.current) loaded(true)
    }
  }
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      ++serial.current
      window.removeEventListener('focus', refresh)
    }
  }, [])
  async function link(input: Reference, source?: Source) {
    const controller = (w.abort = new AbortController())
    try {
      const ok = await s.task('Reading project…', async () => {
        const asset = await renderReference(
          source ? input : await following(s.id, input),
          controller.signal,
          s.setBusy,
        )
        controller.signal.throwIfAborted()
        s.setBusy('Placing media…')
        w.abort = undefined
        if (source) await refreshReference(w, asset, source, fit)
        else await addReference(w, asset)
        return true
      })
      if (ok) {
        s.tell(
          source
            ? 'Linked media updated.'
            : w.d.sources.some((q) => q.project?.id === input.id && q.project.live)
              ? 'Linked. When you change the original, it updates here.'
              : 'Linked. These two projects show each other, so use Project links to refresh this one.',
        )
        w.close()
      }
    } finally {
      w.abort = undefined
    }
  }
  function follow(source: Source, live: boolean) {
    s.update(
      {
        sources: w.d.sources.map((q) =>
          q.id === source.id && q.project ? { ...q, project: { ...q.project, live } } : q,
        ),
      },
      live ? 'Keep up to date' : 'Stop updating',
    )
  }
  function unlink(source: Source) {
    s.update(
      { sources: w.d.sources.map((q) => (q.id === source.id ? { ...q, project: undefined } : q)) },
      'Unlink project',
    )
    if (refs.length <= 1) tab('Add link')
    s.tell('Link removed. This copy stays in your project.')
  }
  return (
    <>
      <div className="s-strip">
        <div className="grow">
          <Tabs
            options={['Add link', 'Linked media', 'Copy layers']}
            value={view}
            set={tab}
            label="Project link mode"
          />
        </div>
        <IconButton
          icon={RefreshCw}
          label="Check for updates"
          run={() => {
            increment((n) => n + 1)
            void refresh()
          }}
        />
      </div>
      {view === 'Copy layers' ? (
        <Help>
          Bring editable layers into this project. Anyone here can reuse the selected layers and their
          original media. Source access stays separate.
        </Help>
      ) : (
        <Help>
          Everyone with access to this project can use the rendered copy. The source keeps its own sharing
          settings.
        </Help>
      )}
      {error && <p role="alert">{error}</p>}
      {!ready ? (
        <Help>Loading projects…</Help>
      ) : view === 'Copy layers' ? (
        <LayerPicker w={w} list={list} generation={generation} />
      ) : view === 'Add link' ? (
        <ProjectPicker target={d.kind} list={list} link={link} />
      ) : (
        <>
          {refs.map((source) => {
            const ref = source.project!
            const found = list.find((p) => p.id === ref.id && p.kind === ref.kind)
            const uses = d.items.filter((i) => mediaOf(i).includes(source.id)).length
            const newer = found && ref.version !== found.version
            return (
              <div className="lr-attached" key={source.id}>
                {found ? <ProjectThumb key={found.id} row={found} /> : <Unlink size={22} />}
                <div>
                  <strong title={source.name}>{source.name}</strong>
                  <small>
                    {names[ref.kind]} · {labels[ref.mode]}
                    {ref.at !== undefined ? ' at ' + ref.at.toFixed(2) + ' s' : ''} · {uses}{' '}
                    {uses === 1 ? 'use' : 'uses'}
                  </small>
                  <small data-changed={newer}>
                    {!found ? 'Source unavailable · Copy kept' : newer ? 'Update available' : 'Up to date'}
                  </small>
                </div>
                <div className="s-strip">
                  {found && (
                    <>
                      <button
                        className={newer ? 's-action' : 's-chip'}
                        aria-label={'Refresh ' + source.name}
                        onClick={() => void link(ref, source)}
                      >
                        <RotateCw size={14} />
                        Refresh
                      </button>
                      <IconButton
                        label={'Open source ' + source.name}
                        icon={SquareArrowOutUpRight}
                        run={() => openLink(found)}
                      />
                    </>
                  )}
                  <IconButton label={'Unlink ' + source.name} icon={Unlink} run={() => unlink(source)} />
                </div>
                {found && (
                  <label className="lr-follow">
                    <input
                      type="checkbox"
                      checked={!!ref.live}
                      onChange={(e) => {
                        const live = e.target.checked
                        if (!live) return follow(source, false)
                        void s.task('Checking the link…', async () => {
                          const next = await following(s.id, ref)
                          if (!next.live)
                            throw Error('These two projects show each other. Keep one of the links manual.')
                          follow(source, true)
                        })
                      }}
                    />
                    Keep up to date
                  </label>
                )}
                {newer && w.root.live.problem(source) && (
                  <p role="alert">It couldn’t update by itself. {w.root.live.problem(source)}</p>
                )}
              </div>
            )
          })}
          {!refs.length && (
            <div className="lr-empty">
              <Link2 />
              <Help>No projects linked yet.</Help>
            </div>
          )}
          {d.kind === 'video' && refs.some((r) => r.duration > 0) && (
            <>
              <label className="s-strip">
                <input type="checkbox" checked={fit} onChange={(e) => allowFit(e.target.checked)} />
                Fit clip ends
              </label>
              <Help>
                Shorten clips if the source is shorter. Full-length clips follow the new duration. Other edits
                stay in place.
              </Help>
            </>
          )}
        </>
      )}
    </>
  )
}
