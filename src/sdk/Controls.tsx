import { useState, useEffect, useRef } from 'react'
import { Plug, AudioLines, Image } from 'lucide-react'
import type { Channels, Attachment } from './media'
import { pageSchema, type OutlinePage } from './pages'
import './controls.css'
export function Inputs({
  caps,
  choice,
  set,
  disabled,
  kind,
}: {
  caps: Channels
  choice: Channels
  set: (v: Channels) => void
  disabled?: boolean
  kind: string
}) {
  const image = caps.image && kind !== 'music'
  const audio = caps.audio && kind !== 'photo'
  if (!image && !audio) return null
  return (
    <div className="agent-inputs">
      {image && (
        <label>
          <input
            type="checkbox"
            checked={!!choice.image}
            disabled={disabled}
            onChange={(e) => set({ ...choice, image: e.target.checked })}
          />
          <Image size={14} />
          {kind === 'video' ? 'Send up to 3 frames' : 'Send visible canvas'}
        </label>
      )}
      {audio && (
        <label>
          <input
            type="checkbox"
            checked={!!choice.audio}
            disabled={disabled}
            onChange={(e) => set({ ...choice, audio: e.target.checked })}
          />
          <AudioLines size={14} />
          {kind === 'board' ? 'Send selected audio' : 'Send mix at playhead'} · ≤8s
        </label>
      )}
      {choice.image && <small>Visible text is included in the image.</small>}
    </div>
  )
}

type Recipe<T> = {
  kind: string
  base: T
  current: () => boolean
  outline: (v: T, page: OutlinePage, at?: number) => unknown
  render: (v: T, choice: Channels, at?: number) => Promise<Attachment[]>
  draft: (v: T, actions: unknown[]) => Promise<T>
  offer: (v: T, answer: string) => void
}
export function Pair<T>(props: Recipe<T>) {
  const [open, toggle] = useState(false)
  const [choice, set] = useState<Channels>({})
  const [code, show] = useState('')
  const [status, say] = useState('')
  const ref = useRef<WebSocket | null>(null)
  useEffect(
    () => () => {
      ref.current?.close()
      ref.current = null
    },
    [],
  )
  function stop() {
    ref.current?.close()
    ref.current = null
    show('')
    say('')
    toggle(false)
    set({})
  }
  function start() {
    ref.current?.close()
    const ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/agent',
    )
    ref.current = ws
    say('Connecting…')
    let busy = false
    const original = { value: props.base, revision: crypto.randomUUID() }
    let proposal: typeof original | undefined
    ws.onclose = () => {
      if (ws === ref.current) {
        show('')
        say('Session ended.')
        ref.current = null
      }
    }
    ws.onmessage = async (e) => {
      if (ref.current !== ws) return
      if (busy) {
        ws.close()
        return
      }
      busy = true
      try {
        const msg = JSON.parse(e.data)
        if (msg.code) {
          show(msg.code)
          say('Waiting for agent')
          return
        }
        if (msg.paired) {
          show('')
          say('Agent connected')
          return
        }
        const state = msg.state === 'draft' || msg.op === 'offer' ? proposal : original
        if (!state) throw Error('Create a draft first.')
        if (!props.current()) throw Error('Project changed. Pair again.')
        let { value, revision } = state
        let media: Attachment[] | undefined
        if (msg.op === 'library') {
          const { searchLibrary } = await import('./library')
          const bank = msg.kind === 'sample' ? await (await import('../soundSources')).getSounds() : undefined
          const library = searchLibrary(msg.kind, msg.query, msg.offset, bank)
          if (!props.current() || ref.current !== ws) throw Error('Project changed. Pair again.')
          ws.send(JSON.stringify({ library, revision }))
          return
        }
        if (msg.op === 'render') {
          if (!choice.audio && !choice.image) throw Error('Media was not authorized.')
          if (msg.at !== undefined && (!Number.isFinite(msg.at) || msg.at < 0 || msg.at > 86400))
            throw Error('Invalid position.')
          media = await props.render(value, choice, msg.at)
        } else if (msg.op === 'draft') {
          if (
            msg.revision !== revision ||
            !Array.isArray(msg.actions) ||
            !msg.actions.length ||
            msg.actions.length > 24
          )
            throw Error('Check revision and action count.')
          value = await props.draft(value, msg.actions)
          revision = crypto.randomUUID()
          proposal = { value, revision }
        } else if (msg.op === 'offer') {
          if (msg.revision !== revision || typeof msg.answer !== 'string' || msg.answer.length > 1000)
            throw Error('Review the latest revision.')
          ws.send(JSON.stringify({ offered: true, revision }))
          stop()
          props.offer(value, msg.answer)
          return
        } else if (msg.op !== 'inspect') throw Error('Unknown action.')
        if (!props.current() || ref.current !== ws) throw Error('Project changed. Pair again.')
        ws.send(
          JSON.stringify({
            outline: props.outline(
              value,
              msg.op === 'inspect' ? pageSchema.parse(msg.page ?? {}) : {},
              msg.op === 'render' ? msg.at : undefined,
            ),
            revision,
            media,
          }),
        )
        say(
          msg.op === 'render'
            ? 'Preview sent'
            : msg.op === 'draft'
              ? 'Private draft ready'
              : 'Outline shared',
        )
      } catch (error) {
        if (ws.readyState === 1)
          ws.send(
            JSON.stringify({
              error:
                error instanceof Error && /^(Project changed|Media was|Create a draft)/.test(error.message)
                  ? error.message
                  : 'Request failed. Check selection, media, revision and supported operations.',
            }),
          )
      } finally {
        busy = false
      }
    }
  }
  return (
    <div className="agent-pair">
      {!open ? (
        <button type="button" onClick={() => toggle(true)}>
          <Plug size={14} />
          Connect an agent
        </button>
      ) : (
        <>
          <div>
            <strong>{status || 'Pair this selection'}</strong>{' '}
            <button type="button" onClick={stop}>
              Disconnect
            </button>
          </div>
          {!ref.current && (
            <>
              <p>
                Share this outline and selection with one trusted SDK or MCP client for 15 minutes. You
                approve edits. Closing the panel ends access.
              </p>
              <Inputs kind={props.kind} caps={{ audio: true, image: true }} choice={choice} set={set} />
              <button type="button" onClick={start}>
                Create pairing code
              </button>
            </>
          )}
          {code && (
            <>
              <p>Keep this code private. Paste it into the client settings.</p>
              <input
                aria-label="Private pairing code"
                readOnly
                value={code}
                onFocus={(e) => e.currentTarget.select()}
              />
            </>
          )}
          {ref.current && (
            <small>
              {choice.image ? 'Pixels · ' : ''}
              {choice.audio ? 'Audio · ' : ''}Metadata · Drafts only
            </small>
          )}
        </>
      )}
    </div>
  )
}
