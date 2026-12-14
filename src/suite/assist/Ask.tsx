import { Pair, Inputs, useAlternatives } from '../../sdk/Controls'
import { snapshot, capture } from '../../sdk/capture'
import type { Channels, Attachment } from '../../sdk/media'
import { useState, useRef, useEffect } from 'react'
import {
  ArrowUp,
  Check,
  ArrowUpRight,
  RotateCcw,
  Focus,
  LoaderCircle,
  Clock,
  Network,
  HardDrive,
  Sparkles,
  ShieldCheck,
} from 'lucide-react'
import { type Workbench, type WorkProps } from '../workbench'
import { type Doc, getTime, timecode, errorText } from '../model'
import { Help, Tabs } from '../widgets'
import { home } from '../../home'
import { Budget, ToolChoice, useBudget, type SendPlan } from '../../sdk/Budget'
import { type Plan, contextFor, visualPlan } from './protocol'
import { prompts, localPlan } from './local'
import { type Change, planChanges } from './actions'
import './ask.css'

type Proposal = {
  change: Change
  answer: string
  input: string
  original: Doc
  channels?: Channels
  isolated?: string[]
}
function Preview({ w, result }: { w: Workbench; result: Proposal }) {
  const { change, original } = result
  const [side, show] = useState('Proposed')
  const [error, warn] = useState('')
  const c = useRef<HTMLCanvasElement>(null)
  const before = useRef<HTMLCanvasElement>(null)
  const [loading, pending] = useState(true)
  const d = side === 'Original' ? original : change.doc
  const length = Math.max(getTime(original), getTime(change.doc))
  const i = change.doc.items.find((i) => change.selection.includes(i.id))
  const [at, seek] = useState(() => (i && i.keys?.length ? i.start + i.duration * 0.67 : change.time))
  useEffect(() => {
    let stop = false
    warn('')
    pending(true)
    const render = () =>
      Promise.all([snapshot(w, d, at), side === 'Both' ? snapshot(w, original, at) : null])
        .then(([next, base]) => {
          if (!stop && base && before.current) {
            before.current.width = base.width
            before.current.height = base.height
            before.current.getContext('2d')?.drawImage(base, 0, 0)
          }
          if (stop || !c.current) return
          const el = c.current
          el.width = next.width
          el.height = next.height
          el.getContext('2d')?.drawImage(next, 0, 0)
        })
        .catch((e) => {
          if (!stop) warn(errorText(e))
        })
        .finally(() => {
          if (!stop) pending(false)
        })
    const id = window.setTimeout(render, d.kind === 'video' ? 140 : 0)
    return () => {
      stop = true
      clearTimeout(id)
    }
  }, [d, w, at, side, original])
  return (
    <div className="ask-preview">
      <div className="checker">
        {side === 'Both' && <canvas aria-label="Original side" hidden={!!error} ref={before} />}
        <canvas aria-label={side + ' preview'} hidden={!!error} ref={c} />
        {loading && (
          <span className="ask-pending">
            <LoaderCircle className="ask-rotate" size={16} />
            Rendering…
          </span>
        )}
        {error && <p>Preview unavailable · {error}</p>}
      </div>
      <div className="ask-compare">
        <Tabs options={['Original', 'Both', 'Proposed']} label="Compare" value={side} set={show} />
      </div>
      {d.kind === 'video' && length > 0 && (
        <div className="s-strip">
          <Clock size={13} />
          <input
            type="range"
            aria-label="Preview time"
            min={0}
            max={length}
            step={1 / d.fps}
            value={at}
            onChange={(e) => seek(+e.target.value)}
          />
          <small>{timecode(at, d.fps)}</small>
        </div>
      )}
    </div>
  )
}

async function ask(
  model: string,
  w: Workbench,
  doc: Doc,
  ids: string[],
  t: number,
  prompt: string,
  sendText: boolean,
  signal: AbortSignal,
  post: SendPlan,
  media?: Attachment[],
): Promise<Plan> {
  if (!model) return localPlan(doc, ids, t, prompt)
  const workspace = contextFor(doc, ids, t, sendText)
  if (model !== 'ollama') {
    const base = w.d
    const reply = await post({ model, workspace, prompt, media }, signal, () => w.d === base && w.s.editable)
    const parsed = visualPlan.safeParse(reply)
    if (!parsed.success) throw Error('Unsupported response. Try a smaller edit.')
    return parsed.data
  }
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'X-Forma': 'studio', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, workspace, prompt, media }),
    signal,
  })
  const reply = await res.json().catch(() => null)
  if (!res.ok || reply?.error)
    throw Error(
      reply?.error ||
        (res.status === 429
          ? 'The model is busy. Try again shortly.'
          : 'Could not reach this model. Check the server configuration or choose local commands.'),
    )
  const parsed = visualPlan.safeParse(reply)
  if (!parsed.success) throw Error('This response doesn’t match the editor. Try asking for a smaller change.')
  return parsed.data
}

export default function Ask({ w }: WorkProps) {
  const { s } = w,
    d = w.d
  const [model, pick] = useState(w.assistantModel),
    [ollama, available] = useState(model === 'ollama')
  const [prompt, type] = useState(''),
    [warning, warn] = useState(''),
    [answer, reply] = useState('')
  const [proposal, draft] = useState<Proposal>()
  const budget = useBudget()
  const paid = !!model && model !== 'ollama'
  const [pending, wait] = useState(false)
  const [choice, attach] = useState<Channels>({})
  const [only, isolate] = useState(false)
  const [receipt, sent] = useState('')
  const [include, optIn] = useState(false)
  const ctrl = useRef<AbortController>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const time = w.tools?.time?.() || 0
  const selected = w.selected
  const name = selected.length > 1 ? selected.length + ' selected' : selected[0]?.name || 'Entire project'
  const alternatives = useAlternatives(
    d,
    proposal,
    (v) => {
      draft(v)
      type(v.input)
      sent('')
      warn('')
    },
    pending,
  )
  const stale = proposal && proposal.original !== d
  useEffect(() => {
    const check = new AbortController()
    fetch('/api/assistant', { signal: check.signal })
      .then((r) => r.json())
      .then((data) => available(!!data.enabled))
      .catch(() => {})
    box.current?.focus()
    return () => {
      ctrl.current?.abort()
      check.abort()
    }
  }, [])
  async function run(text: string) {
    text = text.trim()
    if (!text || pending || (paid && budget.exhausted)) return
    const abort = (ctrl.current = new AbortController())
    const timeout = window.setTimeout(() => abort.abort(), 100000)
    const ids = [...s.ids]
    isolate(false)
    sent('')
    attach({})
    warn('')
    reply('')
    wait(true)
    draft(undefined)
    type(text)
    try {
      const preview = only ? { ...d, items: d.items.filter((v) => ids.includes(v.id) && !v.hidden) } : d
      if (only && !preview.items.length) throw Error('Choose a visible item to isolate.')
      const media =
        model && model !== 'ollama' && (choice.image || choice.audio)
          ? await capture(w, preview, ids, time, choice)
          : undefined
      if (s.doc !== d || abort.signal.aborted) throw Error('The project changed. Try again.')
      const plan = await ask(model, w, d, ids, time, text, include, abort.signal, budget.post, media)
      if (media) sent(media.map((m) => m.label).join(' · '))
      if (abort.signal.aborted) return
      if (!plan.actions.length) {
        reply(plan.answer || 'Choose an item and describe one change.')
        return
      }
      const change = planChanges(d, ids, time, plan)
      draft({
        change,
        answer: plan.answer,
        original: d,
        input: text,
        channels: media ? choice : undefined,
        isolated: only ? ids : undefined,
      })
    } catch (e) {
      warn(abort.signal.aborted ? 'Request cancelled.' : errorText(e))
    } finally {
      clearTimeout(timeout)
      wait(false)
    }
  }
  async function review() {
    if (!proposal?.channels || pending || stale || (paid && budget.exhausted)) return
    const abort = (ctrl.current = new AbortController())
    const timer = setTimeout(() => abort.abort(), 100000)
    wait(true)
    warn('')
    try {
      const { doc, selection, time, steps } = proposal.change
      const ids = proposal.isolated
      const preview = ids ? { ...doc, items: doc.items.filter((v) => ids.includes(v.id) && !v.hidden) } : doc
      if (!preview.items.length) throw Error('Original items unavailable in this draft.')
      const media = await capture(w, preview, ids || selection, time, proposal.channels)
      if (s.doc !== d || abort.signal.aborted) throw Error('Request cancelled or original changed.')
      const prompt = (
        'Review the attached draft. The original request has already been attempted. Return only additional refinements, or empty actions if satisfied. Request: ' +
        proposal.input
      ).slice(0, 2000)
      const plan = await ask(
        model,
        w,
        doc,
        selection,
        time,
        prompt,
        include,
        abort.signal,
        budget.post,
        media,
      )
      if (abort.signal.aborted || s.doc !== d) return
      const change = plan.actions.length ? planChanges(doc, selection, time, plan) : proposal.change
      draft({
        ...proposal,
        answer: plan.answer,
        change: plan.actions.length ? { ...change, steps: [...steps, ...change.steps] } : change,
      })
      sent('Draft · ' + media.map((m) => m.label).join(' · '))
    } catch (e) {
      warn(abort.signal.aborted ? 'Request cancelled. Your draft is intact.' : errorText(e))
    } finally {
      clearTimeout(timer)
      wait(false)
    }
  }
  function edit() {
    draft(undefined)
    warn('')
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.select()
    })
  }
  function apply() {
    if (!proposal || !s.editable || s.doc !== proposal.original) {
      warn('The project changed. Review a new preview before applying.')
      return
    }
    const { change } = proposal
    s.edit(change.doc, 'Ask Forma')
    s.select(change.selection)
    w.close()
    w.tools?.afterPlan?.(change)
    s.tell(
      'Applied ' +
        change.steps.length +
        (change.steps.length === 1 ? ' edit' : ' edits') +
        ' · Undo with Ctrl / ⌘ Z',
    )
  }
  if (proposal)
    return (
      <div className="ask-review">
        <div className="ask-request">
          <Sparkles size={15} />
          <b>{proposal.input}</b>
        </div>
        {alternatives}
        <Preview w={w} result={proposal} />
        {receipt && <Help>Sent · {receipt}</Help>}
        {proposal.answer && <p>{proposal.answer}</p>}
        <ol className="ask-plan">
          {proposal.change.steps.map((step, k) => (
            <li key={k}>
              <b>{String(k + 1).padStart(2, '0')}</b>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {stale && (
          <p role="alert">
            Someone edited this project while the preview was open. Run the request again to include their
            changes.
          </p>
        )}
        {warning && <p role="alert">{warning}</p>}
        <div className="s-strip">
          <button disabled={pending} className="s-secondary" onClick={edit}>
            <RotateCcw size={15} />
            Edit request
          </button>
          {stale ? (
            <button className="s-action grow" onClick={() => run(prompt)}>
              Refresh preview
            </button>
          ) : (
            <button disabled={pending} className="s-action grow" onClick={apply}>
              <Check size={15} />
              Apply changes
            </button>
          )}
        </div>
        {paid && <Budget state={budget} busy={pending} cancel={() => ctrl.current?.abort()} />}
        {proposal.channels && !stale && (
          <button className="s-secondary" disabled={pending || (paid && budget.exhausted)} onClick={review}>
            {pending
              ? 'Reviewing…'
              : (proposal.isolated ? 'Send isolated draft ' : 'Send draft ') +
                [proposal.channels.image ? 'image' : '', proposal.channels.audio ? 'audio' : '']
                  .filter(Boolean)
                  .join(' + ') +
                ' for review · 1 request'}
          </button>
        )}
        <Help>Changes stay editable. One undo reverses the whole plan.</Help>
      </div>
    )
  const online = model && model !== 'ollama'
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault()
        void run(prompt)
      }}
    >
      {alternatives}
      <div className="ask-target">
        <Focus size={16} />
        <b title={name}>{name}</b>
        {d.kind === 'video' && <small>{timecode(time, d.fps)}</small>}
        <select
          disabled={pending}
          aria-label="Assistant model"
          value={model}
          onChange={(e) => {
            isolate(false)
            budget.mode(false)
            pick((w.assistantModel = e.target.value))
            optIn(false)
            attach({})
            sent('')
            warn('')
            reply('')
          }}
        >
          <option value="">Local commands</option>
          {ollama && <option value="ollama">Ollama · self-hosted</option>}
          {home.models.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      {paid && <Budget state={budget} busy={pending} />}
      {online && (
        <ToolChoice
          state={budget}
          busy={pending}
          clearMedia={() => {
            attach({})
            isolate(false)
          }}
        />
      )}
      {online && !budget.tools && (
        <Inputs
          kind={d.kind}
          caps={home.mediaModels[model] || {}}
          choice={choice}
          set={attach}
          disabled={pending}
        />
      )}
      {online && (choice.image || choice.audio) && selected.length > 0 && (
        <div className="agent-inputs">
          <label>
            <input
              type="checkbox"
              disabled={pending}
              checked={only}
              onChange={(e) => isolate(e.target.checked)}
            />
            Isolate selected items in this preview
          </label>
        </div>
      )}
      {receipt && <Help>Sent · {receipt}</Help>}
      <div className="ask-field">
        <textarea
          aria-label="Ask Forma"
          ref={box}
          maxLength={2000}
          rows={3}
          required
          disabled={pending}
          value={prompt}
          onChange={(e) => type(e.target.value)}
          placeholder={
            d.kind === 'video'
              ? 'Describe a cut, title or move…'
              : d.kind === 'board'
                ? 'Describe a card, plan or storyboard…'
                : 'Describe a layer or color change…'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void run(prompt)
            }
          }}
        />
        <div className="ask-submit">
          {model ? (
            <>
              <Network size={13} />
              {online ? 'Provider model' : 'Local model'}
            </>
          ) : (
            <>
              <HardDrive size={13} />
              On this device
            </>
          )}
          {pending ? (
            <button
              type="button"
              className="s-secondary"
              onClick={(event) => {
                event.preventDefault()
                ctrl.current?.abort()
              }}
            >
              <LoaderCircle className="ask-rotate" size={14} />
              Cancel
            </button>
          ) : (
            <button className="s-action" disabled={!prompt.trim() || (paid && budget.exhausted)}>
              <span>Preview</span>
              <ArrowUp size={15} />
            </button>
          )}
        </div>
      </div>
      {warning && <p role="alert">{warning}</p>}
      {answer && <p role="status">{answer}</p>}
      <div className="ask-suggestions">
        {prompts[d.kind].map((q) => (
          <button
            type="button"
            disabled={pending}
            className="s-chip"
            onClick={() => {
              type(q)
              box.current?.focus()
            }}
            key={q}
          >
            <ArrowUpRight size={13} />
            {q}
          </button>
        ))}
      </div>
      {model ? (
        <div className="ask-info">
          <ShieldCheck size={15} />
          <div>
            <Help>
              {online ? 'Your provider' : 'Ollama'} receives your request, layer names, selection and layout
              settings. Only checked media goes with this request. Project notes stay private.
            </Help>
            <label>
              <input
                type="checkbox"
                checked={include}
                onChange={(e) => optIn(e.target.checked)}
                disabled={pending}
              />
              Include text from items and captions
            </label>
          </div>
        </div>
      ) : (
        <Help>
          Local commands use built-in rules. Combine simple edits with “then”.{' '}
          {home.models.length || ollama
            ? 'Choose a model for open-ended questions.'
            : 'Connect a model on your server for open-ended questions.'}
        </Help>
      )}
      {!pending && (
        <Pair
          key={s.id}
          project={home.hosted && s.revision ? s.id : undefined}
          kind={d.kind}
          catalog={(v) => v.doc}
          base={{ doc: d, selection: [...s.ids], time, steps: [] as string[] }}
          current={() => s.doc === d}
          outline={(v, page, at) => contextFor(v.doc, v.selection, at ?? v.time, false, page.firstItem)}
          render={async (v, channels, at, isolate) => {
            if (!isolate) return capture(w, v.doc, v.selection, at ?? v.time, channels)
            const item = v.doc.items[isolate - 1]
            if (!item || item.hidden) throw Error('Invalid isolation target.')
            const audio = channels.audio && (item.type === 'audio' || item.type === 'video')
            if (!audio && !channels.image) throw Error('Media was not authorized for this item.')
            return capture(w, { ...v.doc, items: [item] }, [item.id], at ?? item.start, {
              ...channels,
              audio,
            })
          }}
          draft={async (v, actions) => {
            const change = planChanges(v.doc, v.selection, v.time, visualPlan.parse({ answer: '', actions }))
            return { ...change, steps: [...v.steps, ...change.steps] }
          }}
          offer={(change, answer) => {
            sent('')
            type('')
            draft({ change, answer, original: d, input: 'Agent proposal' })
          }}
        />
      )}
    </form>
  )
}
