import { useEffect, useRef, useState } from 'react'
import { type Item, type MaskWindow, nano, errorText } from '../suite/model'
import type { MatteFrame, ObjectMatte } from '../suite/objectMatte'
import { toSource } from '../suite/objects'
import { Vision } from '../vision/vision'
import { area } from '../vision/shapes'
import type { Reader } from './frames'
import {
  at as find,
  followObject,
  frameOf,
  gridOf,
  joined,
  moments,
  pathOf,
  promptFor,
  study,
} from './objectTrack'
import { sourceTime, timeOf } from './speed'

export const details = ['Quick', 'Smooth', 'Every frame'] as const
export type Detail = (typeof details)[number]
const seconds = { Quick: 0.4, Smooth: 0.2, 'Every frame': 0 }
type Size = { width: number; height: number }
type Options = {
  reader?: Reader
  i: Item
  mask?: MaskWindow
  /** Seconds into the clip. */
  at: number
  /** The size of the uncropped picture. */
  size: Size
  mattes: Map<string, ObjectMatte>
  matte?: ObjectMatte
  change: (patch: Partial<MaskWindow>) => void
  /** Show a frame while following, before it becomes an edit. */
  live: (patch: Partial<MaskWindow>, at: number, picture: HTMLCanvasElement) => void
  /** Following ended, by itself or because someone stopped it. */
  done: (patch: Partial<MaskWindow> | undefined, at: number) => void
  tell: (message: string) => void
}
export type Following = { step: number; total: number; left?: number }

export function useObject(o: Options) {
  const [opening, load] = useState<number>(),
    [busy, work] = useState(false),
    [take, setTake] = useState(false),
    [detail, setDetail] = useState<Detail>(),
    [sizes, offer] = useState<string[]>([]),
    [following, follow] = useState<Following>(),
    [card, tellCard] = useState<boolean>()
  const vision = useRef<Promise<Vision>>(undefined),
    look = useRef<{ at: number; id: number; light: Float32Array }>(undefined),
    run = useRef<AbortController>(undefined),
    life = useRef<AbortController>(undefined),
    latest = useRef(o)
  latest.current = o
  const video = o.i.type === 'video'
  const grid = gridOf(o.size.width, o.size.height)
  useEffect(
    () => () => {
      life.current?.abort()
      life.current = undefined
      run.current?.abort()
      void vision.current?.then((v) => v.close()).catch(() => {})
      vision.current = undefined
    },
    [],
  )
  function open() {
    if (!vision.current) {
      life.current ??= new AbortController()
      load(0)
      const next = Vision.open({ follow: video, progress: load, signal: life.current.signal })
      vision.current = next
      next
        .then((v) => tellCard(v.card))
        .catch(() => (vision.current = undefined))
        .finally(() => load(undefined))
    }
    return vision.current
  }
  /** The model as soon as an object is wanted, so the first click is quick. */
  function prepare() {
    open().catch((e) => {
      if (life.current) o.tell(errorText(e))
    })
  }
  const moment = () => (video ? o.reader!.footage(o.at) : (o.mask?.still ?? 0))
  async function pick(x: number, y: number, keep: boolean, corner?: [number, number]) {
    if (busy || following || !o.reader || !o.mask) return
    const { mask, matte, reader, size, i } = o
    work(true)
    o.tell('')
    try {
      const v = await open()
      let picks = mask.picks || []
      for await (const { picture, at } of reader.whole([moment()])) {
        if (look.current?.at !== at) {
          const { bitmap, light } = await study(picture, grid)
          if (look.current) await v.forget(look.current.id)
          look.current = { at, id: await v.look(bitmap), light }
        }
        const { id, light } = look.current
        const before = picks.find((p) => Math.abs(p.at - at) < 0.004)
        const known = find(matte, at)
        const inside = ([u, w]: [number, number]): [number, number] => [
          Math.min(1, Math.max(0, u)),
          Math.min(1, Math.max(0, w)),
        ]
        const [u, w] = inside(toSource(i, size, x, y))
        let next = before || { at, clicks: [] }
        if (corner) {
          const [p, q] = inside(toSource(i, size, ...corner))
          next = { at, clicks: [], box: [Math.min(u, p), Math.min(w, q), Math.max(u, p), Math.max(w, q)] }
        } else {
          // Clicks on an outline that was followed here correct it.
          const box = before?.box || (!before && known >= 0 ? matte!.boxes[known] : undefined)
          next = { at, clicks: [...next.clicks, { x: u, y: w, keep }].slice(-64), ...(box ? { box } : {}) }
        }
        if (!next.box && !next.clicks.some((c) => c.keep)) {
          o.tell('Click the object first. Then take away what doesn’t belong to it.')
          return
        }
        const answers = await v.pick(id, promptFor(next.clicks, corner ? undefined : next.box))
        const list = corner ? await v.pick(id, { clicks: [], box: next.box }) : answers
        if (!life.current) return
        const made = list
          .map((a) => ({ a, share: area(a.mask), frame: frameOf(a.mask, light, grid, at) }))
          .filter((q) => q.frame.box)
          .sort((p, q) => p.share - q.share)
        if (!made.length) {
          o.tell('There is no clear object there. Click somewhere else, or drag a box around it.')
          return
        }
        const ids = made.map(({ frame }) => {
          const id = nano()
          o.mattes.set(id, joined(matte, [frame], grid, reader.step))
          return id
        })
        const best = made.reduce((a, q, k) => (q.a.score > made[a].a.score ? k : a), 0)
        picks = [...picks.filter((p) => p !== before), next].sort((a, b) => a.at - b.at).slice(-64)
        offer(ids.length > 1 ? ids : [])
        choose(ids[best], { picks })
        if (known >= 0 && video && matte!.times.length > 1)
          o.tell('Corrected here. Follow again from this frame to carry it on.')
      }
    } catch (e) {
      if (life.current) o.tell(errorText(e))
    } finally {
      work(false)
    }
  }
  function choose(id: string, patch: Partial<MaskWindow> = {}) {
    const keys = pathOf(o.i, o.mattes.get(id)!)
    o.change({ ...patch, matte: id, ...(keys.length ? { keys } : {}) })
  }
  const speed: Detail = detail || (card ? 'Every frame' : 'Smooth')
  async function trace(directions: (1 | -1)[]) {
    const { reader, mask, matte, i } = o
    if (!reader || !mask || !matte || !video || following) return
    const start = moment()
    const [here] = matte.around(start)
    const from = matte.times[here]
    if (Math.abs(from - start) > Math.max(0.05, reader.step * 1.5) || !matte.boxes[here]) {
      o.tell('Click the object on this frame first.')
      return
    }
    const own = reader.step || 1 / 30
    const gap = Math.max(1, Math.round(seconds[speed] / own)) * own
    const ends = [sourceTime(i, i.start), reader.footage(i.duration)]
    const plans = directions
      .map((d) => moments(from, d > 0 ? Math.max(from, ends[1]) : Math.min(from, ends[0]), gap))
      .filter((t) => t.length)
    const total = plans.reduce((n, p) => n + p.length, 0)
    if (!total) return o.tell('The clip has no more frames in that direction.')
    const control = (run.current = new AbortController())
    follow({ step: 0, total })
    o.tell('')
    offer([])
    let now = matte,
      n = 0,
      local = o.at,
      seen = 0
    const patch = (): Partial<MaskWindow> => {
      const id = nano()
      o.mattes.set(id, now)
      const keys = pathOf(i, now)
      return { matte: id, ...(keys.length ? { keys } : {}) }
    }
    let failure = ''
    try {
      const v = await open()
      const began = performance.now()
      const anchor = matte.frames[here]
      for (const times of plans) {
        const rows: MatteFrame[] = [anchor]
        const steps = followObject(v, reader, matte, mask.picks || [], from, times, control.signal)
        for await (const { frame, view } of steps) {
          if (control.signal.aborted) break
          rows.push(frame)
          n++
          if (frame.box) seen++
          const last = n === total || frame.at === times.at(-1)
          if (gap > 0.1 || n % 3 === 0 || last) {
            now = joined(matte === now ? matte : now, rows, grid, reader.step)
            local = Math.min(i.duration, Math.max(0, timeOf(i, frame.at) - i.start))
            const next = patch()
            latest.current.live(next, local, view)
            // Only the newest is ever used again.
            o.mattes.delete(next.matte!)
            o.mattes.set(next.matte!, now)
          }
          const spent = (performance.now() - began) / 1000
          follow({ step: n, total, left: n > 2 ? (spent / n) * (total - n) : undefined })
        }
        now = joined(now, rows, grid, reader.step)
        if (control.signal.aborted) break
      }
    } catch (e) {
      if (!control.signal.aborted) failure = errorText(e)
    }
    if (!life.current) return
    run.current = undefined
    follow(undefined)
    latest.current.done(n ? patch() : undefined, local)
    latest.current.tell(
      failure ||
        (control.signal.aborted
          ? 'Stopped. What was followed so far is kept.'
          : seen < n
            ? 'Followed. The object was out of sight on some frames, so nothing is masked there. Play it through to check.'
            : 'Followed through the clip. Play it through to check, and click to correct a frame.'),
    )
  }
  return {
    opening,
    busy,
    following,
    take,
    setTake,
    card,
    detail: speed,
    setDetail,
    sizes: o.mask?.matte && sizes.includes(o.mask.matte) ? sizes : [],
    prepare,
    pick,
    choose,
    trace,
    stop: () => run.current?.abort(),
    clear() {
      offer([])
      o.change({ matte: undefined, picks: undefined })
    },
  }
}
export type ObjectTool = ReturnType<typeof useObject>
