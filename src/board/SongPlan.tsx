import { useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Play } from 'lucide-react'
import { type Doc, type Item, docSchema, errorText, names, round } from '../suite/model'
import { Modal, IconButton } from '../suite/widgets'
import type { WorkProps } from '../suite/workbench'
import { useDoc } from '../suite/session'
import { placeAsset } from '../suite/creative'
import { download, safeFilename } from '../suite/media'
import { isClip } from './media'
import {
  arrangement,
  arrangementCSV,
  songMaps,
  duration,
  mapCSV,
  reviseMap,
  type SongMap,
  type Timing,
} from './songMap'
import './map.css'

type Row = ReturnType<typeof arrangement>[number]
function Editor({
  row,
  cancel,
  apply,
}: {
  row: Row
  cancel: () => void
  apply: (name: string, t: Timing) => void
}) {
  const { section, head } = row
  const [t, set] = useState<Timing>(section)
  const [name, rename] = useState(head.name)
  const [fixed, fix] = useState(false)
  const [seconds, until] = useState(round(duration(t), 5))
  const bpm = fixed ? (t.bars * t.numerator * 240) / (t.denominator * seconds) : t.bpm
  const valid = Number.isFinite(bpm) && bpm >= 20 && bpm <= 400
  return (
    <form
      className="bm-edit"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) apply(name, { bars: t.bars, numerator: t.numerator, denominator: t.denominator, bpm })
      }}
    >
      <label>
        Section name
        <input
          aria-label="Section name"
          value={name}
          required
          maxLength={120}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <div className="bm-fields">
        <label>
          Bars
          <input
            type="number"
            required
            min={1}
            max={512}
            value={t.bars || ''}
            onChange={(e) => set({ ...t, bars: +e.target.value })}
          />
        </label>
        <label>
          Beats / bar
          <input
            type="number"
            required
            min={1}
            max={32}
            value={t.numerator || ''}
            onChange={(e) => set({ ...t, numerator: +e.target.value })}
          />
        </label>
        <label>
          Beat unit
          <select
            aria-label="Beat unit"
            value={t.denominator}
            onChange={(e) => set({ ...t, denominator: +e.target.value as Timing['denominator'] })}
          >
            {[1, 2, 4, 8, 16, 32].map((n) => (
              <option key={n} value={n}>
                1/{n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Set by
          <select
            aria-label="Set by"
            value={fixed ? 'seconds' : 'bpm'}
            onChange={(e) => {
              if (e.target.value === 'seconds') {
                until(round(duration(t), 5))
                fix(true)
              } else {
                if (valid) set({ ...t, bpm: round(bpm, 5) })
                fix(false)
              }
            }}
          >
            <option value="bpm">Tempo</option>
            <option value="seconds">Duration</option>
          </select>
        </label>
        {fixed ? (
          <label>
            Seconds
            <input
              type="number"
              required
              min={0.001}
              step="any"
              value={seconds || ''}
              onChange={(e) => until(+e.target.value)}
            />
          </label>
        ) : (
          <label>
            Quarter BPM
            <input
              type="number"
              required
              min={20}
              max={400}
              step="any"
              value={t.bpm || ''}
              onChange={(e) => set({ ...t, bpm: +e.target.value })}
            />
          </label>
        )}
      </div>
      <div className="bm-line">
        <small className="grow">
          {valid
            ? round(fixed ? seconds : duration(t), 3) + ' seconds · ' + round(bpm, 2) + ' BPM'
            : 'Choose a duration that fits 20–400 BPM.'}
        </small>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="s-action" disabled={!valid || !name.trim()}>
          Save section
        </button>
      </div>
    </form>
  )
}

export default function SongPlan({
  w,
  focus,
  play,
  close,
}: WorkProps & { focus: (i: Item) => void; play: (i: Item) => void; close: () => void }) {
  const { doc: d, undo, redo } = useDoc(w.s)
  const maps = songMaps(d)
  const [id, pick] = useState(
    () =>
      maps.find(
        (m) =>
          w.s.ids.includes(m.id) ||
          m.sections.some((r) => w.s.ids.includes(r.id) || w.s.ids.includes(r.detail)),
      )?.id,
  )
  const map = maps.find((m) => m.id === id) || maps[0]
  const rows = map ? arrangement(d, map) : []
  const [editing, edit] = useState<Row>()
  const latest = editing && rows.find((r) => r.head.id === editing.head.id)
  const stale =
    editing &&
    (!latest ||
      JSON.stringify(latest.section) !== JSON.stringify(editing.section) ||
      latest.head.name !== editing.head.name)
  const conflict = 'Someone changed this section. Cancel and reopen it to review their edit.'
  const [error, warn] = useState('')
  const [graph, view] = useState(false)
  const [search, filter] = useState('')
  const byId = new Map(d.items.filter((i) => !i.from && !i.hidden).map((i) => [i.id, i]))
  const links = new Map<string, Item[]>()
  for (const i of d.items)
    if (!i.hidden && i.from && i.to) {
      const to = byId.get(i.to)
      if (to) links.set(i.from, [...(links.get(i.from) || []), to])
    }
  const sources = new Map(d.sources.map((q) => [q.id, q]))
  const title = (m: SongMap) => byId.get(m.id)?.text || 'Arrangement ' + (maps.indexOf(m) + 1)
  function run(f: () => Doc, label: string) {
    try {
      if (d !== w.d) throw Error('The board changed. Review the new cards first.')
      const next = f()
      if (!docSchema.safeParse(next).success) throw Error('This change exceeds the board limits.')
      w.s.edit(next, label)
      warn('')
      edit(undefined)
      return true
    } catch (e) {
      warn(errorText(e))
      return false
    }
  }
  function add() {
    const result = placeAsset(d, 0, { id: 'arrangement', title: 'Arrangement ' + (maps.length + 1) })
    if (run(() => result.doc, 'Add song map')) {
      pick(result.rows[0].id)
      w.s.select(result.rows.map((i) => i.id))
      w.tools?.afterPlan?.({ doc: result.doc, selection: w.s.ids, time: 0, steps: ['Song map'] })
    }
  }
  function save(text: string, suffix: string) {
    download(
      new Blob([text], { type: 'text/csv;charset=utf-8' }),
      safeFilename(d.name) + '-' + suffix + '.csv',
    )
  }
  const find = (i: Item) => {
    close()
    focus(i)
  }
  const choose = (i: Item) => (
    <button key={i.id} onClick={() => find(i)}>
      {i.name}
      <ExternalLink size={13} />
    </button>
  )
  return (
    <Modal title="Song & project map" close={close} width={800} cls="bm-modal" subtitle="Boards">
      <div className="bm-wrap">
        <div className="bm-line">
          <button aria-pressed={!graph} onClick={() => view(false)}>
            Arrangement
          </button>
          <button disabled={!!editing} aria-pressed={graph} onClick={() => view(true)}>
            Project map
          </button>
          <span className="grow" />
          <button
            disabled={!undo || !!editing}
            onClick={() => {
              warn('')
              w.s.undo()
            }}
          >
            Undo
          </button>
          <button
            disabled={!redo || !!editing}
            onClick={() => {
              warn('')
              w.s.redo()
            }}
          >
            Redo
          </button>
        </div>
        {(stale || error) && <div role="alert">{stale ? conflict : error}</div>}
        {graph ? (
          <>
            <div className="bm-line">
              <input
                className="grow"
                type="search"
                aria-label="Find board card"
                placeholder="Find a card or reference"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
              <button
                onClick={() => {
                  close()
                  w.show('links')
                }}
              >
                Link a project
              </button>
              <button disabled={!byId.size} onClick={() => save(mapCSV(d), 'map')}>
                Export map CSV
              </button>
            </div>
            <small>
              Follow connections or play a linked copy. Source project access is separate. CSV includes
              visible card text but not media, source IDs or URLs from link fields.
            </small>
            <div className="bm-list">
              {Array.from(byId.values())
                .filter((i) =>
                  (i.name + ' ' + i.type + ' ' + (i.text || '')).toLowerCase().includes(search.toLowerCase()),
                )
                .map((i) => {
                  const ref = i.source ? sources.get(i.source)?.project : null
                  return (
                    <div className="bm-row" key={i.id}>
                      <div className="bm-line">
                        {choose(i)} <small>{ref ? names[ref.kind] + ' copy' : i.type}</small>
                        {isClip(i) && (
                          <IconButton
                            icon={Play}
                            label={'Play ' + i.name}
                            run={() => {
                              close()
                              play(i)
                            }}
                          />
                        )}
                        {links.has(i.id) && (
                          <>
                            →{' '}
                            {links.get(i.id)?.map((o, k) => (
                              <span key={k}>{choose(o)}</span>
                            ))}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              {!byId.size && <p>Add a reference, note or checklist to begin.</p>}
            </div>
          </>
        ) : (
          <>
            <div className="bm-line">
              {map && (
                <select
                  className="grow"
                  aria-label="Song map"
                  value={map.id}
                  disabled={!!editing}
                  onChange={(e) => pick(e.target.value)}
                >
                  {maps.map((m) => (
                    <option key={m.id} value={m.id}>
                      {title(m)}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={add} disabled={!!editing || maps.length >= 64}>
                New song map
              </button>
              {map && (
                <button
                  disabled={!rows.length || !!editing}
                  onClick={() => save(arrangementCSV(d, map), 'arrangement')}
                >
                  Export timeline CSV
                </button>
              )}
            </div>
            {!map ? (
              <p>
                Start a song map with six editable sections, or choose a Song map in Creative library.
                Existing text-only layouts stay untouched.
              </p>
            ) : (
              <>
                <div className="bm-strip" aria-hidden="true">
                  {rows.map(({ head, start, end }, j) => (
                    <div
                      key={head.id}
                      style={{ flexGrow: end - start, opacity: j % 2 ? 0.68 : 1 }}
                      title={head.name}
                    />
                  ))}
                </div>
                <div className="bm-line">
                  <b className="grow">
                    {rows.reduce((n, r) => n + r.section.bars, 0)} bars · {round(rows.at(-1)?.end || 0, 3)} s
                  </b>
                  <button
                    className="s-action"
                    disabled={!!editing}
                    onClick={() => run(() => reviseMap(d, map, { type: 'add' }), 'Add section')}
                  >
                    Add section
                  </button>
                </div>
                <small>
                  Tempo uses quarter notes. Move a section with its notes; detach keeps both cards. Hidden
                  sections don’t count towards the total.
                </small>
                {editing ? (
                  <Editor
                    row={editing}
                    cancel={() => {
                      warn('')
                      edit(undefined)
                    }}
                    apply={(name, patch) =>
                      run(() => {
                        if (stale || !latest) throw Error(conflict)
                        return reviseMap(d, map, { type: 'set', id: latest.head.id, name, patch })
                      }, 'Edit section')
                    }
                  />
                ) : (
                  <div className="bm-list">
                    {rows.map(({ head, section: s, start, end, bar }, j) => {
                      const shift = (by: 1 | -1) =>
                        run(() => reviseMap(d, map, { type: 'move', id: head.id, by }), 'Move section')
                      return (
                        <div className="bm-row" key={head.id}>
                          <div className="bm-line">
                            <small>{j + 1}</small>
                            <button className="bm-title" onClick={() => find(head)}>
                              {head.name}
                            </button>
                            <span className="grow">
                              {round(start, 2)}–{round(end, 2)}s
                            </span>
                            <IconButton
                              label={'Move section ' + (j + 1) + ' earlier'}
                              icon={ArrowLeft}
                              disabled={j === 0 || head.locked}
                              run={() => shift(-1)}
                            />
                            <IconButton
                              label={'Move section ' + (j + 1) + ' later'}
                              icon={ArrowRight}
                              disabled={j === rows.length - 1 || head.locked}
                              run={() => shift(1)}
                            />
                            <button
                              aria-label={'Edit section ' + (j + 1)}
                              disabled={head.locked}
                              onClick={() => edit(rows[j])}
                            >
                              Edit
                            </button>
                            <button
                              aria-label={'Detach section ' + (j + 1)}
                              disabled={head.locked}
                              onClick={() =>
                                run(
                                  () => reviseMap(d, map, { type: 'detach', id: head.id }),
                                  'Detach section',
                                )
                              }
                            >
                              Detach
                            </button>
                          </div>
                          <small>
                            Bar {bar} · {s.bars} bars of {s.numerator}/{s.denominator} · {round(s.bpm, 2)} BPM
                          </small>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
