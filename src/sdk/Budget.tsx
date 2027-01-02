import { useEffect, useState, useRef } from 'react'
import { home } from '../home'
import type { Usage } from '../../server/usage'
import './budget.css'

// Session limits are local, per open assistant. The account's daily ceiling
// is independently enforced by the host, including after a host restart.
export function useBudget(open = true) {
  const sent = useRef(0)
  const [calls, count] = useState(0),
    [cap, allow] = useState(3),
    [maxTokens, output] = useState<number>()
  const [meter, read] = useState<Usage | undefined>(home.assistantUsage)
  const [uncertain, unknown] = useState(false)
  const visible = useRef(open)
  useEffect(() => {
    if (open && !visible.current) {
      mode(false)
      sent.current = 0
      count(0)
      allow(3)
      // Keep any stricter output cap, daily receipt and uncertain-call warning.
    }
    visible.current = open
  }, [open])
  const exhausted = calls >= cap
  const [tools, enable] = useState(false)
  const [trace, record] = useState<string[]>([])
  function mode(value: boolean) {
    enable(value)
    record([])
  }
  async function post(input: object, signal: AbortSignal, current: () => boolean = () => true) {
    record([])
    if (!tools) return send(input, signal)
    if (cap - sent.current < 2)
      throw Error('Project tools need at least two requests. Check the panel and host limits.')
    const history: object[] = []
    const steps: string[] = []
    const check = () => {
      signal.throwIfAborted()
      if (!current()) throw Error('Project changed. Request a fresh preview.')
    }
    for (let i = 0; i < 3; i++) {
      check()
      const turnsLeft = Math.min(cap - sent.current, 3 - i)
      const result = await send({ ...input, toolHistory: history, turnsLeft }, signal)
      check()
      if (result.terminal === 'studio_draft' || result.terminal === 'studio_answer') {
        record([...steps, result.terminal === 'studio_draft' ? 'Draft proposed' : 'Answered'])
        return result
      }
      const read = result.tool
      if (!read || !['studio_inspect', 'studio_reference'].includes(read.name))
        throw Error('This host does not support project tools.')
      history.push(read)
      steps.push(
        read.name === 'studio_inspect'
          ? 'Read project outline'
          : 'Checked ' + read.input.operation + ' schema',
      )
      record([...steps])
    }
    throw Error('Tool limit reached. No changes applied.')
  }
  async function send(input: object, signal: AbortSignal) {
    signal.throwIfAborted()
    if (sent.current >= cap)
      throw Error('No requests left in this panel. Raise the request limit to continue.')
    count(++sent.current)
    unknown(true)
    const result = await fetch('/api/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forma': 'studio' },
      body: JSON.stringify({ ...input, maxTokens }),
      signal,
    })
    const stamp = result.headers.get('X-Forma-Usage')
    if (stamp) {
      try {
        const receipt = JSON.parse(stamp) as Usage
        if (Number.isSafeInteger(receipt.remaining) && Number.isSafeInteger(receipt.limit)) {
          home.assistantUsage = { day: receipt.day, remaining: receipt.remaining, limit: receipt.limit }
          read(receipt)
          unknown(false)
        }
      } catch {
        /* An older host or a proxy can omit metering. */
      }
    }
    const data = await result.json().catch(() => null)
    signal.throwIfAborted()
    // The provider turned it down without doing any work, so it doesn't count.
    if (data?.free) count(--sent.current)
    if (!result.ok || !data || data.error)
      throw Error(
        data?.error ||
          (result.status === 401
            ? 'Session ended. Save your edits and sign in again.'
            : 'Provider unavailable. Check the connection or use local commands.'),
      )
    return data
  }
  return { calls, cap, allow, exhausted, maxTokens, output, meter, uncertain, post, tools, mode, trace }
}
export type SendPlan = ReturnType<typeof useBudget>['post']
export function ToolChoice({
  state: s,
  busy,
  clearMedia,
}: {
  state: ReturnType<typeof useBudget>
  busy: boolean
  clearMedia: () => void
}) {
  return (
    <div className="agent-inputs">
      <label>
        <input
          type="checkbox"
          disabled={busy}
          checked={s.tools}
          onChange={(e) => {
            clearMedia()
            s.mode(e.target.checked)
          }}
        />
        Use project tools
      </label>
      {s.tools && (
        <small>
          Outline only · up to 3 provider requests per prompt, each with the selected output cap. Review
          before applying.
        </small>
      )}
    </div>
  )
}
export function Budget({
  state: s,
  busy,
  cancel,
}: {
  state: ReturnType<typeof useBudget>
  busy: boolean
  cancel?: () => void
}) {
  const m = s.meter
  return (
    <div className="agent-budget" aria-label="Provider request budget">
      <div>
        <label>
          Panel requests
          <select
            aria-label="Panel request limit"
            disabled={busy}
            value={s.cap}
            onChange={(e) => s.allow(Number(e.target.value))}
          >
            {[1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={n} disabled={n < s.calls}>
                {s.calls} / {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Output cap
          <select
            aria-label="Output token cap"
            disabled={busy}
            value={s.maxTokens ?? ''}
            onChange={(e) => s.output(Number(e.target.value) || undefined)}
          >
            <option value="">Automatic</option>
            {[512, 1024, 2048, 4096, 8192].map((n) => (
              <option key={n} value={n}>
                {n} tokens
              </option>
            ))}
          </select>
        </label>
      </div>
      {!!s.trace.length && <small role="status">{s.trace.join(' → ')}</small>}
      <small aria-live="polite">
        {s.exhausted ? 'Panel limit reached. ' : ''}
        {s.uncertain ? (
          'Charges unconfirmed. Already submitted calls may be billed.'
        ) : (
          <>
            {m && (
              <>
                {m.remaining} of {m.limit} left on host · {m.day} UTC.{' '}
              </>
            )}
            {m?.input != null && m.output != null ? (
              <>
                {m.input} in / {m.output} out tokens.{' '}
                {m.estimateUSD == null
                  ? 'Price unavailable.'
                  : 'Text estimate $' + m.estimateUSD.toFixed(5) + '.'}
              </>
            ) : (
              <>Provider rates apply. </>
            )}
          </>
        )}
      </small>
      {busy && cancel && (
        <button type="button" className="s-secondary" onClick={cancel}>
          Cancel request
        </button>
      )}
    </div>
  )
}
