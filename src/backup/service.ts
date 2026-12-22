import { useSyncExternalStore } from 'react'
import { errorText } from '../explain'
import { home } from '../home'
import { attach, type StoredMedia } from '../songMedia'
import type { Project } from '../model'
import { docSchema, filesOf, nano, type Doc, type Workspace } from '../suite/model'
import { Files, save } from '../suite/storage'
import { accountFiles, copyAccount, shareLists } from './account'
import { forgetRows, recall, remember, stored, thisDevice } from './device'
import { Cloned, Engine, FolderLost, type Device, type Report, type Waiting } from './engine'
import { markBackup } from './flag'
import { canBackUp, identify, openFolder, parts, pickFolder, settleIn, type Handle } from './folder'
import { savedEvent } from './local'
import { latest, type Media } from './model'

type Connection = { handle: Handle; id: string; name: string }
type Identity = { id: string; name: string }
type Copy = Report['copies'][number]
export type Status = {
  /** paused: the browser wants a click before it opens the folder again. */
  state: 'loading' | 'unsupported' | 'off' | 'paused' | 'working' | 'on' | 'failed'
  folder: string
  device: string
  doing: string
  /** The last time everything was in step. */
  at: number
  error: string
  open: Waiting[]
  arriving: string[]
  problems: string[]
  copies: Copy[]
}
let status: Status = {
  state: 'loading',
  folder: '',
  device: '',
  doing: '',
  at: 0,
  error: '',
  open: [],
  arriving: [],
  problems: [],
  copies: [],
}
const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('forma-backup')
function set(next: Partial<Status>, tell = false) {
  status = { ...status, ...next }
  listeners.forEach((fn) => fn())
  if (tell) channel?.postMessage({ user: home.user, status: next })
}
if (channel)
  channel.onmessage = ({ data }) => {
    if (data.user === home.user && status.state !== 'loading') set(data.status)
  }
export const useBackup = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => status,
  )

const guess = () => {
  const text = navigator.userAgent
  if (/Macintosh/.test(text)) return 'Mac'
  if (/Windows/.test(text)) return 'Windows PC'
  if (/CrOS/.test(text)) return 'Chromebook'
  return 'Computer'
}
async function identity(): Promise<Identity> {
  const known = await recall<Identity>('device')
  if (known) return known
  const made = { id: nano(), name: guess() }
  await remember('device', made)
  return made
}
export async function nameDevice(name: string) {
  const text = name.trim().slice(0, 40)
  if (!text) return
  await remember('device', { ...(await identity()), name: text })
  engine = undefined
  set({ device: text }, true)
}

let engine: Engine | undefined
let connected: Connection | undefined
async function allowed(c: Connection) {
  return (await c.handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted'
}
async function ready() {
  connected ??= await recall<Connection>('folder')
  if (!connected) throw new FolderLost('No backup folder is connected.')
  const id = await identify(connected.handle, connected.id)
  if (id !== connected.id) {
    // Another backup now lives here. What was known about the last one doesn't apply.
    if (!home.hosted) await forgetRows()
    connected = { ...connected, id }
    await remember('folder', connected)
    engine = undefined
  }
  if (!engine) {
    const me = await identity()
    const part = home.hosted ? 'account-' + home.user : 'devices'
    const device: Device = home.hosted
      ? { ...thisDevice(me.id, me.name), ...accountFiles }
      : thisDevice(me.id, me.name)
    engine = new Engine(openFolder(connected.handle, part), device, (doing) => set({ doing }))
  }
  return engine
}
/** One tab works at a time. The others hear about it. */
async function alone<T>(run: () => Promise<T>): Promise<T | undefined> {
  return navigator.locks.request('forma-backup-' + home.user, { ifAvailable: true }, (lock) => (lock ? run() : undefined))
}
const day = 86400000
async function round(only?: string) {
  let e = await ready()
  let report: Report
  try {
    report = home.hosted ? await copyAccount(e) : await e.round(only)
  } catch (error) {
    if (!(error instanceof Cloned)) throw error
    await remember('device', { ...(await identity()), id: nano() })
    engine = undefined
    e = await ready()
    report = await e.round(only)
  }
  if (!only) {
    const tidied = await recall<{ at: number; orphans: Record<string, number> }>('tidied')
    if (Date.now() - (tidied?.at ?? 0) > day)
      await remember('tidied', { at: Date.now(), orphans: await e.tidy(tidied?.orphans ?? {}) })
  }
  return report
}
async function note(report: Report, only?: string) {
  const { open, arriving, problems } = report
  let { copies } = status
  if (report.copies.length) {
    copies = [...((await recall<Copy[]>('copies')) ?? []), ...report.copies].slice(-20)
    await remember('copies', copies)
  }
  if (only) set({ copies, open: [...status.open.filter((w) => w.id !== only), ...open] }, true)
  else {
    const at = Date.now()
    await remember('at', at)
    set({ state: 'on', at, error: '', doing: '', open, arriving, problems, copies }, true)
  }
  if (report.received) window.dispatchEvent(new Event('forma:received'))
}

let again = false
let running: Promise<void> | undefined
/** Bring everything into step now. */
export function run(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    connected ??= await recall<Connection>('folder')
    if (!connected) return set({ state: 'off' })
    if (!(await allowed(connected))) return set({ state: 'paused' })
    await alone(async () => {
      set({ state: 'working', doing: '' })
      try {
        await note(await round())
      } catch (e) {
        set({ state: 'failed', error: errorText(e), doing: '' }, true)
      }
    })
    if (status.state === 'working') set({ state: 'on' })
  })()
    .catch((e) => set({ state: 'failed', error: errorText(e), doing: '' }))
    .finally(() => {
      running = undefined
      if (again) {
        again = false
        soon()
      }
    })
  return running
}

/** Get the newest copy of one project before an editor opens it. */
export async function before(id: string) {
  connected ??= await recall<Connection>('folder')
  if (home.hosted || !connected || !(await allowed(connected))) return
  // The editor can always open the copy that is here, so never hold it up for long.
  await Promise.race([
    alone(async () => note(await round(id), id)).catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ])
}

let timer = 0
let last = 0
const pause = 45000
function soon() {
  if (timer) return
  timer = window.setTimeout(
    () => {
      timer = 0
      last = Date.now()
      void run()
    },
    Math.max(4000, last + pause - Date.now()),
  )
}
let started = false
let watching = false
export async function start() {
  if (started) return
  started = true
  if (home.hosted) {
    const share = () => void shareLists().catch(() => {})
    share()
    document.addEventListener('visibilitychange', () => document.hidden && share())
  }
  if (!canBackUp()) return set({ state: 'unsupported' })
  try {
    const [at, copies, me] = await Promise.all([recall<number>('at'), recall<Copy[]>('copies'), identity()])
    connected = await recall<Connection>('folder')
    set({ at: at ?? 0, copies: copies ?? [], device: me.name, folder: connected?.name ?? '' })
  } catch (e) {
    return set({ state: 'failed', error: errorText(e) })
  }
  if (!connected) return set({ state: 'off' })
  last = Date.now()
  void run()
  watch()
}
function watch() {
  if (watching) return
  watching = true
  window.addEventListener(savedEvent, soon)
  document.addEventListener('visibilitychange', () => {
    // Leaving or coming back is when another device is likely to be involved.
    if (Date.now() - last < 5000) return soon()
    last = Date.now()
    void run()
  })
  setInterval(() => !document.hidden && void run(), home.hosted ? 10 * 60000 : 60000)
}

export async function connect() {
  let chosen: Handle
  try {
    chosen = await pickFolder()
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return
    throw e
  }
  const handle = await settleIn(chosen)
  const place = handle === chosen ? handle.name : chosen.name + ' › ' + handle.name
  const id = await identify(handle, nano())
  const old = await recall<Connection>('folder')
  if (old?.id !== id && !home.hosted) await forgetRows()
  connected = { handle, id, name: place }
  engine = undefined
  await remember('folder', connected)
  markBackup(true)
  set({ folder: place, state: 'working', error: '' })
  await run()
  watch()
}
/** Needs a click, so that the browser can ask. */
export async function resume() {
  connected ??= await recall<Connection>('folder')
  if (!connected) return
  if ((await connected.handle.requestPermission({ mode: 'readwrite' })) === 'granted') await run()
  else set({ state: 'paused' })
}
export async function disconnect() {
  // What was shared is remembered, so choosing the same folder again carries on.
  await remember('folder', undefined)
  connected = undefined
  engine = undefined
  markBackup(false)
  set({ state: 'off', folder: '', open: [], arriving: [], problems: [], error: '' }, true)
}
export async function dismissCopies() {
  await remember('copies', undefined)
  set({ copies: [] }, true)
}

// ---- Bringing work back ----

export type Kept = {
  label: string
  at: number
  content: string
  media: Media[]
  name: string
}
export type Restorable = {
  id: string
  part: string
  kind: Workspace
  name: string
  updated: number
  deleted?: number
  copies: Kept[]
}
/** Everything the folder holds, including what other devices and accounts put there. */
export async function restorable(): Promise<Restorable[]> {
  await ready()
  const out: Restorable[] = []
  for (const part of await parts(connected!.handle)) {
    const reader = new Engine(openFolder(connected!.handle, part, false), {} as Device)
    for (const [id, map] of await reader.look()) {
      const heads = [...map.values()]
      const newest = latest(heads).sort((a, b) => Number(!!a.deleted) - Number(!!b.deleted) || b.updated - a.updated)[0]
      const copies = new Map<string, Kept>()
      const add = (k: Kept) => {
        const old = copies.get(k.content)
        if (!old || (!old.label && k.label)) copies.set(k.content, { ...k, at: Math.max(k.at, old?.at ?? 0) })
      }
      for (const h of heads) {
        if (h.content) add({ label: '', at: h.updated, content: h.content, media: h.media, name: h.name })
        for (const v of h.versions) add({ label: v.title, at: v.created, content: v.content, media: v.media, name: h.name })
        for (const p of h.past) add({ label: '', at: p.updated, content: p.content, media: p.media, name: p.name })
      }
      if (copies.size)
        out.push({
          id,
          part,
          kind: newest.kind,
          name: newest.name,
          updated: newest.updated,
          deleted: newest.deleted,
          copies: [...copies.values()].sort((a, b) => b.at - a.at),
        })
    }
  }
  return out.sort((a, b) => (b.deleted ?? b.updated) - (a.deleted ?? a.updated))
}
/** Open an older copy as a new project. Nothing that exists is changed. */
export async function bringBack(from: Restorable, copy: Kept) {
  await ready()
  const reader = new Engine(openFolder(connected!.handle, from.part, false), {} as Device)
  const value = JSON.parse(await reader.text(copy.content)) as Doc & Project
  const name = copy.name.slice(0, 110) + ' (restored)'
  if (from.kind === 'studio') {
    const rows = new Map<string, StoredMedia | undefined>()
    for (const m of copy.media) {
      const file = await reader.fetch(m)
      rows.set(m.id, file && (await stored(m, file)))
    }
    const { saveSong } = await import('../suite/bundle')
    return saveSong({ ...(await attach(value, rows)), name }, 0)
  }
  const doc = docSchema.parse({ ...value, name })
  const target = new Files(nano())
  try {
    const media = new Map(copy.media.map((m) => [m.id, m]))
    // New names for the files, because the server never lets two people share one.
    const ids = new Map<string, string>()
    for (const src of filesOf(doc)) {
      const m = !src.builtin && media.get(src.id)
      const file = m && (await reader.fetch(m))
      if (!file) continue
      const id = home.hosted ? nano() : src.id
      ids.set(src.id, id)
      target.add({ ...src, id }, new Blob([file], { type: src.mime }))
    }
    const text = home.hosted
      ? JSON.stringify(doc).replace(/"([a-f0-9]{32})"/g, (whole, id) => (ids.has(id) ? '"' + ids.get(id) + '"' : whole))
      : JSON.stringify(doc)
    const next = docSchema.parse(JSON.parse(text))
    await target.persist(filesOf(next), () => {})
    await save(target.id, 0, next, 0)
    return target.id
  } finally {
    target.dispose()
  }
}
