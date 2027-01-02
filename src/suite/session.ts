import { readingTime } from '../explain'
import { useSyncExternalStore } from 'react'
import { Presence } from './Presence'
import { home, localKey } from '../home'
import { readPrefs } from '../keymap'
import { mergeDoc } from './merge'
import { type Doc, type Item, type Kind, clamp, filesOf, nano, projectURL, errorText } from './model'
import { embedFonts } from './fonts'
import { Files, AccessLost, load, save, automaticVersion } from './storage'
import { holdOpen } from '../backup/local'

export type Edit = Doc | ((d: Doc) => Doc)
type History = { doc: Doc; label: string }
type ToolHistory = { label: string; undo?: () => void; redo?: () => void }
type State = {
  doc: Doc
  selection: string[]
  revision: number
  status: string
  error: string
  people: string[]
  undo: string
  redo: string
  busy: string
  message: string
  connection: 'solo' | 'live' | 'offline'
}
export class Session {
  private state: State
  private subscribers = new Set<() => void>()
  private past: History[] = []
  private future: History[] = []
  private tool?: ToolHistory
  private group = ''
  private modified = 0
  private saved: Doc
  private timer = 0
  private checkpointTimer = 0
  private toast = 0
  private running?: Promise<void>
  private closed = false
  private watch = false
  private channel?: BroadcastChannel
  private socket?: WebSocket
  private retry = 0
  private pendingRead = false
  private pull?: Promise<void>
  private restart = 0
  private busyCount = 0
  private lost = false
  protected pendingEdit = 0
  private waiting?: number
  private before?: { future: History[]; saved: Doc }
  readonly presence = new Presence((data) => {
    if (this.socket?.readyState === WebSocket.OPEN && this.socket.bufferedAmount < 16384)
      this.socket.send(data)
  })
  readonly files: Files
  readonly id: string
  readonly kind: Kind
  constructor(
    doc: Doc,
    files: Files = new Files(nano()),
    revision = 0,
    readonly folder = 0,
  ) {
    this.id = files.id
    this.files = files
    this.saved = doc
    this.kind = doc.kind
    this.state = {
      doc,
      revision,
      selection: [],
      status: revision ? 'Saved' : 'Unsaved',
      error: '',
      people: [],
      undo: '',
      redo: '',
      busy: '',
      message: '',
      connection: 'solo',
    }
    window.addEventListener('beforeunload', this.guard)
    window.addEventListener('pageshow', this.reloadOnRestore)
    document.addEventListener('visibilitychange', this.changed)
    if (revision) this.listen()
  }
  static async open(id: string, kind: Kind) {
    // Held before reading, so that a backup can't replace it in between.
    const hold = home.hosted ? undefined : await holdOpen(id)
    try {
      const value = await load(id)
      if (!value.doc || value.doc.kind !== kind) throw Error('This link points to a different type of project.')
      return new Session(value.doc, new Files(id), value.revision)
    } finally {
      // The session takes its own hold as it starts.
      setTimeout(() => hold?.(), 1000)
    }
  }
  private hold?: Promise<() => void>
  get doc() {
    return this.state.doc
  }
  get ids() {
    return this.state.selection
  }
  get selected() {
    const id = this.ids.at(-1)
    return this.doc.items.find((x) => x.id === id)
  }
  get editable() {
    return !this.lost && !this.closed
  }
  get dirty() {
    return this.doc !== this.saved
  }
  get revision() {
    return this.state.revision
  }
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.subscribers.add(fn)
    return () => {
      this.subscribers.delete(fn)
    }
  }
  private set(part: Partial<State>) {
    if (this.closed) return
    const next = {
      ...this.state,
      ...part,
      undo: this.tool?.undo ? this.tool.label : this.past.at(-1)?.label || '',
      redo: this.tool?.redo ? this.tool.label : this.future.at(-1)?.label || '',
    }
    if (part.doc) next.selection = next.selection.filter((id) => part.doc!.items.some((x) => x.id === id))
    this.state = next
    this.subscribers.forEach((fn) => fn())
  }
  tell = (message: string) => {
    this.set({ message })
    clearTimeout(this.toast)
    this.toast = window.setTimeout(() => this.set({ message: '' }), readingTime(message))
  }
  setBusy = (busy: string) => this.set({ busy })
  async task<T>(label: string, fn: () => Promise<T>) {
    this.busyCount++
    this.set({ busy: label })
    try {
      return await fn()
    } catch (e) {
      this.tell(errorText(e))
      return undefined
    } finally {
      if (!--this.busyCount) this.set({ busy: '' })
    }
  }
  select = (selection: string[] | string) =>
    this.set({ selection: Array.isArray(selection) ? selection : selection ? [selection] : [] })
  selectOne = (id: string, extend = false) =>
    this.select(
      extend ? (this.ids.includes(id) ? this.ids.filter((k) => k !== id) : [...this.ids, id]) : [id],
    )
  edit = (next: Edit, label = 'Edit', group = '') => {
    let doc = typeof next === 'function' ? next(this.doc) : next
    if (doc === this.doc || this.lost || this.closed) return
    doc = embedFonts(doc, this.files, this.doc)
    if (doc.kind !== this.kind) throw Error('Choose a project for this editor.')
    const now = performance.now()
    // A compound edit (such as a transfer or an entire brush stroke) undoes as a single change.
    if (this.pendingEdit) group = '@compound'
    if (!group || group !== this.group || (!this.pendingEdit && now - this.modified > 750)) {
      this.past.push({ doc: this.doc, label })
      if (this.past.length > 80) this.past.shift()
    }
    this.modified = now
    this.group = group
    this.future = []
    this.set({ doc, status: 'Saving…', error: '' })
    this.schedule()
  }
  get editing() {
    return this.pendingEdit > 0
  }
  /**
   * Bring in a newer render of a linked project. Not an edit to undo: the steps
   * before and after it get the new render too, so undo never brings back an old one.
   */
  relink = (change: (d: Doc) => Doc) => {
    if (!this.editable || this.pendingEdit) throw Error('Finish the current edit first.')
    const doc = change(this.doc)
    if (doc === this.doc) return
    const follow = (entry: History) => {
      try {
        return { ...entry, doc: change(entry.doc) }
      } catch {
        return entry
      }
    }
    this.past = this.past.map(follow)
    this.future = this.future.map(follow)
    this.set({ doc, status: 'Saving…' })
    this.schedule()
  }
  /** Carry a font that arrived after the text using it. Not an edit to undo. */
  carryFonts = () => {
    if (!this.editable) return
    const doc = embedFonts(this.doc, this.files)
    if (doc === this.doc) return
    this.set({ doc, status: 'Saving…' })
    this.schedule()
  }
  patch = (id: string, patch: Partial<Item>, label = 'Edit layer', group = '') => {
    const target = this.doc.items.find((x) => x.id === id)
    if (!target) return
    this.edit(
      { ...this.doc, items: this.doc.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) },
      label,
      group,
    )
  }
  update = (patch: Partial<Doc>, label = 'Edit project', group = '') =>
    this.edit({ ...this.doc, ...patch }, label, group)
  begin = () => {
    if (!this.pendingEdit++) this.before = { future: this.future, saved: this.saved }
    this.group = ''
  }
  end = () => {
    this.pendingEdit = Math.max(0, this.pendingEdit - 1)
    this.group = ''
    if (this.dirty) this.schedule()
    this.drain()
  }
  /** Take back what this gesture did, as if it never happened. */
  abandon = () => {
    if (!this.pendingEdit || this.group !== '@compound') return
    const entry = this.past.pop()
    this.group = ''
    // What could be redone before still can, unless someone else's edit arrived.
    if (this.before?.saved === this.saved) this.future = this.before.future
    if (entry) this.set({ doc: embedFonts(entry.doc, this.files) })
  }
  private step(from: History[], to: History[], action: string) {
    const entry = from.pop()
    if (!entry) return
    to.push({ doc: this.doc, label: entry.label })
    this.group = ''
    this.set({ doc: embedFonts(entry.doc, this.files), status: 'Saving…', error: '' })
    this.tell(action + ' · ' + entry.label)
    this.schedule()
  }
  /** Route buttons, shortcuts and taps through temporary tool steps without saving them in the project. */
  toolHistory(history: ToolHistory) {
    this.tool = history
    this.set({})
    return () => {
      if (this.tool !== history) return
      this.tool = undefined
      this.set({})
    }
  }
  undo = () => (this.tool?.undo ? this.tool.undo() : this.step(this.past, this.future, 'Undo'))
  redo = () => (this.tool?.redo ? this.tool.redo() : this.step(this.future, this.past, 'Redo'))
  private guard = (e: BeforeUnloadEvent) => {
    if (this.dirty || this.running || this.busyCount) {
      e.preventDefault()
      e.returnValue = true
    }
  }
  private reloadOnRestore = (e: PageTransitionEvent) => {
    if (e.persisted && home.hosted) location.reload()
  }
  private changed = () => {
    if (document.hidden && this.dirty) void this.flush().catch(() => {})
    else if (!document.hidden && this.revision) this.requestPull()
  }
  protected schedule() {
    clearTimeout(this.timer)
    if (this.pendingEdit) return
    // Wait for a pause, but quick strokes one after another must not put off saving forever.
    const now = performance.now()
    this.waiting ??= now
    const wait = clamp(this.waiting + 8000 - now, 0, 430)
    this.timer = window.setTimeout(() => void this.flush().catch(() => {}), wait)
  }
  private rebase(remote: Doc, revision: number) {
    if (revision <= this.revision) return
    const old = this.saved
    const rebase = (doc: Doc) => (doc === old ? remote : mergeDoc(old, doc, remote))
    this.past = this.past.map((e) => ({ ...e, doc: rebase(e.doc) }))
    this.future = this.future.map((e) => ({ ...e, doc: rebase(e.doc) }))
    const doc = rebase(this.doc)
    this.saved = remote
    this.set({ doc, revision, status: doc === remote ? 'Saved' : 'Saving…' })
  }
  private fail(e: unknown) {
    if (e instanceof AccessLost) {
      this.lost = true
      this.dispose()
      location.replace('/?access-ended')
      return
    }
    this.set({ status: 'Save failed', error: errorText(e) })
  }
  private async commit() {
    let attempts = 0
    while ((!this.revision || this.dirty) && !this.closed) {
      if (++attempts > 24) throw Error('Busy project. Try saving again.')
      const doc = this.doc
      this.set({ status: 'Saving…', error: '' })
      await this.files.persist(filesOf(doc), (n) =>
        this.set({ status: 'Uploading ' + Math.round(n * 100) + '%' }),
      )
      const r = await save(this.id, this.revision, doc, this.folder, this.files.imports(filesOf(doc)))
      if (this.closed) return
      if (r.conflict && r.doc) {
        this.rebase(r.doc, r.revision)
        continue
      }
      this.files.attached(filesOf(doc))
      if (!this.revision) {
        window.history.replaceState(null, '', projectURL(this.kind, this.id))
      }
      this.saved = doc
      this.set({ revision: r.revision, status: 'Saved', error: '' })
      this.listen()
      this.channel?.postMessage('saved')
    }
    if (!this.closed) this.set({ status: 'Saved' })
  }
  // For a session whose document lives inside another one.
  protected settle() {
    this.saved = this.doc
  }
  protected adopt(doc: Doc) {
    this.saved = doc
    this.past = []
    this.future = []
    this.group = ''
    this.set({ doc })
  }
  protected report(status: string, error: string) {
    if (status !== this.state.status || error !== this.state.error) this.set({ status, error })
  }
  flush: () => Promise<void> = async () => {
    clearTimeout(this.timer)
    this.waiting = undefined
    if (this.closed || this.lost) throw Error('This project is no longer open here. Reload the page and try again.')
    if (!this.running) {
      this.running = (async () => {
        if (this.pull) await this.pull
        await this.commit()
      })()
        .catch((e) => {
          this.fail(e)
          throw e
        })
        .finally(() => {
          this.running = undefined
          this.drain()
        })
    }
    await this.running
    if (this.dirty) await this.flush()
  }
  // Restore against the exact version the user saw. Unlike ordinary editing,
  // a conflicting restore must never rebase and retry the older values.
  async restore(expected: Doc, next: Doc, label: string) {
    if (next.kind !== this.kind) throw Error('Choose a version for this editor.')
    await this.flush()
    const changed = () => Error('The project changed. Compare the latest edits before restoring.')
    if (
      this.closed ||
      this.lost ||
      this.doc !== expected ||
      this.dirty ||
      this.pull ||
      this.running ||
      this.pendingEdit
    )
      throw changed()
    const revision = this.revision
    const operation = async () => {
      // All sources already belong to this saved project. A restore never
      // uploads unrelated bytes or requires an intermediate project edit.
      const result = await save(this.id, revision, next, this.folder, this.files.imports(filesOf(next)))
      if (this.closed || this.lost) throw Error('This project is no longer open here. Reload the page and try again.')
      if (result.conflict) {
        if (result.doc) this.rebase(result.doc, result.revision)
        throw changed()
      }
      // The modal stays locked. If an earlier async command still finished
      // while waiting, keep that newer draft intact, including rows absent
      // from the checkpoint. Its normal save supersedes this restore.
      const superseded = this.doc !== expected
      if (!superseded) this.edit(next, label)
      this.saved = next
      this.set({ revision: result.revision, status: this.dirty ? 'Saving…' : 'Saved', error: '' })
      this.channel?.postMessage('saved')
      if (superseded) throw changed()
    }
    this.running = operation()
      .catch((e) => {
        if (e instanceof AccessLost) this.fail(e)
        throw e
      })
      .finally(() => {
        this.running = undefined
        this.drain()
        if (!this.closed && this.dirty) this.schedule()
      })
    await this.running
  }
  async leave(url: string) {
    if (this.lost || this.closed) return
    try {
      if (this.dirty || this.running) await this.flush()
      location.assign(url)
    } catch {
      this.tell('Your changes haven’t saved yet. Try Save, or use Download project before you leave.')
    }
  }
  private requestPull = () => {
    this.pendingRead = true
    this.drain()
  }
  private drain() {
    if (!this.pendingRead || this.closed || this.pull || this.running || this.pendingEdit || !this.revision)
      return
    this.pendingRead = false
    this.pull = load(this.id, this.revision)
      .then((result) => {
        if (result.doc && result.revision > this.revision) {
          if (this.pendingEdit) {
            this.pendingRead = true
            return
          }
          this.rebase(result.doc, result.revision)
        }
      })
      .catch((e) => {
        if (e instanceof AccessLost) this.fail(e)
        else this.set({ connection: 'offline' })
      })
      .finally(() => {
        this.pull = undefined
        this.drain()
      })
  }
  private listen() {
    if (this.closed || this.watch) return
    this.watch = true
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('forma-updates-' + this.id)
      this.channel.onmessage = this.requestPull
    }
    if (!home.hosted) {
      this.hold = holdOpen(this.id)
      let started = Date.now(),
        checkpointed = 0
      // An automatic version is optional. Its failure (for example quota)
      // must never abort a local autosave or replace a named checkpoint.
      this.checkpointTimer = window.setInterval(() => {
        if (this.closed || this.dirty || this.running || checkpointed === this.revision) return
        const interval = readPrefs('forma:preferences:v1:' + localKey()).checkpoint * 60000
        const now = Date.now()
        if (started > now || !interval) started = now
        if (!interval || now - started < interval) return
        started = now
        const revision = this.revision
        void automaticVersion(this.id, revision, interval)
          .then((saved) => {
            if (saved) checkpointed = revision
          })
          .catch(() => this.tell('An automatic version couldn’t be saved. This device may be low on space.'))
      }, 60000)
      return
    }
    const connect = () => {
      if (this.closed) return
      const socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/updates',
      )
      this.socket = socket
      socket.onopen = () => socket.send(this.id)
      socket.onmessage = (e) => {
        const update = JSON.parse(e.data)
        if (update.slot) {
          this.presence.receive(update)
          return
        }
        if (!Array.isArray(update.peers)) return
        this.presence.set(update.peers)
        this.set({ people: this.presence.snapshot().map((p) => p.name), connection: 'live' })
        this.retry = 0
        this.requestPull()
      }
      socket.onclose = (e) => {
        if (this.closed) return
        if (e.code === 4003) {
          this.fail(new AccessLost())
          return
        }
        this.presence.close()
        this.set({ connection: 'offline', people: [] })
        this.restart = window.setTimeout(connect, Math.min(12000, 600 * 2 ** this.retry++))
      }
    }
    connect()
  }
  dispose(files = true) {
    this.closed = true
    clearInterval(this.checkpointTimer)
    clearTimeout(this.timer)
    clearTimeout(this.toast)
    clearTimeout(this.restart)
    void this.hold?.then((release) => release())
    this.presence.close()
    this.socket?.close()
    this.channel?.close()
    if (files) this.files.dispose()
    window.removeEventListener('beforeunload', this.guard)
    window.removeEventListener('pageshow', this.reloadOnRestore)
    document.removeEventListener('visibilitychange', this.changed)
  }
}
export const useDoc = (s: Session) => useSyncExternalStore(s.subscribe, s.snapshot)
