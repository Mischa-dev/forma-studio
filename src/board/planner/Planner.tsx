import { useEffect, useMemo, useState } from 'react'
import {
  ListFilter,
  CalendarArrowDown,
  ChartNoAxesCombined,
  FileSpreadsheet,
  PanelsTopLeft,
  Plus,
  Redo2,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import type { WorkProps } from '../../suite/workbench'
import { type Item, type Point, errorText } from '../../suite/model'
import { useDoc } from '../../suite/session'
import { download } from '../../suite/media'
import { Modal, IconButton, Tabs } from '../../suite/widgets'
import { home, request } from '../../home'
import { work, change, order, type Work, type Edit } from './work'
import type { Stage } from './schema'
import { localDay, plus } from './calendar'
import { calendar, spreadsheet } from './export'
import EditBox, { type Context } from './Edit'
import { Calendar, Columns, List } from './Views'
import './planner.css'

type Props = WorkProps & { center: Point; focus: (card: Item) => void; close: () => void; initial: string }
const modes = ['Board', 'List', 'Calendar'] as const
const dueFilters = ['Any date', 'Overdue', 'Today', 'Next 7 days', 'No date'] as const
type Due = (typeof dueFilters)[number]

function timeFilter(q: Work, today: string, filter: Due, week: string) {
  switch (filter) {
    case 'Any date':
      return true
    case 'No date':
      return !q.due
    case 'Today':
      return q.due === today
    case 'Overdue':
      return !!q.due && q.due < today && q.stage !== 'Done'
    case 'Next 7 days':
      return !!q.due && q.due >= today && q.due < week
  }
}
function useCollaborators(id: string) {
  const [people, set] = useState<string[]>([])
  useEffect(() => {
    if (!home.hosted) return
    let live = true
    type Shared = { id: string | number; owner?: string; guest?: string; folder?: number }
    request('library')
      .then(({ songs, folders }: { songs: Shared[]; folders: Shared[] }) => {
        const doc = songs.find((q) => q.id === id)
        const folder = folders.find((f) => f.id === doc?.folder)
        if (live)
          set(
            [home.user, doc?.owner, doc?.guest, folder?.owner, folder?.guest].filter((p): p is string => !!p),
          )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  return people
}
export default function Planner({ w, initial, close, center, focus }: Props) {
  const { doc: d, undo, redo, error: saveError, status } = useDoc(w.s)
  const all = useMemo(() => work(d).sort(order), [d])
  const [query, search] = useState(''),
    [source, pick] = useState(() =>
      d.items.some((i) => i.id === initial && i.type === 'tasks') ? initial : '',
    )
  const [owner, who] = useState(''),
    [when, filter] = useState<Due>('Any date')
  const [openOnly, hide] = useState(false)
  const [view, tab] = useState<(typeof modes)[number]>('Board')
  const [day, go] = useState(localDay)
  const [dialog, show] = useState<Context>()
  useEffect(() => {
    const job = all.find((q) => q.key === initial)
    if (job) show({ kind: 'edit', job })
  }, [initial])
  const [error, fail] = useState(
    initial.includes('.') && !all.some((q) => q.key === initial)
      ? 'That item has been moved, hidden or removed.'
      : '',
  )
  const team = useCollaborators(w.s.id)
  const people = Array.from(
    new Set([...team, home.hosted ? home.user : '', ...all.map((q) => q.owner || '')].filter(Boolean)),
  ).sort()
  const checklists = d.items.filter((i) => i.type === 'tasks' && !i.hidden)
  const today = localDay(),
    week = plus(today, 7)
  const phrase = query.toLowerCase().trim()
  const rows = all.filter(
    (q) =>
      (!source ||
        source === q.card ||
        (source === ':shots' && q.kind === 'Shot') ||
        (source === ':tasks' && q.kind === 'Task')) &&
      (!owner || (owner === '-' ? !q.owner : q.owner === owner.slice(1))) &&
      (!openOnly || q.stage !== 'Done') &&
      timeFilter(q, today, when, week) &&
      (!phrase ||
        [q.name, q.label, q.source, q.notes, q.owner, q.priority, q.status, q.stage, q.location].some((v) =>
          v?.toLowerCase().includes(phrase),
        )),
  )
  const done = all.filter((q) => q.stage === 'Done').length
  const late = all.filter((q) => q.stage !== 'Done' && q.due && q.due < today).length
  const scheduled = rows.filter((row) => row.due && row.stage !== 'Done')
  const active = !!phrase || !!owner || !!source || openOnly || when !== 'Any date'
  const reset = () => {
    search('')
    who('')
    pick('')
    hide(false)
    filter('Any date')
    fail('')
  }
  function add(stage: Stage = 'To do', day?: string) {
    const available = checklists.filter((q) => !q.locked)
    const preferred = [source, w.record?.id].find((id) => available.some((i) => i.id === id))
    show({ kind: 'new', stage, due: day, card: preferred || available[0]?.id || '' })
  }
  function find(id: string) {
    const item = w.d.items.find((q) => q.id === id)
    if (!item) return
    close()
    focus(item)
  }
  function saved(key: string, due?: string) {
    if (dialog?.kind !== 'edit') reset()
    if (dialog?.kind === 'template' || (view === 'Calendar' && due)) go(due || today)
    w.s.select(key.split('.')[0])
    show(undefined)
  }
  const props = {
    rows,
    add,
    today,
    open: (job: Work) => show({ kind: 'edit', job }),
    change: (row: Work, p: Edit) => {
      try {
        w.s.edit(change(w.d, row, p), row.kind === 'Shot' ? 'Update shot' : 'Update task')
        fail('')
      } catch (e) {
        fail(errorText(e))
      }
    },
  }
  const name = d.name.slice(0, 93) + ' · Production'
  async function exportDates() {
    try {
      const file = await calendar(scheduled.map((q) => ({ ...q, board: d.name, boardId: w.s.id })))
      download(new Blob([file], { type: 'text/calendar;charset=utf-8' }), name + '.ics')
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Modal
      title="Production planner"
      subtitle={'BOARDS   /   ' + d.name}
      width={1210}
      close={close}
      cls="p-planner"
    >
      <div className="p-top">
        <Tabs label="Planner view" value={view} options={modes} set={tab} />
        <div className="p-summary">
          <span className="p-meter">
            <span style={{ width: (100 * done) / (all.length || 1) + '%' }} />
          </span>
          {done} of {all.length} done
          {late > 0 && (
            <button
              onClick={() => {
                reset()
                filter('Overdue')
                tab('List')
              }}
            >
              {late} late
            </button>
          )}
        </div>
        <label className="p-hide" title="Open items only">
          <input
            type="checkbox"
            aria-label="Open only"
            checked={openOnly}
            onChange={(e) => hide(e.target.checked)}
          />
          <ListFilter size={14} />
          <span>Open only</span>
        </label>
        <div className="p-actions">
          <IconButton
            icon={Undo2}
            label={'Undo' + (undo ? ' · ' + undo : '')}
            run={w.s.undo}
            disabled={!undo}
          />
          <IconButton
            icon={Redo2}
            label={'Redo' + (redo ? ' · ' + redo : '')}
            run={w.s.redo}
            disabled={!redo}
          />
          <button className="s-secondary" onClick={() => show({ kind: 'template' })}>
            <PanelsTopLeft size={15} />
            Templates
          </button>
          <button className="s-action" onClick={() => add()}>
            <Plus size={16} />
            New task
          </button>
        </div>
      </div>
      <div className="p-filters">
        <div className="p-find">
          <Search size={14} />
          <input
            type="search"
            aria-label="Search tasks and shots"
            placeholder="Find a task or shot"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {active && <IconButton label="Clear filters" icon={X} run={reset} />}
        </div>
        <select aria-label="Task source" value={source} onChange={(e) => pick(e.target.value)}>
          <option value="">All items</option>
          <option value=":tasks">Tasks only</option>
          <option value=":shots">Shots only</option>
          {checklists.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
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
        <select aria-label="Filter by date" value={when} onChange={(e) => filter(e.target.value as Due)}>
          {dueFilters.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {(saveError || error) && (
        <p className="p-alert" role="alert">
          {saveError || error}
        </p>
      )}
      <div className="p-work" key={view}>
        {active && !rows.length ? (
          <div className="p-empty">
            <Search size={23} />
            No matching items
            <button className="s-secondary" onClick={reset}>
              Clear filters
            </button>
          </div>
        ) : view === 'Calendar' ? (
          <Calendar {...props} day={day} go={go} />
        ) : view === 'List' ? (
          rows.length ? (
            <List {...props} />
          ) : (
            <div className="p-empty">
              <ChartNoAxesCombined size={24} />
              Add a task, a checklist or a storyboard frame.
              <button className="s-action" onClick={() => add()}>
                New task
              </button>
            </div>
          )
        ) : (
          <Columns {...props} />
        )}
      </div>
      <div className="p-foot">
        <span>
          {status} · {rows.length} shown
        </span>
        <span className="p-hint">
          {view === 'Board'
            ? 'Drag between stages or select an item to edit.'
            : view === 'Calendar'
              ? 'All-day dates · Drag onto a date to reschedule.'
              : 'Check off a task or approve a shot.'}
        </span>
        <div className="s-strip">
          <IconButton
            icon={FileSpreadsheet}
            label="Export shown items to CSV"
            size={15}
            run={() =>
              download(new Blob([spreadsheet(rows)], { type: 'text/csv;charset=utf-8' }), name + '.csv')
            }
            disabled={!rows.length}
          >
            CSV
          </IconButton>
          <IconButton
            icon={CalendarArrowDown}
            label="Export open dates to calendar"
            size={15}
            run={exportDates}
            disabled={!scheduled.length}
          >
            ICS ({scheduled.length})
          </IconButton>
        </div>
      </div>
      {dialog && (
        <EditBox
          w={w}
          center={center}
          people={people}
          all={all}
          context={dialog}
          close={() => show(undefined)}
          find={find}
          done={saved}
        />
      )}
    </Modal>
  )
}
