import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react'
import {
  Check,
  CheckCheck,
  MapPin,
  MessageSquare,
  Reply,
  RotateCcw,
  Trash2,
  Pencil,
  Plus,
  LocateFixed,
  ArrowUp,
  Clock3,
  Search,
  ChevronRight,
} from 'lucide-react'
import { home } from '../home'
import { IconButton, cx, Tabs } from '../suite/widgets'
import { errorText } from '../suite/model'
import { review, me } from './notes'
import { threads, type Mutation, type Anchor, type Note, type Thread } from './model'
import '../suite/workspace.css'
import './review.css'

type View = {
  initial: Anchor
  plain?: (a: Anchor) => boolean
  location: (a: Anchor) => string
  jump: (a: Anchor) => void
  stage: (a: Anchor, set: (a: Anchor) => void, locked: boolean) => ReactNode
}
function date(t: number) {
  return new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
function Compose({
  label,
  send,
  run,
  text,
  set,
  busy,
  cancel,
  children,
}: {
  run: () => void
  label: string
  send: string
  text: string
  set: (q: string) => void
  busy: boolean
  cancel?: () => void
  children?: ReactNode
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (cancel) field.current?.focus()
  }, [])
  return (
    <div className="rv-compose">
      <textarea
        ref={field}
        maxLength={500}
        aria-label={label}
        placeholder={label === 'Reply' ? 'Write a reply…' : 'What should we try next?'}
        value={text}
        disabled={busy}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.rv-post')?.click()
          }
        }}
      />
      <div className="rv-compose-footer">
        {children}
        {text.length >= 440 && <small>{500 - text.length}</small>}
        <div className="grow" />
        {cancel && (
          <button type="button" onClick={cancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className="rv-post"
          aria-label={send}
          onClick={run}
          disabled={!text.trim() || busy}
        >
          {send}
          <ArrowUp size={14} />
        </button>
      </div>
    </div>
  )
}
type Props = { id: string; posted?: () => void; view?: View }
const who = (name: string) => (name === me() ? 'You' : name)
export default function Panel({ id, posted, view }: Props) {
  const [rows, list] = useState<Note[]>([]),
    [busy, lock] = useState(false),
    [error, warn] = useState('')
  const [draft, write] = useState(''),
    [current, pick] = useState<number>(),
    [anchor, pin] = useState(view?.initial)
  const [reply, answer] = useState<number>(),
    [editing, edit] = useState<Note>(),
    [text, change] = useState('')
  const [filter, show] = useState<'Open' | 'Resolved' | 'All'>('Open')
  const [q, search] = useState(''),
    [time, chronological] = useState(false)
  const [removing, erase] = useState<number>()
  const [loaded, ready] = useState(false)
  const active = useRef(true),
    stamp = useRef(-1),
    writing = useRef(false),
    box = useRef<HTMLDivElement>(null)
  const all = useMemo(() => threads(rows), [rows])
  const selected = all.find((t) => t.seq === current)
  const shown = all.filter(
    (t) =>
      (filter === 'All' || !!t.resolvedBy === (filter === 'Resolved')) &&
      [t, ...t.replies].some((r) =>
        [r.author, r.message, r.anchor?.name, r.anchor?.label]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
      ),
  )
  if (time) shown.sort((a, b) => (a.anchor?.at ?? Infinity) - (b.anchor?.at ?? Infinity))
  function cancel() {
    edit(undefined)
    answer(undefined)
    change('')
    erase(undefined)
  }
  function select(thread?: Thread) {
    cancel()
    pick(thread?.seq)
  }
  function newNote() {
    select()
    if (!draft) pin(view?.initial)
    show('Open')
    search('')
    if (box.current) box.current.scrollTop = 0
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.rv-compose textarea[aria-label="Project note"]')?.focus(),
    )
  }
  async function sync(action?: Mutation) {
    if (writing.current) return
    if (action) {
      lock(true)
      writing.current = true
    }
    try {
      const page = await review(
        id,
        action || { action: 'list', ...(stamp.current >= 0 ? { since: stamp.current } : {}) },
      )
      if (!active.current) return
      if (page.rows && page.stamp >= stamp.current) {
        const first = stamp.current < 0
        stamp.current = page.stamp
        list(page.rows)
        if (
          first &&
          !page.rows.some((r) => !r.parent && !r.resolvedBy && !r.removed) &&
          page.rows.some((r) => r.resolvedBy)
        )
          show('All')
        posted?.()
      }
      ready(true)
      if (action) {
        warn('')
        cancel()
        if (action.action === 'post') {
          if (!action.parent) {
            write('')
            pin(view?.initial)
          }
          show('Open')
          search('')
          pick(page.focus)
          if (action.parent)
            requestAnimationFrame(() => {
              if (box.current) box.current.querySelector('.rv-active')?.scrollIntoView({ block: 'nearest' })
            })
          else if (box.current) box.current.scrollTop = 0
        }
        if (action.action === 'resolve') pick(undefined)
        if (action.action === 'remove') pick(undefined)
      }
    } catch (e) {
      if (active.current) warn(errorText(e))
    } finally {
      if (action) {
        writing.current = false
        if (active.current) lock(false)
      }
    }
  }
  useEffect(() => {
    active.current = true
    void sync()
    const refresh = () => {
      if (!document.hidden) void sync()
    }
    const timer = setInterval(refresh, home.hosted ? 3200 : 1800)
    window.addEventListener('focus', refresh)
    return () => {
      active.current = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [id])
  function action(m: Mutation) {
    void sync(m)
  }
  function compose(send: string, label: string, run: () => void, content?: ReactNode, primary = false) {
    return (
      <Compose
        run={run}
        label={label}
        send={send}
        text={primary ? draft : text}
        set={primary ? write : change}
        busy={busy}
        cancel={primary ? undefined : cancel}
      >
        {content}
      </Compose>
    )
  }
  function message(n: Note) {
    const mine = n.author === me()
    return (
      <div key={n.seq} className={cx('rv-message', !!n.parent && 'rv-answer')}>
        <div className="rv-byline">
          <i aria-hidden className={mine ? 'mine' : ''}>
            {n.author[0].toUpperCase()}
          </i>
          <b>{who(n.author)}</b>
          <time title={new Date(n.created).toLocaleString()}>
            {date(n.created)}
            {n.edited ? ' · edited' : ''}
          </time>
          <div className="grow" />
          {mine && !n.removed && (
            <div className="rv-message-tools">
              <IconButton
                icon={Pencil}
                size={12}
                label="Edit message"
                disabled={busy}
                run={() => {
                  cancel()
                  edit(n)
                  change(n.message)
                }}
              />
              <IconButton
                icon={Trash2}
                size={12}
                label="Remove message"
                disabled={busy}
                run={() => {
                  cancel()
                  erase(n.seq)
                }}
              />
            </div>
          )}
        </div>
        {editing?.seq === n.seq ? (
          compose('Save message', 'Edited message', () =>
            action({ action: 'edit', seq: n.seq, stamp: editing.stamp, message: text }),
          )
        ) : (
          <p>{n.removed ? <em>Message removed</em> : n.message}</p>
        )}
        {removing === n.seq && (
          <div className="rv-options">
            <b>Remove this message?</b>
            <button type="button" onClick={cancel}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => action({ action: 'remove', seq: n.seq })}>
              Remove
            </button>
          </div>
        )}
      </div>
    )
  }
  const initial = anchor || view?.initial
  const marked = initial && !view?.plain?.(initial) ? initial : undefined
  const attached = selected?.anchor
  const hasTime = view?.initial.at !== undefined || all.some((t) => t.anchor?.at !== undefined)
  const count = all.filter((t) => !t.resolvedBy).length
  return (
    <div className={cx('rv', view ? 'rv-expanded' : 'rv-compact')}>
      {view && initial && (
        <div className="rv-preview">
          <div className="rv-top">
            <b>{attached ? view.location(attached) : marked ? view.location(marked) : 'New annotation'}</b>
            {attached && (
              <button type="button" className="s-secondary" onClick={() => view.jump(attached)}>
                <LocateFixed size={14} />
                Go to edit
              </button>
            )}
          </div>
          {view.stage(attached || initial, pin, !!attached)}
        </div>
      )}
      <div className="rv-comments">
        <div className="rv-caption">
          <span>{home.hosted ? 'Visible to project editors' : 'Saved on this device'}</span>
          <b>{count} open</b>
        </div>
        <div className="rv-filters">
          <Tabs
            label="Conversations"
            options={['Open', 'Resolved', 'All']}
            value={filter}
            set={(v) => {
              select()
              show(v)
            }}
          />
          {hasTime && (
            <IconButton
              icon={Clock3}
              active={time}
              label="Sort by timeline"
              run={() => chronological(!time)}
            />
          )}
        </div>
        {all.length > 4 && (
          <label className="rv-search">
            <Search size={14} />
            <input
              type="search"
              aria-label="Search notes"
              value={q}
              onChange={(e) => search(e.currentTarget.value)}
              placeholder="Search notes"
            />
          </label>
        )}
        {selected || filter === 'Resolved' || reply ? (
          <button type="button" className="rv-write" onClick={newNote}>
            <Plus size={14} />
            {draft ? 'Return to draft' : 'New note'}
          </button>
        ) : (
          compose(
            'Post note',
            'Project note',
            () => action({ action: 'post', message: draft, anchor: marked }),
            marked && (
              <span title={view?.location(marked)}>
                <MapPin size={12} />
                {view?.location(marked)}
              </span>
            ),
            true,
          )
        )}
        {error && <div role="alert">{error}</div>}
        <div className="rv-threads" ref={box}>
          {shown.map((thread) => {
            const open = selected?.seq === thread.seq
            const loc = thread.anchor && (view?.location(thread.anchor) || thread.anchor.label)
            return (
              <article
                key={thread.seq}
                className={cx('rv-thread', open && 'rv-active')}
                onClick={(e) => {
                  if (
                    !open &&
                    !busy &&
                    !(e.target as Element).closest('button,input,textarea') &&
                    !window.getSelection()?.toString()
                  )
                    select(thread)
                }}
              >
                {loc && (
                  <button
                    type="button"
                    className="rv-location"
                    disabled={!view}
                    aria-pressed={open}
                    title={loc}
                    onClick={() => select(thread)}
                  >
                    <MapPin size={13} />
                    <b>{loc}</b>
                    {view && <ChevronRight size={13} />}
                  </button>
                )}
                {message(thread)}
                {(open || !view) && thread.replies.map(message)}
                <div className="rv-tools">
                  {!!thread.replies.length && view && (
                    <button type="button" onClick={() => select(open ? undefined : thread)}>
                      <MessageSquare size={12} />
                      {thread.replies.length}
                    </button>
                  )}
                  {!thread.resolvedBy ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        select(thread)
                        answer(thread.seq)
                      }}
                    >
                      <Reply size={13} />
                      Reply
                    </button>
                  ) : (
                    <span>Resolved by {who(thread.resolvedBy)}</span>
                  )}
                  <div className="grow" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      action({ action: 'resolve', seq: thread.seq, resolved: !thread.resolvedBy })
                    }
                  >
                    {thread.resolvedBy ? (
                      <>
                        <RotateCcw size={12} />
                        Reopen
                      </>
                    ) : (
                      <>
                        <Check size={13} />
                        Resolve
                      </>
                    )}
                  </button>
                </div>
                {reply === thread.seq &&
                  compose('Send reply', 'Reply', () =>
                    action({ action: 'post', message: text, parent: thread.seq }),
                  )}
              </article>
            )
          })}
          {!shown.length && (
            <div className="rv-empty">
              {filter === 'Resolved' ? <CheckCheck size={23} /> : <MessageSquare size={22} />}
              <b>
                {!loaded
                  ? 'Loading notes…'
                  : q
                    ? 'No matches'
                    : filter === 'Resolved'
                      ? 'No resolved conversations'
                      : all.length
                        ? 'All caught up'
                        : 'Start the conversation'}
              </b>
              {loaded && !q && !all.length && filter !== 'Resolved' && (
                <span>
                  {view ? 'Leave feedback for the next session.' : 'Open the editor to pinpoint a change.'}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
