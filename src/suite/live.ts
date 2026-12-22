import { useEffect, useSyncExternalStore } from 'react'
import { home } from '../home'
import { errorText, type Doc, type Item, type Reference, type Source, type Workspace } from './model'
import { replaceMedia } from './replace'
import { load, retire, sweep } from './storage'
import { projects, type Available } from './projectFolders'
import { end } from '../video/timeline'
import type { Workbench } from './workbench'

// Live links. A picture linked into a video is a finished render, so it plays
// smoothly and still works when its source is gone. When the source is saved
// again, a fresh render takes its place on its own.

/** How long a source has to rest before it is worth rendering again. */
export const restFor = (ref: Pick<Reference, 'mode'>) =>
  ref.mode === 'mix' || ref.mode === 'movie' ? 15000 : 1200

const clashes = (d: Doc) => {
  const found = new Set<string>()
  const byLane = new Map<string, Item[]>()
  for (const i of d.items) if (i.lane) byLane.set(i.lane, [...(byLane.get(i.lane) || []), i])
  for (const row of byLane.values()) {
    row.sort((a, b) => a.start - b.start)
    row.forEach((i, n) => {
      const next = row[n + 1]
      if (next && end(i) > next.start + 0.001) found.add(i.id + next.id)
    })
  }
  return found
}
/** Put a new render where the old one was. Throws when the edit has no room for it. */
export function swapRender(d: Doc, id: string, next: Source): Doc {
  const old = d.sources.find((s) => s.id === id)
  if (!old) return d
  if (d.kind !== 'video' || !next.duration) return replaceMedia(d, old, next, true, undefined, true)
  const before = clashes(d)
  const fits = (doc: Doc) => [...clashes(doc)].every((key) => before.has(key))
  // Follow a new length, unless the longer clip would run into the next one.
  const grown = replaceMedia(d, old, next, true, undefined, true)
  return fits(grown) ? grown : replaceMedia(d, old, next, false, undefined, true)
}

/** Whether a project already shows this one, so that two live links would chase each other. */
export async function wouldLoop(target: string, from: Pick<Reference, 'id' | 'kind'>) {
  const seen = new Set<string>()
  const visit = async (id: string, kind: Workspace): Promise<boolean> => {
    if (id === target) return true
    if (kind === 'studio' || seen.has(id) || seen.size > 60) return false
    seen.add(id)
    const { doc } = await load(id).catch(() => ({ doc: undefined }))
    for (const { project } of doc?.sources || [])
      if (project && (await visit(project.id, project.kind))) return true
    return false
  }
  return visit(from.id, from.kind)
}
/** A link that follows its source, or a plain one when following would go in circles. */
export async function following(target: string, ref: Reference): Promise<Reference> {
  return { ...ref, live: !(await wouldLoop(target, ref)) }
}

const sameBytes = async (a: Blob, b: Blob) => {
  if (a.size !== b.size) return false
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map((v) => new Uint8Array(v))
  return x.every((v, n) => v === y[n])
}
type Note = { version: number; text: string }
export class LiveLinks {
  private notes = new Map<string, Note>()
  private seen = new Map<string, { version: number; at: number }>()
  private listeners = new Set<() => void>()
  private timer = 0
  private running = false
  private stopped = false
  private stop?: AbortController
  private channels = new Map<string, BroadcastChannel>()
  /** The project being rendered now. */
  updating = ''
  private stamp = 0
  constructor(private readonly w: Workbench) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.stamp
  private changed() {
    this.stamp++
    this.listeners.forEach((fn) => fn())
  }
  /** Why a linked file is still on its older version. */
  problem = (source: Source) => {
    const note = this.notes.get(source.id)
    return note?.text || ''
  }
  start() {
    this.stopped = false
    document.addEventListener('visibilitychange', this.soon)
    window.addEventListener('focus', this.soon)
    if (this.w.s.revision) void sweep(this.w.s.id, () => this.w.d).catch(() => {})
    this.soon()
    return () => {
      this.stopped = true
      this.stop?.abort()
      clearTimeout(this.timer)
      this.channels.forEach((c) => c.close())
      this.channels.clear()
      document.removeEventListener('visibilitychange', this.soon)
      window.removeEventListener('focus', this.soon)
    }
  }
  soon = () => this.plan(150)
  private plan(wait: number) {
    if (this.stopped) return
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.check(), wait)
  }
  private links = () => this.w.d.sources.filter((s) => s.project?.live)
  // Someone listening to a clip or in the middle of a drag keeps what they have.
  private busy = () => {
    const { s, tools, dialog, abort } = this.w
    return !!(
      !s.editable ||
      s.editing ||
      s.snapshot().busy ||
      abort ||
      tools?.playing?.() ||
      dialog === 'export' ||
      dialog === 'send' ||
      dialog === 'replace' ||
      dialog === 'versions'
    )
  }
  private listen() {
    if (home.hosted || typeof BroadcastChannel === 'undefined') return
    const ids = new Set(this.links().map((s) => s.project!.id))
    for (const [id, channel] of this.channels)
      if (!ids.has(id)) {
        channel.close()
        this.channels.delete(id)
      }
    for (const id of ids)
      if (!this.channels.has(id)) {
        const channel = new BroadcastChannel('forma-updates-' + id)
        channel.onmessage = () => this.plan(400)
        this.channels.set(id, channel)
      }
  }
  private async check() {
    if (this.stopped || this.running) return
    this.listen()
    const links = this.links()
    // Projects without live links never ask again until something changes.
    if (!links.length || document.hidden) return
    let wait = home.hosted ? 12000 : 4000
    this.running = true
    try {
      if (!this.busy()) {
        const list = new Map((await projects()).map((p) => [p.id, p]))
        for (const source of links) {
          const ref = source.project!,
            row = list.get(ref.id)
          if (!row || row.kind !== ref.kind || row.version === ref.version) continue
          if (this.notes.get(source.id)?.version === row.version) continue
          const seen = this.seen.get(ref.id)
          if (seen?.version !== row.version) this.seen.set(ref.id, { version: row.version, at: Date.now() })
          const rest = restFor(ref) + this.turn(source.id)
          // Work saved a while ago is settled. A clock that is off only costs one wait.
          const age = Math.max(Date.now() - row.updated, Date.now() - this.seen.get(ref.id)!.at)
          if (age < rest) {
            wait = Math.min(wait, rest - age + 50)
            continue
          }
          await this.update(source, row)
          if (this.stopped) return
        }
      }
    } catch {
      // The list couldn't be read. The copies still play, so just try again later.
    } finally {
      this.running = false
      this.plan(wait)
    }
  }
  // With several people here, let one of them render first.
  private turn(id: string) {
    const { people } = this.w.s.snapshot()
    return people.length ? (parseInt(id.slice(0, 2), 16) % 4) * 1500 + Math.random() * 3000 : 0
  }
  private async update(source: Source, row: Available) {
    const work = async () => {
      const { w } = this,
        ref = source.project!
      const control = (this.stop = new AbortController())
      this.updating = row.name
      this.changed()
      let fresh: Source | undefined
      try {
        const { renderReference } = await import('./links')
        const { file, project } = await renderReference(ref, control.signal, () => {})
        while (this.busy() && !control.signal.aborted) await new Promise((r) => setTimeout(r, 400))
        control.signal.throwIfAborted()
        // Rendering takes a while. Someone may have refreshed, unlinked or paused the link by now.
        const same = () => {
          const now = w.d.sources.find((s) => s.id === source.id)?.project
          return !!now?.live && now.version === ref.version
        }
        if (!same()) return
        if (await sameBytes(file, await w.media.files.blob(source))) {
          // Something changed that doesn't show, such as the project's name.
          w.s.relink((d) => ({
            ...d,
            sources: d.sources.map((s) => (s.id === source.id && s.project ? { ...s, project } : s)),
          }))
        } else {
          fresh = { ...(await w.media.add(file)), project }
          const next = fresh
          if (!same()) throw new DOMException('', 'AbortError')
          w.s.relink((d) => swapRender(d, source.id, next))
          fresh = undefined
          await retire(w.s.id, source.id)
          w.s.tell('Updated “' + row.name + '”')
        }
        this.notes.delete(source.id)
      } catch (e) {
        if (fresh) w.media.discard(fresh.id)
        if (control.signal.aborted || (e as Error).name === 'AbortError') return
        this.notes.set(source.id, { version: row.version, text: errorText(e) })
        w.s.tell('“' + row.name + '” has a newer version that doesn’t fit here yet. Open Project links to see why.')
      } finally {
        this.updating = ''
        this.changed()
      }
    }
    if (!navigator.locks) return work()
    // The same project open in two tabs needs only one of them to render.
    await navigator.locks.request('forma-live-' + this.w.s.id, { ifAvailable: true }, (lock) =>
      lock ? work() : undefined,
    )
  }
}
/** Keep the live links of an open project up to date. */
export function useLiveLinks(w: Workbench) {
  const live = w.root.live
  const count = w.d.sources.filter((s) => s.project?.live).length
  useEffect(() => (w.outer ? undefined : live.start()), [w, live])
  useEffect(() => {
    if (!w.outer) live.soon()
  }, [count])
  useSyncExternalStore(live.subscribe, live.snapshot)
  return live
}
