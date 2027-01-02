// Plays footage faster or slower without moving its pitch. Short pieces of the
// sound are laid end to end at the new pace, each nudged by a few milliseconds
// so its wave lines up with the one before. It works forward through a clip a
// little at a time, so long films never need a second copy of their sound.

import type { Item } from '../suite/model'
import { holdsPitch, sourceEnd, sourceTime } from './speed'
import { end } from './timeline'

export type Sound = { channels: Float32Array[]; rate: number; /** Seconds into the footage where it begins. */ origin: number }

/** Seconds of footage it may read on each side of the moments a stretch of playback shows. */
export const reach = 0.1
/** Seconds of playback it may run ahead by. */
export const ahead = 0.06

export class HeldPitch {
  private readonly hop: number
  private readonly overlap: number
  private readonly fade: Float32Array
  private tail?: Float32Array[]
  /** Samples made so far, counted from the start of the clip. */
  at: number
  constructor(
    readonly rate: number,
    start: number,
    /** The moment of the footage shown a number of seconds into the clip. */
    private readonly moment: (seconds: number) => number,
  ) {
    this.at = start
    this.hop = Math.round(rate * 0.03)
    this.overlap = Math.round(this.hop / 2)
    this.fade = Float32Array.from({ length: this.overlap }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.overlap))
  }
  /** Where the next piece should start, in samples of this sound. */
  private place(sound: Sound, width: number, step: number) {
    const { hop, overlap, rate } = this
    const half = hop / 2 / rate
    const first = Math.max(0, Math.ceil((this.moment(0) - sound.origin) * sound.rate)),
      last = sound.channels[0].length - Math.ceil(width * step) - 2
    const fit = (n: number) => Math.max(0, Math.min(last, Math.max(first, n)))
    const before = this.tail
    // Start on the very sample that the footage before it ended on, so a change of speed doesn't click.
    if (!before) return fit(Math.round((this.moment(this.at / rate) - sound.origin) * sound.rate))
    // Line up the middle of the piece, so a fast clip is neither early nor late.
    const want = fit(Math.round((this.moment(this.at / rate + half) - half - sound.origin) * sound.rate))
    const search = Math.round(overlap * step)
    const count = sound.channels.length
    let best = want,
      top = -Infinity
    const score = (offset: number, skip: number) => {
      let dot = 0,
        power = 1e-9
      for (let i = 0; i < overlap; i += skip) {
        const k = offset + Math.round(i * step)
        let x = 0,
          y = 0
        for (let c = 0; c < count; c++) {
          x += sound.channels[c][k]
          y += before[c][i]
        }
        dot += x * y
        power += x * x + y * y
      }
      // On quiet or even sound, stay close to the right moment.
      const value = (2 * dot) / power - (0.045 * Math.abs(offset - want)) / (search + 1)
      if (value > top) {
        top = value
        best = offset
      }
    }
    score(want, 4)
    for (let n = fit(want - search); n <= fit(want + search); n += 4) score(n, 4)
    const near = best
    top = -Infinity
    for (let n = fit(near - 4); n <= fit(near + 4); n++) score(n, 1)
    return best
  }
  private read(data: Float32Array, from: number, step: number, width: number) {
    if (step === 1) {
      const out = new Float32Array(width)
      out.set(data.subarray(from, from + width))
      return out
    }
    return Float32Array.from({ length: width }, (_, i) => {
      const x = from + i * step,
        k = Math.floor(x),
        t = x - k
      const a = data[k - 1] || 0,
        b = data[k] || 0,
        c = data[k + 1] || 0,
        d = data[k + 2] || 0
      return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
    })
  }
  private piece(sound: Sound) {
    const { hop, overlap, fade, tail } = this
    const width = hop + overlap,
      step = sound.rate / this.rate
    const from = this.place(sound, width, step)
    const made = sound.channels.map((data, c) => {
      const out = this.read(data, from, step, width)
      if (tail) for (let i = 0; i < overlap; i++) out[i] = tail[c][i] + (out[i] - tail[c][i]) * fade[i]
      return out
    })
    this.tail = made.map((d) => d.slice(hop))
    this.at += hop
    return made.map((d) => d.subarray(0, hop))
  }
  /** Make whole pieces until at least this many samples of the clip are done. */
  until(end: number, sound: Sound) {
    const list: Float32Array[][] = []
    while (this.at < end) list.push(this.piece(sound))
    return sound.channels.map((_, c) => {
      const out = new Float32Array(list.length * this.hop)
      list.forEach((p, n) => out.set(p[c], n * this.hop))
      return out
    })
  }
}

/** Hands out any stretch of a clip, carrying on without a seam when it follows the last one. */
export class HeldClip {
  private stream?: HeldPitch
  private kept: Float32Array[] = []
  private from = 0
  constructor(
    readonly rate: number,
    private readonly moment: (seconds: number) => number,
  ) {}
  read(start: number, length: number, sound: Sound) {
    const end = start + length
    if (!this.stream || start < this.from || start > this.stream.at || this.kept.length !== sound.channels.length) {
      this.stream = new HeldPitch(this.rate, start, this.moment)
      this.from = start
      this.kept = sound.channels.map(() => new Float32Array(0))
    }
    const more = this.stream.until(end, sound)
    // A few seconds stay, because effects are warmed up with what came just before.
    const drop = Math.max(0, Math.min(start - this.from, this.kept[0].length - this.rate * 12))
    this.kept = this.kept.map((old, c) => {
      const next = new Float32Array(old.length - drop + more[c].length)
      next.set(old.subarray(drop))
      next.set(more[c], old.length - drop)
      return next
    })
    this.from += drop
    return this.kept.map((d) => d.slice(start - this.from, end - this.from))
  }
}

/**
 * End on the exact sample of the footage, for when the next clip carries on from there
 * at another speed. `left` counts the samples from the first one here to the clip's end.
 */
export function land(made: Float32Array[], rate: number, left: number, moment: number, sound: Sound) {
  const width = Math.round(rate * 0.015),
    step = sound.rate / rate
  for (let n = Math.max(0, left - width); n < Math.min(left, made[0].length); n++) {
    const x = (moment - sound.origin) * sound.rate - (left - n) * step,
      k = Math.floor(x),
      fade = 0.5 - 0.5 * Math.cos((Math.PI * (n - left + width + 1)) / width)
    made.forEach((d, c) => {
      const a = sound.channels[c][k] || 0,
        b = sound.channels[c][k + 1] || 0
      d[n] += (a + (b - a) * (x - k) - d[n]) * fade
    })
  }
}

const near = (a: number, b: number, by: number) => Math.abs(a - b) < by
const pace = (i: Item) => JSON.stringify([i.speed, i.ramp?.map((p) => [p.at, p.speed, p.ease])])
export type Flow = {
  /** The first of the clips that play on at one speed, cut but otherwise whole. They share one sound. */
  head: Item
  /** The next clip shows the following moment of the same footage, at another speed. */
  lands: boolean
}
/** How clips that keep their pitch join the ones around them. */
export function flows(items: Item[]) {
  const rows = new Map<string, Item[]>(),
    found = new Map<string, Flow>()
  for (const i of items)
    if (i.source && i.lane && !i.hidden && !i.muted) {
      const key = i.lane + ' ' + i.source
      rows.set(key, [...(rows.get(key) || []), i])
    }
  for (const row of rows.values()) {
    row.sort((a, b) => a.start - b.start)
    row.forEach((i, n) => {
      if (!holdsPitch(i)) return
      const last = row[n - 1],
        next = row[n + 1]
      const flow = last && found.get(last.id)
      const head = flow?.head
      const same =
        !!head && near(end(last), i.start, 1e-5) && pace(last) === pace(i) && near(sourceTime(head, i.start), i.offset, 0.001)
      found.set(i.id, {
        head: same ? head : i,
        lands: !!next && near(end(i), next.start, 1e-5) && near(sourceEnd(i), next.offset, 0.001) && !(holdsPitch(next) && pace(next) === pace(i)),
      })
    })
  }
  return found
}
/** The sound of a clip, or of several that play on from it. */
export const heldClip = (rate: number, head: Item) => new HeldClip(rate, (t) => sourceTime(head, head.start + t))
