// Claude at work on the code in the panel. It writes, runs, looks, listens and
// improves, until it is done or out of steps. The person keeps or discards the result.
import { home } from '../home'
import type { Usage } from '../../server/usage'
import type { Kind } from '../sdk/library'
import { isDoc } from '.'
import { report } from './report'
import { editCode } from './text'
import type { CodeSession, Draft } from './session'

type Block = { type: string; [key: string]: any }
type Message = { role: 'user' | 'assistant'; content: Block[] }
export type Area = { time?: number; left?: number; top?: number; width?: number; height?: number }
export type Look = (draft: Draft, area: Area) => Promise<{ data: string; label: string }>
export type Effort = 'low' | 'medium' | 'high'
export type Line = { from: 'you' | 'claude' | 'step' | 'problem'; text: string }

export const claudes = () => home.models.filter((id) => id.startsWith('Anthropic / '))
const inEditor = 120_000

export class CodeChat {
  lines: Line[] = []
  working = false
  /** What Claude is doing this moment. */
  now = ''
  steps = 0
  usage?: Usage = home.assistantUsage
  model = claudes()[0] || ''
  effort: Effort = 'medium'
  /** Requests to Claude for one thing you ask. Each one counts toward the day's limit. */
  most = 12
  private messages: Message[] = []
  /** The code Claude last saw, to tell it when a person changed something. */
  private seen = ''
  private abort?: AbortController
  constructor(
    readonly s: CodeSession,
    readonly look: Look | undefined,
  ) {}
  stop = () => this.abort?.abort()
  clear() {
    if (this.working) return
    this.messages = []
    this.lines = []
    this.seen = ''
    this.s.changed()
  }
  private say(from: Line['from'], text: string) {
    this.lines = [...this.lines, { from, text }].slice(-80)
    this.s.changed()
  }
  private doing(text: string) {
    if (this.now === text) return
    this.now = text
    this.s.changed()
  }
  private setting() {
    const { s } = this
    const what = s.place === 'project' ? 'the whole project as code' : s.place === 'new' ? 'a new script, which adds to the project. Its present text is only an example, so replace it' : 'the saved script “' + s.name + '”, which made part of the project'
    const long = s.source.length > inEditor
    let text = 'Open in the editor: ' + what + '.\n\n' + (long ? 'It is long, so here is its start. Use read_code for the rest.\n' : '') + '```js\n' + s.source.slice(0, inEditor) + '\n```'
    if (s.place === 'new') {
      const p = s.host.current()
      const outline = isDoc(p)
        ? 'The canvas is ' + p.width + ' by ' + p.height + ' pixels. ' + (p.items.length ? 'It already has: ' + p.items.slice(0, 60).map((i) => i.name + ' (' + i.type + ')').join(', ') : 'It is empty') + '.' + (p.sources.length ? ' Files: ' + p.sources.slice(0, 60).map((f) => JSON.stringify(f.name)).join(', ') + '.' : '')
        : 'The project is ' + p.bpm + ' BPM in ' + p.key + '. ' + (p.tracks.some((t) => t.clips.length) ? 'It already has the tracks: ' + p.tracks.map((t) => t.name).join(', ') : 'It is empty') + '.'
      text += '\n\n' + outline
    }
    return text
  }
  /** Resolves to false when the request never got an answer, so it can be sent again. */
  async ask(request: string) {
    let answered = true
    request = request.trim()
    if (!request || this.working || !this.model) return false
    const { s } = this
    this.working = true
    this.steps = 0
    this.say('you', request)
    const abort = (this.abort = new AbortController())
    const kept = this.messages.length
    // Only add to the conversation. Claude's own notes stop being valid once anything before them changes.
    const context = this.seen === s.source && this.messages.length ? '' : (this.messages.length ? 'The person changed what is in the editor since. ' : '') + this.setting() + '\n\n'
    const add: Message = { role: 'user', content: [{ type: 'text', text: context + 'Request: ' + request }] }
    this.messages = [...this.messages, add]
    this.seen = s.source
    try {
      for (;;) {
        this.steps++
        this.doing('Thinking')
        const reply = await this.turn(abort.signal)
        this.messages = [...this.messages, { role: 'assistant', content: reply.content }]
        const calls = reply.content.filter((b) => b.type === 'tool_use')
        const text = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
        if (text) this.say('claude', text)
        if (reply.stop !== 'tool_use' || !calls.length) break
        const results: Block[] = []
        for (const call of calls) {
          abort.signal.throwIfAborted()
          results.push(await this.use(call, abort.signal))
        }
        if (this.steps === this.most - 1) results.push({ type: 'text', text: 'You have one more reply. Finish now and tell the person where it stands.' })
        this.messages = [...this.messages, { role: 'user', content: results }]
        if (this.steps >= this.most) {
          this.say('step', 'Stopped after ' + this.most + ' steps. What is here so far is ready to keep. Ask again to go on.')
          break
        }
      }
      if (s.draft) s.host.tell('Claude’s draft is ready in the Code panel.')
    } catch (e) {
      const stopped = abort.signal.aborted
      this.say(stopped ? 'step' : 'problem', stopped ? 'Stopped.' : e instanceof Error ? e.message : 'Something went wrong. Try again.')
      // A conversation must alternate, so a request that never got an answer is taken back.
      if (this.messages.length === kept + 1) {
        this.messages = this.messages.slice(0, kept)
        answered = false
      }
      else if (this.messages.at(-1)!.role === 'assistant' && this.messages.at(-1)!.content.some((b) => b.type === 'tool_use')) this.messages = this.messages.slice(0, -1)
      if (!this.messages.length) this.seen = ''
    } finally {
      this.working = false
      this.now = ''
      this.abort = undefined
      s.changed()
    }
    return answered
  }
  private async turn(signal: AbortSignal): Promise<{ content: Block[]; stop: string }> {
    const response = await fetch('/api/coder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forma': 'studio' },
      body: JSON.stringify({ model: this.model, kind: this.s.kind, effort: this.effort, messages: this.joined() }),
      signal,
    })
    if (response.status === 401) throw Error('Your session ended. Sign in again, then retry.')
    if (!response.ok || !response.body) throw Error('This server can’t reach Claude. Try again in a moment.')
    const reader = response.body.getReader(),
      decoder = new TextDecoder()
    let rest = '',
      code = '',
      tool = '',
      note = '',
      shown = 0
    const before = this.s.source
    let done: { content: Block[]; stop: string } | undefined
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      rest += decoder.decode(part.value, { stream: true })
      const rows = rest.split('\n')
      rest = rows.pop()!
      for (const row of rows) {
        if (!row) continue
        const v = JSON.parse(row)
        if (v.usage) {
          this.usage = home.assistantUsage = v.usage
          this.s.changed()
        }
        if (v.error) {
          this.s.write(before)
          throw Error(v.error)
        }
        if (v.tool) {
          tool = v.tool
          code = ''
          if (note.trim()) this.say('step', note.trim())
          note = ''
          this.doing({ write_code: 'Writing', edit_code: 'Improving the code', listen: 'Listening', look: 'Looking', search_library: 'Searching the library', read_code: 'Reading' }[tool] || 'Working')
        } else if (v.note) note += v.note
        else if (v.code && tool === 'write_code') {
          code += v.code
          // Show the code as it is written, a few times a second.
          if (performance.now() - shown > 120) {
            shown = performance.now()
            const text = partial(code)
            if (text) this.s.write(text)
          }
        } else if (v.text) this.doing('Answering')
        else if (v.done) done = v.done
      }
    }
    // The finished code comes with the tool call. Until it runs, the editor has what was there.
    if (tool === 'write_code') this.s.write(before)
    if (!done) throw Error('The connection was cut off. Try again.')
    return done
  }
  /** Neighbouring messages from one side read as one. Kept apart here, joined only when sent. */
  private joined() {
    const out: Message[] = []
    for (const m of this.messages) {
      const last = out.at(-1)
      if (last?.role === m.role) out[out.length - 1] = { role: m.role, content: [...last.content, ...m.content] }
      else out.push(m)
    }
    return out
  }
  private async use(call: Block, signal: AbortSignal): Promise<Block> {
    const { s } = this
    const input = call.input as Record<string, any>
    const reply = (content: string | Block[], bad = false) => ({ type: 'tool_result', tool_use_id: call.id, content, ...(bad ? { is_error: true } : {}) })
    try {
      if ('INVALID_JSON' in input) return reply(JSON.stringify(input).slice(0, 4000), true)
      switch (call.name) {
        case 'write_code':
          if (typeof input.code !== 'string' || !input.code.trim()) return reply('Give the complete code in code.', true)
          s.write(input.code)
          return reply(...(await this.run()))
        case 'edit_code': {
          if (!Array.isArray(input.edits) || !input.edits.length) return reply('Give at least one edit.', true)
          s.write(editCode(s.source, input.edits as { old: string; new: string }[]))
          return reply(...(await this.run()))
        }
        case 'read_code': {
          const rows = s.source.split('\n'),
            from = Math.max(1, Number(input.from) || 1)
          const to = Math.min(rows.length, Number(input.to) || rows.length)
          const text = rows.slice(from - 1, to).map((l, i) => from + i + '  ' + l).join('\n')
          return reply(text.length > 60000 ? text.slice(0, 60000) + '\n… ask for fewer lines to see the rest.' : text || 'There is nothing there.')
        }
        case 'look': {
          if (!s.draft || !this.look) return reply('Run some code first.', true)
          return reply(await this.picture(s.draft, input))
        }
        case 'listen': {
          const p = s.draft?.result.project
          if (!p || isDoc(p)) return reply('Run some code first.', true)
          const { measure } = await import('./check')
          return reply((await measure(p, signal)) || 'The song is silent.')
        }
        case 'search_library': {
          const { searchLibrary } = await import('../sdk/library')
          const { getSounds } = await import('../soundSources')
          const kind = (input.kind || 'all') as Kind
          const bank = ['sample', 'audioLoop', 'all'].includes(kind) ? await getSounds() : undefined
          const found = searchLibrary(kind, String(input.query || '').slice(0, 150), 0, bank)
          return reply(JSON.stringify({ total: found.total, items: found.items }).slice(0, 20000))
        }
      }
      return reply('There is no tool called ' + call.name + '.', true)
    } catch (e) {
      signal.throwIfAborted()
      return reply(e instanceof Error ? e.message : 'That didn’t work.', true)
    } finally {
      this.seen = s.source
    }
  }
  private async picture(draft: Draft, area: Area): Promise<Block[]> {
    const { data, label } = await this.look!(draft, area)
    return [
      { type: 'text', text: label },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
    ]
  }
  /** Run what is in the editor, and tell Claude how it went. */
  private async run(): Promise<[string | Block[], boolean]> {
    const { s } = this
    this.doing('Running the code')
    const draft = await s.run()
    if (!draft) {
      const text = s.trouble.map((t) => (t.line ? 'Line ' + t.line + ': ' : '') + t.message).join('\n')
      return ['It didn’t run, so nothing changed.\n' + (text || 'It was interrupted.'), true]
    }
    const text = report(draft.result)
    if (!this.look) return [text, false]
    this.doing('Looking at the result')
    return [[{ type: 'text', text }, ...(await this.picture(draft, {}))], false]
  }
}

/** The code so far, out of JSON that is still arriving. */
export function partial(json: string) {
  const start = /"code"\s*:\s*"/.exec(json)
  if (!start) return ''
  let text = json.slice(start.index + start[0].length)
  // Stop at the closing quote, or before an escape that is only half here.
  const end = /^(?:[^"\\]|\\(?:u[0-9a-fA-F]{4}|[^u]))*/.exec(text)
  text = end ? end[0] : ''
  try {
    return JSON.parse('"' + text + '"') as string
  } catch {
    return ''
  }
}
