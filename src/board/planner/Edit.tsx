import { useState } from 'react'
import { Check, LocateFixed, Trash2, CalendarPlus, UserRound, Plus } from 'lucide-react'
import { type Item, type Point, shotStatus, errorText } from '../../suite/model'
import type { WorkProps } from '../../suite/workbench'
import { Modal, IconButton, Help } from '../../suite/widgets'
import { home } from '../../home'
import { type Stage, priorities, stages, due } from './schema'
import {
  blankTask,
  change,
  changed,
  editKeys,
  insert,
  plans,
  propose,
  remove,
  template,
  type Work,
} from './work'
import { format, localDay } from './calendar'

export type Context =
  | { kind: 'new'; stage: Stage; card: string; due?: string }
  | { kind: 'edit'; job: Work }
  | { kind: 'template' }
type Props = WorkProps & {
  context: Context
  all: Work[]
  center: Point
  people: string[]
  close: () => void
  find: (id: string) => void
  done: (key: string, day?: string) => void
}
function Assign({ value, set, people }: { value: string; set: (name: string) => void; people: string[] }) {
  return (
    <label>
      <span>Assigned to</span>
      <div className="s-strip">
        <input
          list="p-people"
          maxLength={100}
          placeholder="Any name"
          aria-label="Assigned to"
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        {home.hosted && home.user && (
          <button type="button" className="s-chip" onClick={() => set(home.user)}>
            <UserRound size={13} />
            Me
          </button>
        )}
      </div>
      <datalist id="p-people">
        {people.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </label>
  )
}
function DateField({
  label = 'Due date',
  value,
  set,
  max = '9998-12-31',
}: {
  label?: string
  value: string
  set: (s: string) => void
  max?: string
}) {
  return (
    <label>
      <span>{label}</span>
      <input
        type="date"
        aria-label={label}
        min="1900-01-01"
        max={max}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
function Template({ w, people, close, center, done }: Props) {
  const [plan, pick] = useState<keyof typeof plans>('Release a single')
  const [first, date] = useState(localDay()),
    [owner, assign] = useState('')
  const [error, fail] = useState('')
  const valid = !first || (due.safeParse(first).success && first <= '9998-12-24')
  const steps = template(plan, valid ? first : '', owner.trim())
  return (
    <Modal title="Add a production plan" subtitle="BOARDS / TEMPLATES" close={close} width={520} cls="p-edit">
      <form
        className="s-form"
        onSubmit={(e) => {
          e.preventDefault()
          try {
            const r = insert(w.d, steps, '', plan, center)
            w.s.edit(r.doc, 'Add production plan')
            done(r.card + '.' + steps[0].id, steps[0].due)
          } catch (ex) {
            fail(errorText(ex))
          }
        }}
      >
        <label>
          <span>Checklist template</span>
          <select
            aria-label="Checklist template"
            value={plan}
            onChange={(e) => pick(e.target.value as keyof typeof plans)}
          >
            {Object.keys(plans).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <div className="p-fields">
          <DateField label="Start date" max="9998-12-24" value={first} set={date} />
          <Assign value={owner} set={assign} people={people} />
        </div>
        <ol className="p-proposal">
          {steps.map((s, k) => (
            <li key={k}>
              <small>{s.due ? format(s.due) : String(k + 1).padStart(2, '0')}</small>
              {s.name}
            </li>
          ))}
        </ol>
        <Help>
          Creates an editable checklist on this board. Clear the start date to leave dates open. Assigning a
          name keeps sharing permissions unchanged.
        </Help>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="s-action" disabled={!valid}>
          <CalendarPlus size={15} />
          Add {steps.length} tasks
        </button>
      </form>
    </Modal>
  )
}
function Choice({ cards, value, set }: { cards: Item[]; value: string; set: (s: string) => void }) {
  return (
    <label>
      <span>Checklist</span>
      <select aria-label="Checklist" value={value} onChange={(e) => set(e.target.value)}>
        {cards.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
        <option value="">New checklist…</option>
      </select>
    </label>
  )
}
type Fields = Pick<Work, 'name' | 'owner' | 'due' | 'priority' | 'stage' | 'status' | 'location' | 'notes'>
export default function EditBox(props: Props) {
  return props.context.kind === 'template' ? (
    <Template {...props} />
  ) : (
    <Details {...props} context={props.context} />
  )
}
function Details({
  w,
  all,
  context,
  people,
  close,
  center,
  find,
  done,
}: Props & { context: Exclude<Context, { kind: 'template' }> }) {
  const isNew = context.kind === 'new'
  const existing = isNew ? undefined : context.job
  const [original, rebase] = useState(existing)
  const current = existing && all.find((row) => row.key === existing.key)
  const shot = original?.kind === 'Shot'
  const [row, write] = useState<Fields>(() => (isNew ? blankTask(context.stage, context.due) : context.job))
  const [target, select] = useState(isNew ? context.card : '')
  const [title, name] = useState('Production checklist')
  const [error, fail] = useState(''),
    [confirm, ask] = useState(false)
  const cards = w.d.items.filter((i) => i.type === 'tasks' && !i.locked && !i.hidden)
  const update = (patch: Partial<Fields>) => {
    write({ ...row, ...patch })
    fail('')
  }
  const values = {
    ...row,
    name: row.name.trim(),
    owner: row.owner?.trim() || undefined,
    location: row.location?.trim() || undefined,
    notes: row.notes || undefined,
  }
  const delta = original ? changed(original, values) : {}
  const stale =
    current &&
    original &&
    editKeys.filter((k) => k in delta && current[k] !== original[k] && current[k] !== values[k])
  const conflict = stale && stale.length > 0
  const locked = !isNew && (!current || current.locked)
  function save() {
    if (locked) return
    try {
      if (original) {
        if (Object.keys(delta).length)
          w.s.edit(change(w.d, original, delta, !!conflict), shot ? 'Update shot' : 'Update task')
        done(original.key, values.due)
      } else {
        const job = { ...blankTask(), ...values }
        const r = insert(w.d, [job], target, title, center)
        w.s.edit(r.doc, 'Create task')
        done(r.card + '.' + job.id, job.due)
      }
    } catch (ex) {
      fail(errorText(ex))
    }
  }
  function erase() {
    if (!current) return
    if (!confirm) {
      ask(true)
      return
    }
    if (current && original && editKeys.some((k) => current[k] !== original[k])) {
      fail('This task changed while you were editing. Reopen the latest version before deleting it.')
      ask(false)
      return
    }
    try {
      w.s.edit(remove(w.d, current), 'Delete task')
      close()
    } catch (ex) {
      fail(errorText(ex))
    }
  }
  return (
    <Modal
      title={isNew ? 'New task' : shot ? 'Edit shot' : 'Edit task'}
      subtitle={original ? original.label + '   /   ' + original.source : 'BOARDS / PLANNER'}
      width={510}
      close={close}
      cls="p-edit"
    >
      <form
        className="s-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!conflict) save()
        }}
      >
        <fieldset disabled={locked} className="p-form">
          <label>
            <span>{shot ? 'Shot name' : 'Task name'}</span>
            <input
              aria-label={shot ? 'Shot name' : 'Task name'}
              value={row.name}
              required
              name="name"
              placeholder={shot ? 'Name this shot' : 'What needs doing?'}
              maxLength={shot ? 256 : 32000}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          {isNew && (
            <>
              <Choice cards={cards} value={target} set={select} />
              {!target && (
                <label>
                  <span>New checklist name</span>
                  <input
                    value={title}
                    required
                    aria-label="New checklist name"
                    onChange={(e) => name(e.target.value)}
                    maxLength={160}
                  />
                </label>
              )}
            </>
          )}
          <div className="p-fields">
            {shot && original ? (
              <label>
                <span>Shot status</span>
                <select
                  aria-label="Shot status"
                  value={row.status}
                  onChange={(e) => {
                    const status = e.target.value as Work['status']
                    update({ status, stage: propose(original, { status }).stage })
                  }}
                >
                  {shotStatus.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                <span>Stage</span>
                <select
                  aria-label="Stage"
                  value={row.stage}
                  onChange={(e) => update({ stage: e.target.value as Stage })}
                >
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span>Priority</span>
              <select
                aria-label="Priority"
                value={row.priority || 'Normal'}
                onChange={(e) => update({ priority: e.target.value as Work['priority'] })}
              >
                {priorities.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <DateField value={row.due || ''} set={(s) => update({ due: s || undefined })} />
            <Assign value={row.owner || ''} set={(s) => update({ owner: s })} people={people} />
          </div>
          {shot && (
            <label>
              <span>Location</span>
              <input
                maxLength={120}
                aria-label="Location"
                placeholder="Set or location"
                value={row.location || ''}
                onChange={(e) => update({ location: e.target.value })}
              />
            </label>
          )}
          <label>
            <span>{shot ? 'Direction' : 'Notes'}</span>
            <textarea
              placeholder={shot ? 'Action and mood…' : 'References, takes, or a handoff…'}
              maxLength={4000}
              rows={3}
              aria-label={shot ? 'Direction' : 'Notes'}
              value={row.notes || ''}
              onChange={(e) => update({ notes: e.target.value })}
            />
          </label>
        </fieldset>
        {locked ? (
          <p role="alert">
            {current
              ? 'Unlock this card on the board to make changes.'
              : 'This item is no longer on the board.'}
          </p>
        ) : (
          <Help>
            {shot && 'Approved shots count as done. '}Assigning a name doesn’t share this board or send
            invitations.
          </Help>
        )}
        {conflict && (
          <div className="p-error" role="alert">
            A collaborator updated {stale.join(', ')}. Check their changes before replacing these fields.
            <button
              className="s-secondary"
              type="button"
              onClick={() => {
                rebase(current)
                write({
                  ...current,
                  ...Object.fromEntries(
                    Object.entries(delta).filter(([k]) => !stale.some((value) => value === k)),
                  ),
                })
              }}
            >
              Load their changes
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {confirm ? (
          <div className="s-strip p-confirm">
            Remove this task?
            <button className="s-secondary" type="button" onClick={() => ask(false)}>
              Keep
            </button>
            <button type="button" className="s-action" onClick={erase}>
              Delete task
            </button>
          </div>
        ) : (
          <div className="s-strip p-confirm">
            {current && !shot && !locked && <IconButton icon={Trash2} label="Delete task" run={erase} />}
            {current && (
              <button className="s-chip" type="button" onClick={() => find(current.card)}>
                <LocateFixed size={14} />
                Find on board
              </button>
            )}
            <span className="grow" />
            {!locked && (
              <button
                className="s-action"
                type={conflict ? 'button' : 'submit'}
                onClick={conflict ? save : undefined}
                disabled={!row.name.trim() || (isNew && !target && !title.trim())}
              >
                {isNew ? (
                  <>
                    <Plus size={15} />
                    Add task
                  </>
                ) : (
                  <>
                    <Check size={15} />
                    {conflict ? 'Use my changes' : 'Save changes'}
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}
