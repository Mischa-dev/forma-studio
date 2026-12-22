import type { Track } from '../model'
import type { TempoMap } from '../conductor'
import { sounding } from '../activity'
import type { Timed } from './feed'
import { bendEvents, songMarks } from './score'
import { sessionFor, type Session } from './session'
import { noteOff, noteOn, pitchBend } from './wire'

let takes = 0
/** Sends one of a track's note streams, the song's or the player's, to its plugin.
 * Exports print plugins beforehand, so there this does nothing. */
export class PluginOutput {
  readonly engine = 'plugin'
  private session?: Session
  private take?: number
  private ended = false
  private readonly rate: number
  constructor(
    private out: AudioNode,
    private t: Track,
    private sequence: boolean,
  ) {
    this.rate = out.context.sampleRate
    if ('startRendering' in out.context) return
    this.session = sessionFor(out.context, t)
    if (!sequence) return
    this.take = ++takes
    this.session.connect(out)
  }
  set(t: Track) {
    this.t = t
    // Both streams report the same track. One is enough.
    if (this.sequence && this.session) this.session.follows = t
  }
  private send(events: Timed[]) {
    this.session?.send({ to: this.session.key, events, at: this.out.context.currentTime * this.rate })
  }
  play(pitch: number, velocity: number, at: number, gate: number | undefined, _elapsed: number) {
    const { session, take, out } = this
    if (!session || this.ended) return () => {}
    void session.open()
    const from = Math.round(Math.max(out.context.currentTime, at) * this.rate)
    const events: Timed[] = [{ at: from, bytes: noteOn(pitch, velocity), take }]
    if (gate !== undefined)
      events.push({ at: from + Math.max(1, Math.round(gate * this.rate)), bytes: noteOff(pitch), take })
    sounding(out, at + (gate ?? 180) + 0.5)
    this.send(events)
    let released = gate !== undefined
    return () => {
      if (released) return
      released = true
      this.send([{ at: Math.round(out.context.currentTime * this.rate), bytes: noteOff(pitch), take }])
    }
  }
  /** Follow the song from here: its position, tempo and drawn pitch bends. */
  automate(beat: number, at: number, map: TempoMap, end: number) {
    const { session, take } = this
    if (!session) return
    session.send({ to: session.key, marks: songMarks(map, beat, at, end, this.rate) })
    const bends = bendEvents(this.t.curves?.bend, map, beat, at, end, this.rate)
    if (bends.length) this.send(bends.map((e) => ({ ...e, take })))
  }
  /** Move the pitch wheel by hand, in cents. */
  bend(cents: number) {
    this.send([{ at: 0, bytes: pitchBend(cents) }])
  }
  macroParam() {
    return undefined
  }
  manual() {}
  clear() {}
  prequeue() {}
  dispose() {
    this.ended = true
    const { session } = this
    if (!session) return
    if (!this.sequence) session.close()
    // The current stream stops at once. One that has been replaced only takes
    // back its own notes, because the plugin is already playing for the next.
    else if (session.through(this.out)) session.send({ to: session.key, cut: true })
    else session.send({ to: session.key, withdraw: this.take! })
  }
}
