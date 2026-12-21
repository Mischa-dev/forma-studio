import { type DrumPad, type Track } from './model'
import { kitRow } from './rhythm'
import { relay } from './activity'
import { Recorder, type PadShape, type Ramp } from './engine/output'
import { chooseHit } from './percussion'

export function defaultPad(row: number): DrumPad {
  return {
    id: String(row),
    tune: 0,
    level: 1,
    pan: 0,
    decay: 1,
    from: 0,
    to: 1,
    reverse: false,
    choke: 0,
    mute: false,
    solo: false,
  }
}
export const readPad = (track: Track, row: number) =>
  track.pads?.find((q) => q.id === String(row)) || defaultPad(row)
export function patchPad(track: Track, row: number, fields: Partial<Omit<DrumPad, 'id'>>) {
  const pad = { ...readPad(track, row), ...fields }
  return { pads: [...(track.pads || []).filter((q) => q.id !== pad.id), pad].sort((a, b) => +a.id - +b.id) }
}

// Notes can arrive out of order when the scheduler walks overlapping clips.
// Place a short cut on each neighbor without truncating a later scheduled hit.
type Hit = { at: number; volume: AudioParam }
const active = new WeakMap<AudioNode, Map<number, Hit[]>>()
function choke(out: AudioNode, group: number, at: number, volume: AudioParam) {
  let groups = active.get(out)
  if (!groups) {
    groups = new Map()
    active.set(out, groups)
  }
  const hits = groups.get(group) || []
  while (hits.length > 1 && hits[1].at <= out.context.currentTime) hits.shift()
  let i = hits.length
  while (i > 0 && hits[i - 1].at > at) i--
  const cut = (v: AudioParam, time: number) => {
    v.cancelScheduledValues(time)
    v.setTargetAtTime(0, time, 0.0015)
  }
  if (i > 0) cut(hits[i - 1].volume, at)
  if (i < hits.length) cut(volume, hits[i].at)
  hits.splice(i, 0, { at, volume })
  groups.set(group, hits)
}

const turns = new WeakMap<AudioNode, Map<number, number>>()
// Counting per output makes every bounce start from the same take.
function nextTurn(out: AudioNode, row: number) {
  let rows = turns.get(out)
  if (!rows) turns.set(out, (rows = new Map()))
  const turn = rows.get(row) ?? 0
  rows.set(row, turn + 1)
  return turn
}

export function silentPad(track: Track, pitch: number) {
  const row = kitRow(pitch)
  const pad = track.pads?.find((p) => p.id === String(row))
  return pad?.mute || pad?.level === 0 || (!pad?.solo && track.pads?.some((p) => p.solo))
}

// Open hats and crashes, on the General MIDI map and the home octave, are the
// only synthesized drums with sound on both sides.
const wideHits = new Set([46, 49, 51, 52, 53, 55, 57, 59, 67, 71, 72, 73])
const wideClips = new WeakMap<Track['clips'], boolean>()
/** Whether a drum track has anything in stereo. Web Audio pans one channel by a
 * different law from two, 3 dB apart in the centre, so a kit has to pick one
 * for the whole song. Otherwise every crash makes the kick louder. */
export function wideKit(track: Track) {
  if (track.instrument !== 'drums' || track.sampler) return false
  if (track.pads?.length) return true
  if (track.program !== undefined) return false
  let wide = wideClips.get(track.clips)
  if (wide === undefined) {
    wide = track.clips.some((c) => c.notes.some((n) => wideHits.has(n.pitch)))
    wideClips.set(track.clips, wide)
  }
  return wide
}

// The last node of each pad hit, by the node its voice plays into.
const tails = new WeakMap<AudioNode, AudioNode>()
/** Unplug a finished hit's own level, pan and choke gate from the track. */
export const unplugPad = (level: AudioNode) => tails.get(level)?.disconnect()

/** A single hit gets its own pan, amplitude envelope and optional choke gate.
 * It uses the same track signal path for pads, MIDI, sequenced notes and stems. */
export function padVoice(out: AudioNode, track: Track, pitch: number, at: number, velocity = 1) {
  const row = kitRow(pitch)
  const pad = track.pads?.find((p) => p.id === String(row))
  if (silentPad(track, pitch)) return
  if (!pad) return { out, track }
  const ctx = out.context
  const level = ctx.createGain()
  relay(level, out)
  shapeLevel(level.gain, pad, at)
  const pan = ctx.createStereoPanner()
  pan.pan.value = pad.pan
  level.connect(pan)
  if (pad.choke) {
    const gate = ctx.createGain()
    choke(out, pad.choke, at, gate.gain)
    pan.connect(gate).connect(out)
    tails.set(level, gate)
  } else {
    pan.connect(out)
    tails.set(level, pan)
  }
  return { out: level, track: padTrack(out, track, pad, pitch, velocity) }
}

/** The same hit for the voice engine, which pans and chokes it itself. */
export function padHit(
  out: AudioNode,
  track: Track,
  pitch: number,
  at: number,
  velocity: number,
): { track: Track; shape?: PadShape } | undefined {
  if (silentPad(track, pitch)) return
  const pad = track.pads?.find((p) => p.id === String(kitRow(pitch)))
  if (!pad) return { track }
  const level = new Recorder()
  shapeLevel(level, pad, at)
  return {
    track: padTrack(out, track, pad, pitch, velocity),
    shape: { level, pan: pad.pan, choke: pad.choke },
  }
}

function shapeLevel(gain: Ramp, pad: DrumPad, at: number) {
  gain.setValueAtTime(pad.level, at)
  if (pad.decay >= 1) return
  const duration = 0.025 * 280 ** pad.decay
  gain.exponentialRampToValueAtTime(Math.max(0.000001, pad.level * 0.0003), at + duration)
  gain.setValueAtTime(0, at + duration + 0.001)
}

function padTrack(out: AudioNode, track: Track, pad: DrumPad, pitch: number, velocity: number) {
  const next: Track = { ...track, detune: track.detune + pad.tune * 100 }
  if (pad.sample) {
    const hit = chooseHit(pad.sample.audio, velocity, nextTurn(out, +pad.id)) ?? pad.sample
    // Trims are fractions of the main sample. Keep the same time in a shorter or longer take.
    const scale = pad.sample.length / hit.length
    const from = Math.min(0.999, pad.from * scale)
    const to = pad.to === 1 ? 1 : Math.min(1, Math.max(from + 0.001, pad.to * scale))
    next.sampler = hit
    next.mapping = {
      mode: 'one-shot',
      from: pad.reverse ? 1 - to : from,
      to: pad.reverse ? 1 - from : to,
      reverse: pad.reverse,
      cuts: [],
      root: pitch,
    }
    next.attack = 0.002
    next.decay = 0.01
    next.sustain = 1
  }
  return next
}
