import { demo } from '../demo/flag'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowUp, Check, Copy, LoaderCircle, Play, RotateCcw, Square, Trash2 } from 'lucide-react'
import { Color, Help, Select, Slider } from '../suite/widgets'
import { CodeChat, claudes, type Effort, type Look } from './ask'
import { CodeSession, type Draft, type Host } from './session'
import { unfence } from './text'
import type { Work } from '.'
import type { Knob } from './run'
import Editor from './Editor'
import './code.css'

type Open = { session: CodeSession; chat: CodeChat }
const open = new Map<string, Open>()
/** The conversation of a project, which goes on when the panel is closed. */
export function codeFor(key: string, host: Host, look?: Look): Open {
  let it = open.get(key)
  if (!it) {
    const session = new CodeSession(host)
    // Only one project is on screen, so the others can go once they are quiet.
    for (const [k, v] of open) if (!v.chat.working) open.delete(k)
    open.set(key, (it = { session, chat: new CodeChat(session, look) }))
  }
  it.session.host = host
  return it
}

const ideas = {
  studio: ['Write a warm lo-fi track with a lazy drum groove and an electric piano', 'Make an 8-bar build and drop from what is here', 'Add a bridge that changes the mood'],
  photo: ['Paint a night city in the rain with glowing windows', 'Design a poster for a summer festival', 'Turn this into a layered paper cut-out'],
  video: ['Make a 10-second animated title sequence', 'Animate the words of a quote, one line at a time', 'Add captions and a lower third in a matching style'],
  board: ['Plan a music video: moodboard, shot list and to-dos', 'Lay out a week plan with a card for each day', 'Turn these notes into a clear map with arrows'],
}

function KnobRow({ knob, set }: { knob: Knob; set: (v: string | number | boolean) => void }) {
  if (knob.type === 'number')
    return <Slider label={knob.name} value={knob.value} min={knob.min} max={knob.max} step={knob.step} reset={knob.initial} set={set} />
  if (knob.type === 'choice')
    return <Select label={knob.name} value={knob.value} values={knob.options} format={(v) => v} set={set} />
  if (knob.type === 'color') return <Color label={knob.name} value={knob.value} set={set} />
  return (
    <label className="s-property">
      {knob.name}
      <input type="checkbox" checked={knob.value} onChange={(e) => set(e.target.checked)} />
    </label>
  )
}

export default function CodePanel({
  name,
  host,
  look,
  preview,
  close,
}: {
  /** Tells projects apart. */
  name: string
  host: Host
  look?: Look
  preview: (draft: Draft) => ReactNode
  close: () => void
}) {
  const { session: s, chat } = useMemo(() => codeFor(name, host, look), [name])
  s.host = host
  useSyncExternalStore(s.subscribe, s.snapshot)
  const [request, type] = useState('')
  const [copied, note] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const p = host.current() as Work
  const models = claudes()
  const locked = chat.working
  const scripts = p.scripts || []
  const { draft } = s
  const fresh = draft && draft.source === s.source && draft.base === p
  // Code that isn't touched follows the project, so that it never shows an old one.
  useEffect(() => {
    if (!locked && !s.running && !s.touched && !s.draft && s.behind) s.open('project')
  })
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight)
  }, [chat.lines.length, chat.now])
  useEffect(() => () => clearTimeout(timer.current), [])
  const run = () => {
    if (locked) return
    s.write(unfence(s.source))
    void s.run()
  }
  const move = (place: string) => {
    if (s.touched && !confirmLeave(s)) return
    s.open(place)
  }
  function send() {
    const text = request.trim()
    if (!text || locked) return
    type('')
    void chat.ask(text).then((answered) => {
      if (!answered) type((now) => now || text)
    })
  }
  async function copy() {
    const { guide } = await import('./guide')
    const text =
      guide(s.kind) +
      '\n## Your task\nWhat follows is the code of ' + (s.place === 'new' ? 'a new script' : s.place === 'project' ? 'a whole project' : 'a script') + ' in Forma. Change it as I ask, and answer with the complete code in one code block.\n\n```js\n' + s.source + '\n```\n\nWhat I want: '
    note(
      await navigator.clipboard.writeText(text).then(
        () => 'Copied. Paste it into any AI, add what you want, then paste its answer here and press Run.',
        () => 'Your browser didn’t allow copying.',
      ),
    )
  }
  return (
    <div className="code-panel">
      <div className="code-bar">
        <select aria-label="What to edit" value={s.place} disabled={locked} onChange={(e) => move(e.target.value)}>
          <option value="project">Whole project</option>
          {scripts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
          <option value="new">New script</option>
        </select>
        {s.place !== 'project' && (
          <input
            aria-label="Script name"
            value={s.name}
            maxLength={120}
            disabled={locked}
            onChange={(e) => {
              s.name = e.target.value
              s.changed()
            }}
          />
        )}
        {s.place !== 'project' && s.place !== 'new' && (
          <button type="button" className="s-icon" aria-label="Remove script" title="Remove this script. What it made stays." disabled={locked} onClick={() => s.remove(s.place)}>
            <Trash2 size={15} />
          </button>
        )}
        <span className="grow" />
        <button type="button" className="s-secondary" disabled={locked || !s.touched} onClick={() => s.open(s.place)}>
          <RotateCcw size={14} />
          Start over
        </button>
        <button type="button" className="s-secondary" disabled={locked} onClick={copy}>
          <Copy size={14} />
          Copy for any AI
        </button>
        <button type="button" className="s-secondary" disabled={locked || s.running} onClick={run}>
          {s.running && !locked ? <LoaderCircle className="ask-rotate" size={14} /> : <Play size={14} />}
          Run
        </button>
      </div>
      {copied && <Help>{copied}</Help>}
      <div className="code-main">
        <div className="code-left">
          <Editor value={s.source} change={(v) => s.write(v)} run={run} locked={locked} trouble={s.trouble} />
          {!!s.trouble.length && !locked && (
            <ul className="code-trouble" role="alert">
              {s.trouble.map((t, i) => (
                <li key={i}>
                  {t.line ? <b>Line {t.line}</b> : null} {t.message}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="code-side">
          {(!!chat.lines.length || locked) && (
            <div className="code-log" ref={log} role="log" aria-label="Claude">
              {chat.lines.map((l, i) => (
                <p key={i} className={'code-' + l.from}>
                  {l.text}
                </p>
              ))}
              {locked && (
                <p className="code-now">
                  <LoaderCircle className="ask-rotate" size={14} />
                  {chat.now}… step {chat.steps} of up to {chat.most}
                </p>
              )}
            </div>
          )}
          {models.length ? (
            <form
              className="code-ask"
              onSubmit={(e) => {
                e.preventDefault()
                send()
              }}
            >
              <textarea
                aria-label="Ask Claude to write this"
                rows={3}
                maxLength={8000}
                value={request}
                disabled={locked}
                placeholder={chat.lines.length ? 'What should change?' : 'What should Claude make?'}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <div>
                <select aria-label="Care" value={chat.effort} disabled={locked} onChange={(e) => ((chat.effort = e.target.value as Effort), s.changed())}>
                  <option value="low">Quick</option>
                  <option value="medium">Normal</option>
                  <option value="high">Thorough</option>
                </select>
                <select aria-label="Most steps" value={chat.most} disabled={locked} onChange={(e) => ((chat.most = +e.target.value), s.changed())}>
                  {[2, 4, 8, 12, 20].map((n) => (
                    <option key={n} value={n}>
                      Up to {n} requests
                    </option>
                  ))}
                </select>
                {models.length > 1 && (
                  <select aria-label="Model" value={chat.model} disabled={locked} onChange={(e) => ((chat.model = e.target.value), s.changed())}>
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m.replace('Anthropic / ', '')}
                      </option>
                    ))}
                  </select>
                )}
                <span className="grow" />
                {locked ? (
                  <button type="button" className="s-secondary" onClick={chat.stop}>
                    <Square size={13} />
                    Stop
                  </button>
                ) : (
                  <button className="s-action" disabled={!request.trim()} aria-label="Send to Claude">
                    <ArrowUp size={15} />
                  </button>
                )}
              </div>
              <small>
                {chat.usage ? chat.usage.remaining + ' of ' + chat.usage.limit + ' requests left today. ' : ''}
                Claude receives this project’s code{look ? ' and pictures of the draft' : ''}. Your account with Anthropic pays for it.
                {!!chat.lines.length && !locked && (
                  <button type="button" onClick={() => chat.clear()}>
                    New conversation
                  </button>
                )}
              </small>
            </form>
          ) : (
            <Help>
              Use any AI you like: press “Copy for any AI”, paste it there with your idea, and paste the answer into the
              editor.{demo ? '' : ' Connect Claude on your server to do it right here.'}
            </Help>
          )}
          {!!models.length && !chat.lines.length && !locked && !draft && (
            <div className="code-ideas">
              {ideas[s.kind].map((q) => (
                <button key={q} type="button" className="s-chip" onClick={() => type(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}
          {!!s.controls.length && (
            <div className="code-knobs">
              {s.controls.map((k) => (
                <KnobRow
                  key={k.name}
                  knob={k}
                  set={(v) => {
                    if (locked) return
                    s.turnKnob(k.name, v)
                    clearTimeout(timer.current)
                    timer.current = window.setTimeout(() => void s.run(), 180)
                  }}
                />
              ))}
            </div>
          )}
          {draft && (
            <div className={'code-draft' + (fresh ? '' : ' old')}>
              {preview(draft)}
              <Changes draft={draft} />
            </div>
          )}
          {!draft && !locked && !chat.lines.length && (
            <Help>
              Everything this code makes is ordinary work you can go on changing by hand. Run it to
              see what it does. Nothing changes until you keep it.
            </Help>
          )}
        </div>
      </div>
      {draft && (
        <div className="code-foot">
          <span role="status">{fresh ? changeCount(draft) : 'The code or the project changed since this was run.'}</span>
          <button type="button" className="s-secondary" disabled={locked} onClick={() => ((s.draft = undefined), s.changed())}>
            Discard
          </button>
          <button
            type="button"
            className="s-action"
            disabled={locked || s.running || !host.editable() || (fresh && !draft.result.changes.length && s.place === 'project')}
            onClick={async () => {
              if (await s.keep()) close()
            }}
          >
            <Check size={15} />
            Keep changes
          </button>
        </div>
      )}
    </div>
  )
}
const changeCount = ({ result: { changes } }: Draft) => (changes.length ? changes.length + (changes.length === 1 ? ' change' : ' changes') + '. One undo takes them back.' : 'Nothing changes in the project.')

function Changes({ draft: { result } }: { draft: Draft }) {
  const { changes, clashes, logs } = result
  return (
    <>
      <ul className="code-changes" aria-label="What changes">
        {changes.slice(0, 40).map((c, i) => (
          <li key={i} className={'code-' + c.kind.toLowerCase()}>
            <b>{c.kind}</b> {c.what}
          </li>
        ))}
        {changes.length > 40 && <li>and {changes.length - 40} more</li>}
      </ul>
      {!!clashes.length && (
        <ul className="code-changes" aria-label="Changes made by hand">
          {clashes.slice(0, 20).map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      )}
      {!!logs.length && <pre className="code-print">{logs.join('\n')}</pre>}
    </>
  )
}
function confirmLeave(s: CodeSession) {
  return window.confirm('Leave this code? What you wrote ' + (s.draft ? 'and its draft ' : '') + 'isn’t kept yet.')
}
