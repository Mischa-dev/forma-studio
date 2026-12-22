import { clamp, uid, type Note } from './model'

// Step recording: each note or chord lands at the playhead, which then moves on
// by the grid. The transport stays stopped, so there is no timing to keep.
export type StepHost = {
  /** The playhead in beats from the start of the region. */
  position: () => number
  seek: (beat: number) => void
  step: () => number
  /** Make the region reach this beat. False when something is in the way. */
  room: (end: number, group: string) => boolean
  edit: (change: (notes: Note[]) => Note[], group: string) => boolean
}
type Entry = { at: number; length: number; ids: string[]; group: string }
const tidy = (beat: number) => Math.round(beat * 1e6) / 1e6

export class StepInput {
  private held = new Set<number>()
  private entry?: Entry
  private past: Entry[] = []
  constructor(private host: StepHost) {}

  press(pitch: number, velocity: number) {
    const { host } = this
    if (!this.entry) {
      const at = Math.max(0, tidy(host.position())),
        length = host.step(),
        group = 'step:' + uid()
      if (!host.room(at + length, group)) return
      this.entry = { at, length, ids: [], group }
    }
    const { at, length, ids, group } = this.entry
    const note: Note = {
      id: uid(),
      pitch,
      start: at,
      duration: length,
      velocity: clamp(velocity, 1 / 127, 1),
    }
    // Playing a note that is already here replaces it.
    const same = (n: Note) => n.pitch === pitch && Math.abs(n.start - at) < 1e-4
    if (!host.edit((notes) => [...notes.filter((n) => !same(n)), note], group)) {
      if (!this.held.size) this.entry = undefined
      return
    }
    ids.push(note.id)
    this.held.add(pitch)
  }
  release(pitch: number) {
    if (!this.held.delete(pitch) || this.held.size || !this.entry) return
    const done = this.entry
    this.entry = undefined
    this.past.push(done)
    this.host.seek(tidy(done.at + done.length))
  }
  /** A rest, or a longer note while one is held. */
  forward() {
    const { host, entry } = this
    if (!entry) {
      const next = tidy(host.position() + host.step())
      if (host.room(next, 'step:' + uid())) host.seek(next)
      return
    }
    const length = entry.length + host.step()
    if (!host.room(entry.at + length, entry.group)) return
    const ids = new Set(entry.ids)
    if (host.edit((notes) => notes.map((n) => (ids.has(n.id) ? { ...n, duration: length } : n)), entry.group))
      entry.length = length
  }
  back() {
    if (!this.entry) this.host.seek(Math.max(0, tidy(this.host.position() - this.host.step())))
  }
  /** Take back the last note or chord. */
  erase() {
    if (this.entry) return
    const last = this.past.pop()
    if (!last) return this.back()
    const ids = new Set(last.ids)
    this.host.edit((notes) => notes.filter((n) => !ids.has(n.id)), 'step:' + uid())
    this.host.seek(last.at)
  }
}
