import type { OutlinePage } from './pages'
import type { Operation } from '../suite/assist/protocol'
import type { ScoreAction } from './score'
import type { Attachment } from './media'
export type { Operation, ScoreAction, Attachment }
type State = 'original' | 'draft'
export type Outline =
  ReturnType<typeof import('../cloud').summary> | import('../suite/assist/protocol').VisualContext
type Snapshot = { outline: Outline; revision: string }
type Response = Snapshot & {
  library?: ReturnType<typeof import('./library').searchLibrary>
  variants?: string[]
  media?: Attachment[]
  steps?: string[]
  offered?: boolean
  /** The project as code, a page at a time. */
  source?: ReturnType<typeof import('../code/remote').readCode>
  /** How running code went. Without a new revision, nothing was changed. */
  report?: string
  ran?: boolean
}

export async function connectStudio(origin: string, code: string) {
  const url = new URL('/api/agent', origin)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw Error('Use HTTPS for remote studios.')
  const saved = /^fg1_[0-9a-f]{64}$/.test(code)
  if (!saved && !/^[0-9a-f]{64}$/.test(code))
    throw Error('Enter the pairing code or saved connection from Forma.')
  const ended = saved
    ? 'Connection ended. Resume the saved connection in the project, then inspect again.'
    : 'Connection ended. Pair again.'
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  let active: ((result: Response | { error: string }) => void) | undefined
  function receive(send: () => void, ms = 90000) {
    return new Promise<Response>((resolve, reject) => {
      if (active) return reject(Error('Wait for the previous action.'))
      if (socket.readyState > 1) return reject(Error(ended))
      const timer = setTimeout(() => {
        socket.close()
        active?.({ error: 'Studio timed out.' })
      }, ms)
      active = (result) => {
        clearTimeout(timer)
        active = undefined
        if ('error' in result) reject(Error(result.error))
        else resolve(result)
      }
      send()
    })
  }
  socket.onmessage = (e) => active?.(JSON.parse(e.data))
  socket.onclose = () => active?.({ error: ended })
  socket.onerror = () => socket.close()
  await receive(() => {
    socket.onopen = () => socket.send(code)
  }, 15000)
  function call(body: object) {
    const data = JSON.stringify(body)
    if (new TextEncoder().encode(data).length > 192000) throw Error('Use a smaller batch.')
    return receive(() => socket.send(data))
  }
  return {
    library: async (kind: import('./library').Kind, query = '', offset = 0) =>
      (await call({ op: 'library', kind, query, offset })).library!,
    inspect: (state: State = 'original', page?: OutlinePage) => call({ op: 'inspect', state, page }),
    render: (state: State = 'original', at?: number, isolate?: number) =>
      call({ op: 'render', state, at, isolate }),
    variants: (action: 'list' | 'save' | 'restore' | 'drop' = 'list', name?: string, revision?: string) =>
      call({ op: 'variants', action, name, revision, state: 'draft' }),
    draft: (revision: string, actions: ScoreAction[] | Operation[], state: State = 'original') =>
      call({ op: 'draft', revision, state, actions }),
    /** The project as Forma code. Needs “Share as code” in the editor. */
    code: async (state: State = 'original', line = 1) => (await call({ op: 'code', state, line })).source!,
    /** Run Forma code on the original or the draft. The result is a private draft. */
    run: (revision: string, request: import('../code/remote').RunRequest, state: State = 'original') =>
      call({ op: 'run', revision, state, ...request }),
    offer: (revision: string, answer: string): Promise<{ revision: string; offered?: boolean }> =>
      call({ op: 'offer', revision, answer }),
    connected: () => socket.readyState === 1,
    close: () => socket.close(),
  }
}
