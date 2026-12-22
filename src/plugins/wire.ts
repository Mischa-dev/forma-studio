// What Forma and its plugin helper say to each other about sound. The other
// side is helper/source/Player.cpp, and both have to change together.

export const helperPort = 47810
/** The most sound one request can ask for. */
export const mostFrames = 8192
const mostEvents = 4096

/** Three MIDI bytes and the frame they happen on. */
export type MidiEvent = { at: number; bytes: [number, number, number] }
export type Moment = { bpm: number; beat: number; beats: number; unit: number; playing: boolean }
export type SoundRequest = Moment & { serial: number; frames: number; restart?: boolean; events: MidiEvent[] }
export type Sound = { serial: number; loud: boolean; left: Float32Array; right: Float32Array }

export function askForSound(r: SoundRequest) {
  const events = r.events.slice(0, mostEvents)
  const data = new ArrayBuffer(48 + events.length * 8),
    view = new DataView(data)
  view.setUint32(0, 1, true)
  view.setUint32(4, r.serial, true)
  view.setUint32(8, r.frames, true)
  view.setUint32(12, (r.playing ? 1 : 0) | (r.restart ? 2 : 0), true)
  view.setFloat64(16, r.bpm, true)
  view.setFloat64(24, r.beat, true)
  view.setUint32(32, r.beats, true)
  view.setUint32(36, r.unit, true)
  view.setUint32(40, events.length, true)
  events.forEach(({ at, bytes }, i) => {
    view.setUint32(48 + i * 8, Math.max(0, at), true)
    bytes.forEach((byte, n) => view.setUint8(52 + i * 8 + n, byte))
  })
  return data
}
export function readSound(data: ArrayBuffer): Sound | undefined {
  if (data.byteLength < 16) return
  const [type, serial, frames, flags] = new Uint32Array(data, 0, 4)
  if (type !== 1 || data.byteLength !== 16 + frames * 8) return
  return {
    serial,
    loud: !!(flags & 1),
    left: new Float32Array(data, 16, frames),
    right: new Float32Array(data, 16 + frames * 4, frames),
  }
}

export const noteOn = (pitch: number, velocity: number): MidiEvent['bytes'] => [
  0x90,
  pitch,
  Math.min(127, Math.max(1, Math.round(velocity * 127))),
]
export const noteOff = (pitch: number): MidiEvent['bytes'] => [0x80, pitch, 64]
/** Plugins bend by two semitones each way unless told otherwise. */
export function pitchBend(cents: number): MidiEvent['bytes'] {
  const value = Math.min(16383, Math.max(0, Math.round(8192 + (cents / 200) * 8192)))
  return [0xe0, value & 127, value >> 7]
}
