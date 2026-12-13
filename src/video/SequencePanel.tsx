import { useState, useMemo, useEffect } from 'react'
import { Modal } from '../suite/widgets'
import { type Doc, type Item, timecode, errorText } from '../suite/model'
import type { Desk } from './Desk'
import {
  angles,
  programCut,
  arrangeNest,
  nest,
  nests,
  transcript,
  cutTranscript,
  type Switch,
} from './sequence'
import { end, frame, active, unlocked } from './timeline'
import { snapshot } from '../sdk/capture'
import { openClip } from './frames'
import '../suite/creative.css'
import './sequence.css'

type Props = {
  desk: Desk
  doc: Doc
  stale: boolean
  apply: (op: () => { doc: Doc; ids?: string[]; at?: number }, label: string) => void
}
type Mode = 'Transcript cut' | 'Multicam' | 'Nested sequences'
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id]

function Paper({ doc, desk, stale, apply }: Props) {
  const [hidden, include] = useState(false)
  const rows = useMemo(() => transcript(doc, true), [doc])
  const concealed = useMemo(
    () => new Set(doc.items.filter((i) => i.type === 'caption' && i.hidden).map((i) => i.id)),
    [doc],
  )
  const [at, seek] = useState<number>()
  const [still, show] = useState('')
  useEffect(() => {
    if (at === undefined) return
    let live = true
    show('')
    const timer = setTimeout(() => {
      void snapshot(desk.w, doc, at)
        .then((c) => {
          if (live) show(c.toDataURL('image/jpeg', 0.8))
          c.width = c.height = 1
        })
        .catch(() => {
          if (live) show('error')
        })
    }, 100)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [at, desk, doc])
  const [ids, pick] = useState<string[]>([]),
    [search, find] = useState(''),
    [limit, more] = useState(120)
  const [mode, change] = useState<'Lift' | 'Extract'>('Extract')
  const [review, inspect] = useState(false)
  const chosen = new Set(ids)
  const selected = rows.filter((x) => chosen.has(x.key))
  const shown = review
    ? selected
    : rows.filter(
        (r) => (hidden || !concealed.has(r.clip)) && r.text.toLowerCase().includes(search.toLowerCase()),
      )
  if (!rows.length)
    return <p>Add or unlock captions first. Use the Captions panel to import, transcribe or type them.</p>
  return (
    <>
      <small>
        Choose what to remove. Captions with saved word times can be cut by word. Other captions stay whole.
        Open a timestamp to preview that frame without changing your selection.
      </small>
      {at !== undefined &&
        (still === 'error' ? (
          <small>Frame unavailable.</small>
        ) : (
          <div className="cr-preview">{still && <img alt="Transcript frame" src={still} />}</div>
        ))}
      {!!concealed.size && !review && (
        <button className="s-secondary" aria-pressed={hidden} onClick={() => include(!hidden)}>
          Include hidden captions
        </button>
      )}
      {!review && (
        <input
          aria-label="Search transcript"
          placeholder="Find words or phrases"
          value={search}
          onChange={(e) => {
            find(e.target.value)
            more(120)
          }}
        />
      )}
      <div className="sq-scroll">
        {shown.slice(0, limit).map((r) => (
          <div className="sq-line" key={r.key}>
            <button
              className="s-chip"
              onClick={() => {
                seek(r.start)
              }}
            >
              {timecode(r.start, doc.fps)}
            </button>
            <label>
              <input
                type="checkbox"
                aria-label={'Cut ' + r.text}
                checked={chosen.has(r.key)}
                onChange={() => pick(toggle(ids, r.key))}
              />
              <span>
                {concealed.has(r.clip) ? 'Hidden · ' : ''}
                {r.text}
              </span>
            </label>
          </div>
        ))}
        {shown.length > limit && (
          <button className="s-chip" onClick={() => more(limit + 120)}>
            Show more
          </button>
        )}
        {!shown.length && <small>No matching captions.</small>}
      </div>
      <div className="sq-line">
        <b>{ids.length} selected</b>
        <button className="s-secondary" aria-pressed={review} onClick={() => inspect(!review)}>
          {review ? 'All captions' : 'Review selected'}
        </button>
        <button
          className="s-secondary"
          onClick={() => {
            pick([])
            inspect(false)
          }}
        >
          Clear
        </button>
      </div>
      <select
        aria-label="Transcript edit"
        value={mode}
        onChange={(e) => change(e.target.value as typeof mode)}
      >
        <option value="Extract">Close gaps · move markers with the edit</option>
        <option value="Lift">Leave gaps · keep markers in place</option>
      </select>
      <small>
        All unlocked tracks, including music, are cut. Locked clips stay at their original time. Closing gaps
        removes markers inside each cut. Undo restores the entire edit.
      </small>
      <button
        className="s-action"
        disabled={stale || !ids.length}
        onClick={() =>
          apply(() => {
            const result = cutTranscript(doc, ids, mode)
            return { doc: result.doc, at: result.cuts[0].start }
          }, 'Cut transcript')
        }
      >
        Cut selected transcript
      </button>
    </>
  )
}

function Angle({
  clip,
  desk,
  doc,
  at,
  select,
}: {
  clip: Item
  desk: Desk
  doc: Doc
  at: number
  select: () => void
}) {
  const [image, show] = useState('')
  const available = active(clip, at)
  useEffect(() => {
    let live = true
    show('')
    if (!available) return
    const id = setTimeout(async () => {
      const src = doc.sources.find((q) => q.id === clip.source)
      if (!src) return
      let reader: Awaited<ReturnType<typeof openClip>> | undefined
      try {
        reader = await openClip(src, clip, desk.w.media)
        if (!live) return
        const frame = await reader.frame(at - clip.start)
        if (live) show(frame.toDataURL('image/jpeg', 0.68))
        frame.width = frame.height = 1
      } catch {
        if (live) show('error')
      } finally {
        reader?.close()
      }
    }, 160)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [clip, doc, desk, at, available])
  return (
    <button className="sq-cam" disabled={!available} aria-label={'Switch to ' + clip.name} onClick={select}>
      <div>
        {image && image !== 'error' ? (
          <img src={image} alt="" />
        ) : !available ? (
          'Off camera'
        ) : image === 'error' ? (
          'Preview unavailable'
        ) : (
          'Loading…'
        )}
      </div>
      <b>{clip.name}</b>
      <small>
        {clip.start.toFixed(2)}–{end(clip).toFixed(2)}s
      </small>
    </button>
  )
}
function Camera({ doc, desk, stale, apply }: Props) {
  const list = useMemo(() => angles(doc), [doc])
  const [cuts, plan] = useState<Switch[]>([]),
    [at, set] = useState(frame(desk.time, doc.fps)),
    [stop, finish] = useState(Math.max(0, ...list.map(end)))
  const [page, offset] = useState(0)
  if (list.length < 2)
    return (
      <p>
        Align two video clips on the timeline. Unlock their picture tracks and clear mute and solo to make
        both cameras available.
      </p>
    )
  const max = Math.max(...list.map(end))
  const choose = (id: string) =>
    plan([...cuts.filter((q) => q.at !== at), { id, at }].sort((a, b) => a.at - b.at))
  return (
    <>
      <small>
        Scrub aligned originals and choose the camera to start each shot. Another choice at the same frame
        replaces it. Previews show source images before grading.
      </small>
      <input
        type="range"
        min={0}
        max={max}
        step={1 / doc.fps}
        aria-label="Camera scrub"
        value={at}
        onChange={(e) => set(frame(+e.target.value, doc.fps))}
      />
      <div className="sq-pair">
        <label>
          Switch time (s)
          <input
            type="number"
            min="0"
            max={max}
            step="any"
            value={at}
            onChange={(e) => set(Math.max(0, frame(+e.target.value, doc.fps)))}
          />
        </label>
        <label>
          Program end (s)
          <input
            type="number"
            min="0"
            max={max}
            step="any"
            value={stop}
            onChange={(e) => finish(+e.target.value)}
          />
        </label>
      </div>
      <div className="sq-pair">
        {list.slice(page, page + 4).map((i) => (
          <Angle key={i.id} clip={i} at={at} select={() => choose(i.id)} doc={doc} desk={desk} />
        ))}
      </div>
      {list.length > 4 && (
        <div className="sq-line">
          <button className="s-chip" disabled={!page} onClick={() => offset(page - 4)}>
            Previous angles
          </button>
          <button className="s-chip" disabled={page + 4 >= list.length} onClick={() => offset(page + 4)}>
            More angles
          </button>
        </div>
      )}
      <div className="sq-scroll">
        {cuts.map((q, j) => (
          <div key={q.at} className="sq-line">
            <button className="s-chip" onClick={() => set(q.at)}>
              {timecode(q.at, doc.fps)}
            </button>
            <span>{list.find((i) => i.id === q.id)?.name}</span>
            <button
              className="s-chip"
              aria-label={'Remove switch ' + (j + 1)}
              onClick={() => plan(cuts.filter((x) => x !== q))}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <small>
        Adds editable picture cuts above the cameras. The new track is silent: the original mix, titles,
        markers and camera clips stay in place. Transparent shots still show layers below.
      </small>
      <button
        className="s-action"
        disabled={stale || !cuts.length}
        onClick={() =>
          apply(() => {
            const { doc: d, shots } = programCut(doc, cuts, stop)
            return { doc: d, ids: shots.map((x) => x.id), at: shots[0].start }
          }, 'Build camera program')
        }
      >
        Build camera program
      </button>
    </>
  )
}

function Compound({ desk, doc, stale, apply }: Props) {
  const groups = nests(doc)
  const [ids, pick] = useState(desk.selected.map((i) => i.id))
  const [name, type] = useState('Scene ' + (groups.length + 1))
  const [at, move] = useState(desk.time),
    [key, choose] = useState(groups.find((g) => g.items.some((i) => ids.includes(i.id)))?.id || groups[0]?.id)
  const group = groups.find((g) => g.id === key)
  const [search, filter] = useState('')
  return (
    <>
      <small>
        Group clips into a reusable sequence. Child tracks stay expanded so every caption, sound and keyframe
        remains editable. Nest up to eight levels.
      </small>
      <input
        aria-label="Find sequence clips"
        placeholder="Find clips"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="sq-scroll">
        {doc.items
          .filter((i) => i.name.toLowerCase().includes(search.toLowerCase()))
          .map((i) => (
            <label key={i.id}>
              <input
                type="checkbox"
                aria-label={'Nest ' + i.name}
                checked={ids.includes(i.id)}
                onChange={() => pick(toggle(ids, i.id))}
                disabled={!unlocked(doc, i)}
              />
              <span>
                {i.sequence?.map((n) => n.name + ' / ')}
                {i.name} · {timecode(i.start, doc.fps)}
                {!unlocked(doc, i) && ' · locked'}
              </span>
            </label>
          ))}
      </div>
      <div className="sq-line">
        <input
          aria-label="Sequence name"
          maxLength={80}
          value={name}
          onChange={(e) => type(e.target.value)}
        />
        <button
          className="s-action"
          disabled={stale || ids.length < 2}
          onClick={() => apply(() => ({ doc: nest(doc, ids, name), ids }), 'Nest clips')}
        >
          Nest {ids.length} clips
        </button>
      </div>
      {group && (
        <>
          <b>Arrange a sequence</b>
          <select aria-label="Nested sequence" value={key} onChange={(e) => choose(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.items.length} clips ·{' '}
                {timecode(Math.min(...g.items.map((i) => i.start)), doc.fps)}
              </option>
            ))}
          </select>
          <button
            className="s-secondary"
            disabled={stale}
            onClick={() => {
              desk.s.select(group.items.map((i) => i.id))
              desk.set({ sheet: undefined })
            }}
          >
            Select children on timeline
          </button>
          <label>
            Destination (s)
            <input
              type="number"
              min={0}
              max={86400}
              step="any"
              value={at}
              onChange={(e) => move(+e.target.value)}
            />
          </label>
          <small>
            Move or copy on the same tracks without rippling. Overlaps will stack. Timeline markers remain at
            their current times.
          </small>
          <div className="sq-line">
            {(['Move', 'Copy', 'Unnest'] as const).map((action) => (
              <button
                className="s-secondary"
                disabled={stale}
                key={action}
                onClick={() =>
                  apply(() => {
                    const next = arrangeNest(doc, group.id, action, at)
                    return {
                      doc: next,
                      ids: (action === 'Copy' ? next.items.slice(doc.items.length) : group.items).map(
                        (i) => i.id,
                      ),
                      at: action === 'Unnest' ? undefined : at,
                    }
                  }, action + ' sequence')
                }
              >
                {action === 'Unnest' ? 'Unnest' : action + ' sequence'}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}

export default function SequencePanel({ desk, mode }: { desk: Desk; mode: Mode }) {
  const [doc] = useState(desk.d)
  const [error, warn] = useState('')
  const stale = doc !== desk.d
  const close = () => desk.set({ sheet: undefined })
  const props: Props = {
    desk,
    doc,
    stale,
    apply(op, label) {
      try {
        if (desk.d !== doc) throw Error('Timeline changed. Reopen this edit.')
        const { doc: next, ids, at } = op()
        desk.s.edit(next, label)
        desk.s.select(ids || [])
        close()
        if (at !== undefined) desk.player.seek(at, true)
      } catch (e) {
        warn(errorText(e))
      }
    },
  }
  return (
    <Modal title={mode} subtitle="Timeline edits" width={600} close={close}>
      <div className="cr-pane sq-panel">
        {mode === 'Transcript cut' ? (
          <Paper {...props} />
        ) : mode === 'Multicam' ? (
          <Camera {...props} />
        ) : (
          <Compound {...props} />
        )}
        {(stale || error) && <p role="alert">{stale ? 'Timeline changed. Reopen this edit.' : error}</p>}
      </div>
    </Modal>
  )
}
