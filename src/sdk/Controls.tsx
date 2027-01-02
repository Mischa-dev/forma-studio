import { demo } from '../demo/flag'
import { useState, useEffect, useRef } from 'react'
import { SavedPair } from './SavedPair'
import { Plug, AudioLines, FileCode2, Image } from 'lucide-react'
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
          {kind === 'board' ? 'Send selected audio' : 'Send audio excerpt'} · ≤8s
        </label>
      )}
      {choice.image && <small>Visible text is included in the image.</small>}
    </div>
  )
}

type Recipe<T> = {
  project?: string
  kind: string
  base: T
  catalog: (v: T) => import('../model').Project | import('../suite/model').Doc
  current: () => boolean
  outline: (v: T, page: OutlinePage, at?: number) => unknown
  render: (v: T, choice: Channels, at?: number, isolate?: number) => Promise<Attachment[]>
  draft: (v: T, actions: unknown[]) => Promise<T>
  /** Take on what code made. */
  made: (v: T, result: import('../code').Result) => T
  offer: (v: T, answer: string) => void
}
const runRequest = (msg: any): import('../code/remote').RunRequest => ({
  source: typeof msg.source === 'string' ? msg.source : undefined,
  edits: Array.isArray(msg.edits) ? msg.edits.slice(0, 200) : undefined,
  script: typeof msg.script === 'string' && msg.script.trim() ? msg.script.trim().slice(0, 120) : undefined,
})
export function Pair<T>(props: Recipe<T>) {
  // Outside agents connect through the server.
  return demo ? null : <Pairing {...props} />
}
function Pairing<T>(props: Recipe<T>) {
  const [open, toggle] = useState(false)
  const [choice, set] = useState<Channels>({})
  const [byCode, allow] = useState(false)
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
    allow(false)
  }
  function start(grant?: string) {
    ref.current?.close()
    const ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/agent',
      grant ? ['forma-saved-v1'] : [],
    )
    if (grant) {
      set({})
      allow(false)
      ws.onopen = () => ws.send(JSON.stringify({ id: grant, project: props.project }))
    }
    ref.current = ws
    say('Connecting…')
    let busy = false
    const original = { value: props.base, revision: crypto.randomUUID() }
    const variants = new Map<string, T>()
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
        if (grant && msg.listening) {
          say('Waiting for saved client')
          return
        }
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
        const state =
          msg.state === 'draft' || msg.op === 'variants' || msg.op === 'offer' ? proposal : original
        if (!state) throw Error('Create a draft first.')
        if (!props.current()) throw Error('Project changed. Pair again.')
        let { value, revision } = state
        let media: Attachment[] | undefined
        if (msg.op === 'library') {
          const { searchLibrary } = await import('./library')
          const bank = ['sample', 'audioLoop', 'all'].includes(msg.kind)
            ? await (await import('../soundSources')).getSounds()
            : undefined
          const library = searchLibrary(
            msg.kind,
            msg.query,
            msg.offset,
            bank,
            msg.kind === 'project' ? props.catalog(value) : undefined,
          )
          if (!props.current() || ref.current !== ws) throw Error('Project changed. Pair again.')
          ws.send(JSON.stringify({ library, revision }))
          return
        }
        if (msg.op === 'render') {
          if (grant || (!choice.audio && !choice.image)) throw Error('Media was not authorized.')
          if (msg.at !== undefined && (!Number.isFinite(msg.at) || msg.at < 0 || msg.at > 86400))
            throw Error('Invalid position.')
          if (msg.isolate !== undefined && (!Number.isSafeInteger(msg.isolate) || msg.isolate < 1))
            throw Error('Invalid isolation target.')
          media = await props.render(value, choice, msg.at, msg.isolate)
        } else if (msg.op === 'variants') {
          const { name, action } = msg
          if (action !== 'list') {
            if (msg.revision !== revision || typeof name !== 'string' || !name.trim() || name.length > 50)
              throw Error('Check variant name and revision.')
            if (action === 'save') {
              if (variants.size >= 4 && !variants.has(name)) throw Error('Drop a variant first.')
              variants.set(name, value)
            } else if (action === 'restore' && variants.has(name)) {
              value = variants.get(name)!
              revision = crypto.randomUUID()
              proposal = { value, revision }
            } else if (action === 'drop' && variants.has(name)) variants.delete(name)
            else throw Error('Unknown variant.')
          }
        } else if (msg.op === 'draft') {
          if (
            msg.revision !== revision ||
            !Array.isArray(msg.actions) ||
            !msg.actions.length ||
            msg.actions.length > 24
          )
            throw Error('Check revision and action count.')
          const { action } =
            props.kind === 'music'
              ? { action: (await import('./score')).scoreAction }
              : await import('../suite/assist/protocol')
          for (const [index, entry] of msg.actions.entries()) {
            const valid = action.safeParse(entry).success
            if (!valid && props.kind === 'music')
              throw Error((await import('./score')).scoreIssue(entry, index))
            if (!valid)
              throw Error(
                'Invalid action ' +
                  (index + 1) +
                  '. Check its fields with studio_reference. No changes applied.',
              )
          }
          value = await props.draft(value, msg.actions)
          revision = crypto.randomUUID()
          proposal = { value, revision }
        } else if (msg.op === 'code' || msg.op === 'run') {
          if (grant || !byCode) throw Error('Code was not shared. Ask the person to pair again with “Share as code” on.')
          const { readCode, runCode } = await import('../code/remote')
          const work = props.catalog(value)
          if (msg.op === 'code') {
            const line = Number.isSafeInteger(msg.line) && msg.line > 0 ? msg.line : 1
            ws.send(JSON.stringify({ source: readCode(work, line), revision }))
            say('Code shared')
            return
          }
          if (msg.revision !== revision) throw Error('Check revision and action count.')
          const { browserFiles } = await import('../code/files')
          const { result, report } = await runCode(work, runRequest(msg), browserFiles)
          if (!props.current() || ref.current !== ws) throw Error('Project changed. Pair again.')
          if (result) {
            value = props.made(value, result)
            revision = crypto.randomUUID()
            proposal = { value, revision }
          }
          ws.send(JSON.stringify({ ran: !!result, report, revision, outline: result && props.outline(value, {}) }))
          say(result ? 'Private draft ready' : 'The code had a mistake')
          return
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
            variants: msg.op === 'variants' ? [...variants.keys()] : undefined,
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
                error instanceof Error &&
                /^(Project changed|Media was|Code was not|Create a draft|Unknown variant|Drop a variant|Check variant|Invalid isolation|Invalid action |Check revision|Unknown Orbit preset|Supply at least one audible harmonic|Note number outside clip|Move to a section with sound|Choose a range on the video timeline|Choose an asset for this workspace)/.test(
                  error.message,
                )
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
                approve edits. Enabled media includes isolated layers and tracks. Closing the panel ends
                access.
              </p>
              <Inputs kind={props.kind} caps={{ audio: true, image: true }} choice={choice} set={set} />
              <div className="agent-inputs">
                <label>
                  <input type="checkbox" checked={byCode} onChange={(e) => allow(e.target.checked)} />
                  <FileCode2 size={14} />
                  Share as code
                </label>
                {byCode && (
                  <small>
                    The agent can read this whole project, with all its text and notes, and write code that drafts
                    anything Forma can make.
                  </small>
                )}
              </div>
              <button type="button" onClick={() => start()}>
                Create pairing code
              </button>
            </>
          )}
          {props.project && <SavedPair project={props.project} listen={start} active={!!ref.current} />}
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
              {choice.audio ? 'Audio · ' : ''}
              {byCode ? 'Code · ' : ''}Metadata · Drafts only
            </small>
          )}
        </>
      )}
    </div>
  )
}

// Keep alternatives in memory only for the current project revision.
export function useAlternatives<T extends { original: object }>(
  base: object,
  current: T | undefined,
  open: (item: T) => void,
  busy: boolean,
) {
  const [saved, set] = useState<T[]>([])
  useEffect(() => set([]), [base])
  const choices = saved.filter((v) => v.original === base)
  if (!choices.length && (!current || current.original !== base)) return null
  return (
    <div className="agent-options" aria-label="Private alternatives">
      {choices.map((item, i) => {
        const letter = String.fromCharCode(65 + i)
        return (
          <span key={letter}>
            <button type="button" disabled={busy} aria-pressed={item === current} onClick={() => open(item)}>
              Option {letter}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={'Remove option ' + letter}
              onClick={() => set(choices.filter((x) => x !== item))}
            >
              ×
            </button>
          </span>
        )
      })}
      {current && current.original === base && !choices.includes(current) && choices.length < 4 && (
        <button type="button" disabled={busy} onClick={() => set([...choices, current])}>
          Keep option
        </button>
      )}
      {!!choices.length && <small>Private to this panel until the project changes.</small>}
    </div>
  )
}
