import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight,
  CalendarArrowDown,
  Clapperboard,
  Flag,
  ListChecks,
  RefreshCw,
  Search,
  CalendarDays,
} from 'lucide-react'
import { home, request } from '../../home'
import { load, type LocalEntry } from '../../suite/storage'
import { errorText, projectURL } from '../../suite/model'
import { download } from '../../suite/media'
import { Modal, IconButton } from '../../suite/widgets'
import { type AgendaRow, order, schedule } from './work'
import { calendar } from './export'
import { localDay, plus } from './calendar'
import { Person, Deadline } from './Views'
import '../../suite/workspace.css'
import './planner.css'

type Summary = Pick<LocalEntry, 'id' | 'name' | 'updated' | 'kind'>
type Task = AgendaRow & { boardId: string; board: string }
type Cursor = { start: number; part: number }
type Page = { entries: { id: string; rows: AgendaRow[] }[]; next?: Cursor }
async function read(boards: Summary[], stop: () => boolean) {
  const names = new Map(boards.map((i) => [i.id, i.name]))
  const out: Task[] = []
  const add = (id: string, rows: AgendaRow[]) => {
    for (const row of rows) out.push({ ...row, boardId: id, board: names.get(id)! })
  }
  if (home.hosted) {
    for (let k = 0; k < boards.length; k += 64) {
      const ids = boards.slice(k, k + 64).map((i) => i.id)
      let cursor: Cursor | undefined
      do {
        if (stop()) return []
        const result: Page = await request('docs', { action: 'agenda', ids, ...cursor })
        for (const entry of result.entries) add(entry.id, entry.rows)
        cursor = result.next
      } while (cursor)
    }
  } else {
    for (const board of boards) {
      if (stop()) return []
      const { doc } = await load(board.id)
      if (doc) add(board.id, schedule(doc))
    }
  }
  return out.sort(order)
}
function group(t: Task, today: string, week: string) {
  return !t.due
    ? 'No date'
    : t.due < today
      ? 'Overdue'
      : t.due === today
        ? 'Today'
        : t.due < week
          ? 'Coming up'
          : 'Later'
}
const groups = ['Overdue', 'Today', 'Coming up', 'Later', 'No date']
function jump(q: Task) {
  const url = new URL(projectURL('board', q.boardId))
  const hash = new URLSearchParams(url.hash.slice(1))
  hash.set('plan', q.key)
  url.hash = hash.toString()
  location.assign(url.href)
}
export default function Agenda({ index, close }: { index: Summary[]; close: () => void }) {
  const boards = useMemo(() => index.filter((i) => i.kind === 'board'), [index])
  const version = JSON.stringify(boards.map((q) => [q.id, q.updated, q.name]))
  const [data, set] = useState<{ version: string; rows: Task[] }>(),
    [message, fail] = useState('')
  const [owner, who] = useState(''),
    [board, pick] = useState(''),
    [phrase, search] = useState('')
  const [count, refresh] = useState(0),
    [limit, expand] = useState(100)
  const loading = data?.version !== version
  useEffect(() => {
    let live = true
    fail('')
    read(boards, () => !live)
      .then((rows) => {
        if (live) set({ version, rows })
      })
      .catch((e) => {
        if (live) fail(errorText(e))
      })
    return () => {
      live = false
    }
  }, [version, count])
  const all = loading ? [] : data.rows
  const current = localDay(),
    week = plus(current, 7)
  const people = Array.from(
    new Set([...all.map((t) => t.owner), home.hosted ? home.user : ''].filter((s): s is string => !!s)),
  ).sort()
  const rows = all.filter(
    (q) =>
      (!owner || (owner === '-' ? !q.owner : owner.slice(1) === q.owner)) &&
      (!board || board === q.boardId) &&
      [q.board, q.name, q.owner, q.kind, q.stage].some((s) =>
        s?.toLowerCase().includes(phrase.trim().toLowerCase()),
      ),
  )
  const view = rows.slice(0, limit)
  const dated = rows.filter((q) => q.due)
  async function save() {
    try {
      download(
        new Blob([await calendar(dated)], { type: 'text/calendar;charset=utf-8' }),
        'Forma · Schedule.ics',
      )
    } catch (e) {
      fail(errorText(e))
    }
  }
  return createPortal(
    <Modal
      title="Schedule"
      subtitle={home.hosted ? 'STUDIO HOME   /   BOARDS' : 'ON THIS DEVICE   /   BOARDS'}
      width={765}
      close={close}
      cls="p-agenda"
    >
      <div className="p-agenda-nav">
        <div className="p-find">
          <Search size={14} />
          <input
            aria-label="Search schedule"
            type="search"
            placeholder="Search schedule"
            value={phrase}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <select aria-label="Filter by board" value={board} onChange={(e) => pick(e.target.value)}>
          <option value="">All boards</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select aria-label="Filter by person" value={owner} onChange={(e) => who(e.target.value)}>
          <option value="">Everyone</option>
          <option value="-">Unassigned</option>
          {people.map((p) => (
            <option key={p} value={'@' + p}>
              {p === home.user ? 'Me · ' : ''}
              {p}
            </option>
          ))}
        </select>
        <IconButton
          label="Refresh schedule"
          icon={RefreshCw}
          run={() => {
            set(undefined)
            refresh((n) => n + 1)
          }}
        />
      </div>
      {message && <p role="alert">{message}</p>}
      <div className="p-agenda-scroll">
        {loading ? (
          <div className="p-empty">{!message && 'Reading schedule…'}</div>
        ) : !all.length ? (
          <div className="p-empty">
            <CalendarDays size={26} />
            <b>Your schedule is clear</b>
            <p>Open a board and choose Plan. Give a task or shot a date or an assignee to see it here.</p>
            <button
              className="s-action"
              onClick={() =>
                location.assign(boards.length ? projectURL('board', boards[0].id) + '&plan=' : '/?board&new')
              }
            >
              {boards.length ? 'Open latest board' : 'New board'}
              <ArrowUpRight size={15} />
            </button>
          </div>
        ) : !rows.length ? (
          <div className="p-empty">
            No tasks match your filters.
            <button
              className="s-chip"
              onClick={() => {
                who('')
                pick('')
                search('')
              }}
            >
              Show all
            </button>
          </div>
        ) : (
          groups.map((s) => {
            const entries = view.filter((q) => group(q, current, week) === s)
            if (!entries.length) return null
            return (
              <section key={s}>
                <h3>{s}</h3>
                {entries.map((q) => (
                  <button
                    key={q.boardId + q.key}
                    className="p-go"
                    title={'Open ' + q.name + ' in ' + q.board}
                    onClick={() => jump(q)}
                  >
                    <span className="p-list-name">
                      <b>
                        {q.priority === 'High' && <Flag size={11} fill="#ffab95" />}
                        {q.name}
                      </b>
                      <span className="p-source">
                        {q.kind === 'Task' ? <ListChecks size={12} /> : <Clapperboard size={12} />}
                        <span>
                          {q.board} · {q.stage}
                        </span>
                      </span>
                    </span>
                    {q.owner ? <Person name={q.owner} /> : <span />}
                    {q.due ? <Deadline day={q.due} today={current} /> : <span />}
                    <ArrowUpRight size={15} />
                  </button>
                ))}
              </section>
            )
          })
        )}
        {rows.length > view.length && (
          <button className="s-secondary" onClick={() => expand(limit + 100)}>
            Show more
          </button>
        )}
      </div>
      <div className="p-foot">
        <span>{rows.length} open · Assigned or dated tasks and shots</span>
        <button className="s-secondary" disabled={!dated.length} onClick={save}>
          <CalendarArrowDown size={15} />
          Export ICS ({dated.length})
        </button>
      </div>
    </Modal>,
    document.body,
  )
}
