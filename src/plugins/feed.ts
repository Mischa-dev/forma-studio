import {
  askForSound,
  mostFrames,
  noteOff,
  readSound,
  type MidiEvent,
  type Moment,
  type SoundRequest,
} from './wire'

// Keeps one plugin a little ahead of the speakers. The plugin has no clock of
// its own: each request names a stretch of the audio clock, and the notes and
// song position inside it. That makes playback exact however the reply is
// delayed, as long as it arrives before its time comes.

/** From this frame on, the song is at `beat` and moves at `bpm`. */
export type Mark = { at: number } & Moment
export type Timed = MidiEvent & {
  /** Which take of the song this belongs to, so it can be withdrawn. Live notes have none. */
  take?: number
}
export type Piece = { at: number; left: Float32Array; right: Float32Array }

const still: Moment = { bpm: 120, beat: 0, beats: 4, unit: 4, playing: false }
export class Feed {
  private next = 0
  private serial = 0
  private epoch = 0
  private waiting = new Map<number, { at: number; frames: number; epoch: number }>()
  private queued = 0
  private events: Timed[] = []
  private marks: Mark[] = []
  private down = new Map<number, number>()
  private restart = false
  private quiet = 0
  private live = -Infinity
  private slack: number
  latency = 0
  /** Keep running with nothing to play, for a keyboard in the plugin's own window. */
  awake = false
  /** Times sound came too late to be heard. */
  late = 0
  constructor(
    readonly rate: number,
    private ask: (data: ArrayBuffer) => void,
    private play: (piece: Piece) => void,
    private loud: () => void = () => {},
  ) {
    this.slack = Math.round(rate * 0.016)
  }
  private get playing() {
    return !!this.marks.at(-1)?.playing
  }
  /** How far ahead to stay: tight while someone plays by hand, roomy otherwise. */
  private ahead(now: number) {
    return this.playing && now - this.live > this.rate * 20
      ? Math.max(this.slack, Math.round(this.rate * 0.06))
      : this.slack
  }
  add(events: Timed[], now: number) {
    for (const e of events) {
      if (e.take === undefined) this.live = now
      // A note ends before the next one on the same key begins.
      let i = this.events.length
      const first = (e.bytes[0] & 0xf0) === 0x80
      while (i && (this.events[i - 1].at > e.at || (first && this.events[i - 1].at === e.at))) i--
      this.events.splice(i, 0, e)
    }
    this.tick(now)
  }
  /** The song's position from a frame onward. Replaces anything after it. */
  mark(marks: Mark[], now: number) {
    if (!marks.length) return
    this.marks = [...this.marks.filter((m) => m.at < marks[0].at), ...marks]
    this.tick(now)
  }
  /** Stop now: silence the plugin and forget everything that was coming. */
  cut(now: number) {
    this.epoch++
    this.events = []
    this.marks = []
    this.restart = true
    this.next = 0
    this.tick(now)
  }
  /** Take back what is still to come of one take, and let its notes go. */
  withdraw(take: number, now: number) {
    const never = new Map<number, number>()
    this.events = this.events.filter((e) => {
      if (e.take !== take) return true
      const [kind, pitch] = e.bytes,
        count = never.get(pitch) ?? 0
      if ((kind & 0xf0) === 0x90) never.set(pitch, count + 1)
      else if ((kind & 0xf0) === 0x80) {
        // Only a note that has begun needs its end.
        if (!count) return true
        never.set(pitch, count - 1)
      }
      return false
    })
    this.tick(now)
  }
  private resting(now: number, until: number) {
    return (
      !this.awake &&
      !this.restart &&
      !this.down.size &&
      now - this.quiet > this.rate * 2 &&
      !(this.events.length && this.events[0].at < until + this.latency)
    )
  }
  tick(now: number) {
    const target = now + this.ahead(now)
    if (this.resting(now, target)) {
      this.next = 0
      return
    }
    // After a rest or a stall, pick up slightly ahead of the speakers.
    if (this.next < now + this.slack / 2) this.next = Math.ceil(now + this.slack / 2)
    const step = this.playing ? 1024 : 256
    while (this.next < target) {
      // The app may be stuck. Don't pile up work for it.
      if (this.queued >= mostFrames * 2) return
      this.request(step)
    }
  }
  private request(frames: number) {
    // The plugin hands sound back `latency` frames after it hears of a note.
    const from = this.next + this.latency
    while (this.marks.length > 1 && this.marks[1].at <= from) this.marks.shift()
    // Start a new request where the song starts, loops or changes tempo.
    const turn = this.marks.find((m) => m.at > from)
    if (turn) frames = Math.min(frames, turn.at - from)
    const events: MidiEvent[] = []
    if (this.restart) for (const pitch of this.down.keys()) events.push({ at: 0, bytes: noteOff(pitch) })
    if (this.restart) this.down.clear()
    let used = 0
    for (; used < this.events.length && this.events[used].at < from + frames; used++) {
      const { at, bytes } = this.events[used]
      events.push({ at: Math.max(0, Math.round(at - from)), bytes })
      const kind = bytes[0] & 0xf0
      if (kind === 0x90) this.down.set(bytes[1], (this.down.get(bytes[1]) ?? 0) + 1)
      else if (kind === 0x80) {
        const held = (this.down.get(bytes[1]) ?? 0) - 1
        if (held > 0) {
          // The same key is still held by another part.
          this.down.set(bytes[1], held)
          events.pop()
        } else this.down.delete(bytes[1])
      }
    }
    this.events.splice(0, used)
    const mark = this.marks[0] && this.marks[0].at <= from ? this.marks[0] : undefined
    const moment = mark
      ? { ...mark, beat: mark.beat + (((from - mark.at) / this.rate) * mark.bpm) / 60 }
      : { ...still, ...(this.marks[0] && { bpm: this.marks[0].bpm }) }
    const serial = ++this.serial
    this.waiting.set(serial, { at: this.next, frames, epoch: this.epoch })
    this.queued += frames
    this.next += frames
    const request: SoundRequest = { ...moment, serial, frames, restart: this.restart, events }
    this.restart = false
    this.ask(askForSound(request))
  }
  receive(data: ArrayBuffer, now: number) {
    const sound = readSound(data)
    const due = sound && this.waiting.get(sound.serial)
    if (!sound || !due) return
    this.waiting.delete(sound.serial)
    this.queued -= due.frames
    if (sound.loud) {
      this.quiet = Math.max(now, due.at)
      this.loud()
    }
    if (due.epoch !== this.epoch) return
    if (due.at < now) {
      // Give the next ones more time, up to about a tenth of a second.
      this.late++
      this.slack = Math.min(Math.round(this.rate * 0.1), Math.round(this.slack * 1.4))
    }
    this.play({ at: due.at, left: sound.left, right: sound.right })
  }
}
