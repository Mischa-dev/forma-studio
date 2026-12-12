import { useState, type DragEvent } from 'react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Flag,
  GripVertical,
  LockKeyhole,
  MessageSquareText,
  Plus,
  SquareCheckBig,
  UserRound,
} from 'lucide-react'
import { IconButton, cx } from '../../suite/widgets'
import { type Stage, stages } from './schema'
import type { Edit, Work } from './work'
import { complete } from './work'
import { cells, format, month, relative, safeDate } from './calendar'

type Controls = {
  rows: Work[]
  open: (row: Work) => void
  change: (row: Work, patch: Edit) => void
  add: (stage?: Stage, day?: string) => void
  today: string
}
const data = 'text/x-forma-planner'
function drag(e: DragEvent, q: Work) {
  e.dataTransfer.setData(data, q.key)
  e.dataTransfer.effectAllowed = 'move'
}
function drop(rows: Work[], move: (q: Work) => void) {
  return {
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes(data)) {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        e.currentTarget.classList.add('p-over')
      }
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        e.currentTarget.classList.remove('p-over')
    },
    onDrop: (e: DragEvent) => {
      const q = rows.find((v) => v.key === e.dataTransfer.getData(data))
      e.currentTarget.classList.remove('p-over')
      if (!q || q.locked) return
      e.preventDefault()
      move(q)
    },
  }
}
export function Person({ name }: { name: string }) {
  return (
    <span title={name} className="p-person">
      <b>{Array.from(name)[0]?.toUpperCase()}</b>
      <span>{name}</span>
    </span>
  )
}
export function Deadline({ day, today, done }: { day: string; today: string; done?: boolean }) {
  return (
    <time
      className={cx('p-due', !done && day < today && 'p-late', !done && day === today && 'p-today')}
      dateTime={day}
      title={day}
    >
      <CalendarDays size={13} />
      {relative(day, today)}
    </time>
  )
}
function CheckButton({ row, change }: { row: Work; change: Controls['change'] }) {
  const done = row.stage === 'Done'
  return (
    <button
      className="p-check"
      disabled={row.locked}
      title={row.locked ? 'Locked on board' : done ? 'Reopen' : 'Complete'}
      aria-label={(done ? 'Reopen ' : 'Complete ') + row.name}
      aria-pressed={done}
      onClick={() => change(row, complete(row))}
    >
      {row.locked ? <LockKeyhole size={13} /> : done ? <Check size={13} /> : null}
    </button>
  )
}
function FlagMark({ row }: { row: Work }) {
  return row.priority && row.priority !== 'Normal' ? (
    <span title={row.priority + ' priority'} className={'p-flag ' + row.priority}>
      <Flag size={12} fill="currentColor" />
      {row.priority}
    </span>
  ) : null
}
function Source({ row }: { row: Work }) {
  const shot = row.kind === 'Shot'
  return (
    <span className="p-source">
      {shot ? <Clapperboard size={12} /> : <SquareCheckBig size={12} />}
      <span>{shot ? row.label + ' · ' + row.status : row.source}</span>
    </span>
  )
}
export function Columns({ rows, open, add, change, today }: Controls) {
  return (
    <div className="p-columns">
      {stages.map((stage, k) => {
        const group = rows.filter((q) => q.stage === stage)
        return (
          <section
            key={stage}
            className={'p-column p-state-' + k}
            aria-label={stage}
            {...drop(rows, (q) => {
              if (q.stage !== stage) change(q, { stage })
            })}
          >
            <div className="p-column-title">
              <span className="p-dot" />
              {stage}
              <small>{group.length}</small>
              <span className="grow" />
              <IconButton icon={Plus} label={'Add task to ' + stage} run={() => add(stage)} />
            </div>
            {group.map((row) => (
              <article
                key={row.key}
                className="p-card"
                draggable={!row.locked}
                onDragStart={(e) => drag(e, row)}
              >
                <CheckButton row={row} change={change} />
                <button className="p-details" onClick={() => open(row)} aria-label={'Edit ' + row.name}>
                  <b title={row.name}>{row.name}</b>
                  <span className="p-meta">
                    <Source row={row} />
                    {row.notes && <MessageSquareText size={12} />}
                    <FlagMark row={row} />
                  </span>
                  {(row.owner || row.due) && (
                    <span className="p-schedule">
                      {row.owner ? <Person name={row.owner} /> : <span />}
                      {row.due && <Deadline day={row.due} today={today} done={row.stage === 'Done'} />}
                    </span>
                  )}
                </button>
              </article>
            ))}
            {!group.length && (
              <button className="p-fill" onClick={() => add(stage)}>
                <Plus size={14} />
                Add task
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
export function List({ rows, open, change, today }: Controls) {
  return (
    <div className="p-list">
      {rows.map((q) => (
        <article key={q.key} className={'p-state-' + stages.indexOf(q.stage)}>
          <CheckButton row={q} change={change} />
          <button className="p-list-line" aria-label={'Edit ' + q.name} onClick={() => open(q)}>
            <span className="p-list-name">
              <b title={q.name}>{q.name}</b>
              <Source row={q} />
            </span>
            <span className="p-progress">
              <span className="p-dot" />
              {q.status || q.stage}
            </span>
            {q.owner ? (
              <Person name={q.owner} />
            ) : (
              <span className="p-ghost">
                <UserRound size={13} />
                Unassigned
              </span>
            )}
            <span>
              <FlagMark row={q} />
            </span>
            {q.due ? (
              <Deadline day={q.due} today={today} done={q.stage === 'Done'} />
            ) : (
              <span className="p-ghost">No date</span>
            )}
          </button>
        </article>
      ))}
    </div>
  )
}
function Piece({ q, open }: { q: Work; open: Controls['open'] }) {
  return (
    <button
      draggable={!q.locked}
      title={q.name + ' · ' + (q.status || q.stage) + (q.owner ? ' · ' + q.owner : '')}
      aria-label={'Edit ' + q.name}
      onDragStart={(e) => drag(e, q)}
      onClick={() => open(q)}
      className={'p-piece p-state-' + stages.indexOf(q.stage)}
    >
      <span className="p-dot" />
      <span>{q.name}</span>
    </button>
  )
}
export function Calendar({
  rows,
  open,
  change,
  add,
  day,
  go,
  today,
}: Controls & { day: string; go: (day: string) => void }) {
  const grid = cells(day)
  const floating = rows.filter((q) => !q.due)
  const [show, reveal] = useState('')
  const [pick, setPick] = useState(day)
  const selected = pick.slice(0, 7) === day.slice(0, 7) ? pick : day
  const dates = new Map<string, Work[]>()
  for (const q of rows)
    if (q.due) {
      if (!dates.has(q.due)) dates.set(q.due, [])
      dates.get(q.due)!.push(q)
    }
  function seek(n: number) {
    const next = month(day, n)
    if (safeDate(next)) go(next)
  }
  return (
    <div className="p-calendar">
      <div className="p-controls">
        <h3>{format(day, { month: 'long', year: 'numeric' })}</h3>
        <button
          className="s-chip"
          onClick={() => {
            setPick(today)
            go(today)
          }}
        >
          Today
        </button>
        <IconButton
          label="Previous month"
          icon={ChevronLeft}
          run={() => seek(-1)}
          disabled={!safeDate(month(day, -1))}
        />
        <IconButton
          label="Next month"
          icon={ChevronRight}
          run={() => seek(1)}
          disabled={!safeDate(month(day, 1))}
        />
      </div>
      <div className="p-handheld">
        <div className="p-mini">
          {grid.slice(0, 7).map((cell) => (
            <small key={cell}>{format(cell, { weekday: 'narrow' })}</small>
          ))}
          {grid.map((cell) => (
            <button
              key={cell}
              disabled={!safeDate(cell)}
              className={cx(cell === today && 'p-today', cell.slice(0, 7) !== day.slice(0, 7) && 'outside')}
              aria-label={'Select ' + cell}
              aria-pressed={cell === selected}
              onClick={() => {
                setPick(cell)
                go(cell)
              }}
            >
              {Number(cell.slice(8))}
              {dates.has(cell) && <b />}
            </button>
          ))}
        </div>
        <button
          className="s-chip"
          onClick={() => add('To do', selected)}
          aria-label={'Add task for ' + selected}
        >
          <Plus size={14} />
          Add task · {format(selected)}
        </button>
        {dates.get(selected)?.map((q) => (
          <Piece key={q.key} q={q} open={open} />
        ))}
      </div>
      <div className="p-date-scroll">
        <div className="p-month">
          {grid.slice(0, 7).map((cell) => (
            <small key={cell}>{format(cell, { weekday: 'short' })}</small>
          ))}
          {grid.map((cell) => {
            const events = dates.get(cell) || []
            const limit = cell === show ? events.length : 3
            return (
              <div
                className={cx(
                  'p-day',
                  cell === today && 'p-now',
                  cell.slice(0, 7) !== day.slice(0, 7) && 'outside',
                )}
                key={cell}
                {...(safeDate(cell)
                  ? drop(rows, (q) => {
                      if (q.due !== cell) change(q, { due: cell })
                    })
                  : {})}
              >
                <button
                  className="p-date"
                  title={'Add task on ' + cell}
                  aria-label={'Add task on ' + cell}
                  disabled={!safeDate(cell)}
                  onClick={() => add('To do', cell)}
                >
                  <span>{Number(cell.slice(8))}</span>
                  <Plus size={12} />
                </button>
                {events.slice(0, limit).map((q) => (
                  <Piece key={q.key} q={q} open={open} />
                ))}
                {events.length > 3 && (
                  <button className="p-more" onClick={() => reveal(cell === show ? '' : cell)}>
                    {show === cell ? 'Fewer' : '+ ' + (events.length - limit) + ' more'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div
        className="p-backlog"
        {...drop(rows, (q) => {
          if (q.due) change(q, { due: undefined })
        })}
      >
        <small>
          <GripVertical size={13} />
          Unscheduled · {floating.length}
        </small>
        {floating.map((q) => (
          <Piece key={q.key} q={q} open={open} />
        ))}
        {!floating.length && <span>Drop here to remove a due date</span>}
      </div>
    </div>
  )
}
