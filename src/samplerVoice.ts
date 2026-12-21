import { unplugPad } from './drumVoice'
import { passLength } from './regionLoops'
import { zoneFor } from './performanceMap'
import { texture } from './grains'
import { cutCurve } from './automation'
import { timing } from './conductor'
import { linkBend } from './bend'
import { sourceMap } from './tempoEdits'
import {
  clamp,
  uid,
  type Clip,
  type Project,
  type SampleSettings,
  type SampleSource,
  type Track,
} from './model'
import { sourceBuffer } from './audioBuffers'
import { sounding } from './activity'
import { Recorder, voicesFor, type PadShape, type Ramp, type VoiceOutput } from './engine/output'
import { hitVariants } from './percussion'
import { makeTrack } from './music'

type SampleData = { buffer: AudioBuffer; reverse?: AudioBuffer }
// A sampler source is immutable. Its playback controls live on the track so edits
// and remote knob turns can share both the decoded audio and the project bytes.
const bank = new WeakMap<SampleSource, SampleData>()
const waiting = new WeakMap<SampleSource, Promise<SampleData>>()
async function prepare(ctx: BaseAudioContext, s: SampleSource) {
  const prior = bank.get(s)
  if (prior) return prior
  let p = waiting.get(s)
  if (!p) {
    p = sourceBuffer(ctx, s.audio)
      .then((buffer) => {
        const offset = clamp(Math.floor(s.offset * buffer.sampleRate), 0, buffer.length - 1)
        const size = clamp(Math.round(s.length * buffer.sampleRate), 1, buffer.length - offset)
        // Whole files, such as built-in drums, share the decoded audio.
        if (!offset && size === buffer.length) {
          const data = { buffer }
          bank.set(s, data)
          return data
        }
        const trim = ctx.createBuffer(buffer.numberOfChannels, size, buffer.sampleRate)
        for (let ch = 0; ch < buffer.numberOfChannels; ch++)
          trim.copyToChannel(buffer.getChannelData(ch).subarray(offset, offset + size), ch)
        const data = { buffer: trim }
        bank.set(s, data)
        return data
      })
      .finally(() => waiting.delete(s))
    waiting.set(s, p)
  }
  return p
}
/** Whether the voice engine can play this one-shot now, without a decode. */
export function sampleReady(pool: VoiceOutput, track: Track) {
  const data = track.sampler && bank.get(track.sampler)
  return !!data && pool.desk.buffer(data.buffer) !== undefined
}
export async function loadSamplers(ctx: BaseAudioContext, p: Project) {
  const sources = p.tracks.flatMap((t) => [
    t.sampler,
    ...(t.zones || []).map((z) => z.sample),
    ...(t.pads || []).flatMap((q) =>
      q.sample ? [q.sample, ...(hitVariants(q.sample.audio)?.flat() || [])] : [],
    ),
  ])
  await Promise.all(sources.map((s) => (s ? prepare(ctx, s) : null)))
}
export const defaultMap = (): SampleSettings => ({
  root: 60,
  mode: 'classic',
  from: 0,
  to: 1,
  reverse: false,
  cuts: [],
})
export function makeSampler(c: Clip, bpm: number, index: number) {
  if (!c.audio) throw new Error('Select an audio region first.')
  const track = makeTrack('lead', index)
  const sampler: SampleSource = {
    name: c.name,
    audio: c.audio,
    length: sourceMap(c, bpm).seconds(passLength(c)),
    offset: c.offset || 0,
    peaks: c.peaks?.length ? c.peaks : [0],
    origin: c.origin,
  }
  const mapping = defaultMap()
  mapping.reverse = !!c.reverse
  return {
    ...track,
    name: c.name,
    attack: 0.003,
    decay: 0.15,
    sustain: 1,
    release: 0.09,
    reverb: 0,
    delay: 0,
    drive: 0,
    detune: 0,
    resonance: 0,
    cutoff: 19000,
    volume: 0.72,
    sampler,
    mapping,
  }
}
export function boundaries(m: SampleSettings) {
  return [
    m.from,
    ...m.cuts.filter((c) => c > m.from + 0.0001 && c < m.to - 0.0001).sort((a, b) => a - b),
    m.to,
  ]
}
// Use normalized positive energy flux. Prioritize louder isolated transients,
// suppressing secondary peaks within 60ms of each detection.
export function detectCuts(peaks: number[], seconds: number, max = 16) {
  if (peaks.length < 2 || seconds < 0.12) return []
  const delta = Math.max(1, Math.round((peaks.length * 0.016) / seconds))
  const candidates = peaks
    .map((v, i) => {
      const d = v - (peaks[i - delta] || 0)
      const change = d > 0 && v > 0.12 ? d * Math.sqrt(v) : 0
      return { i, change }
    })
    .filter((c) => c.change > 0.07)
    .sort((a, b) => b.change - a.change)
  const cuts = [0, 1]
  for (const { i } of candidates) {
    const x = i / peaks.length
    if (cuts.every((c) => Math.abs(x - c) * seconds > 0.06)) cuts.push(x)
    if (cuts.length >= max + 1) break
  }
  return cuts.slice(2).sort((a, b) => a - b)
}
export function equalCuts(count: number, from = 0, to = 1) {
  return Array.from({ length: count - 1 }, (_, i) => from + ((i + 1) / count) * (to - from))
}
function sampleSpeed(track: Track, m: SampleSettings, pitch: number) {
  return 2 ** (((m.mode === 'slice' ? 0 : pitch - m.root) + track.detune / 100) / 12)
}

// Each key in Slice mode plays its whole window, not just the MIDI gate.
// Place the next key when that window ends in real time, including across
// tempo changes. Reversing a sample already mirrors its displayed cuts.
export function slicePhrase(song: Project, track: Track, start: number): Clip {
  const m = track.mapping,
    source = track.sampler
  if (!source || m?.mode !== 'slice') throw Error('Choose Slice on a sampler track first.')
  const marks = boundaries(m)
  if (m.root + marks.length - 2 > 127) throw Error('Lower the sampler root so every slice has a key.')
  const map = timing(song)
  const seconds = source.length / sampleSpeed(track, m, m.root)
  const starts = marks.map((x, i) => (i ? map.advance(start, (x - m.from) * seconds) - start : 0))
  const duration = starts.at(-1)!
  if (start < 0 || start + duration > 32768) throw Error('Move the playhead earlier to fit these slices.')
  if (track.clips.some((c) => c.start < start + duration - 1e-9 && c.start + c.duration > start + 1e-9))
    throw Error('Move the playhead to an empty part of this track. No clips were changed.')
  // Wheel automation changes playback speed after a slice is scheduled.
  // Never flatten that performance or promise contiguous cuts over a bend.
  const bend = cutCurve(track.curves?.bend, start, start + duration)
  if (bend?.some((p) => Math.abs(p.value - 0.5) > 1e-9))
    throw Error('Choose a span with centered pitch bend so the slices can play in full.')
  const notes = starts.slice(0, -1).map((at, i) => {
    const length = starts[i + 1] - at
    if (!(length > 0)) throw Error('Separate the overlapping slice markers first.')
    return { id: uid(), pitch: m.root + i, start: at, duration: length, velocity: 0.87 }
  })
  return { id: uid(), name: source.name.slice(0, 246) + ' · Slices', start, duration, notes }
}

export function sampleVoice(
  out: AudioNode,
  track: Track,
  pitch: number,
  velocity: number,
  at: number,
  gate?: number,
  elapsed = 0,
  strike = velocity,
  pad?: PadShape,
) {
  const ctx = out.context
  const zone = zoneFor(track, pitch, strike)
  const source = zone?.sample ?? track.sampler!
  const shared = track.mapping || defaultMap()
  const m = zone ? { ...shared, root: zone.root } : shared
  let release: (() => void) | undefined
  let cancelled = false
  const one = m.mode === 'one-shot' || m.mode === 'slice'
  const loop = m.mode === 'loop' || m.mode === 'granular'
  const play = (data: SampleData) => {
    if (cancelled) return
    if (m.reverse && !data.reverse) {
      data.reverse = ctx.createBuffer(
        data.buffer.numberOfChannels,
        data.buffer.length,
        data.buffer.sampleRate,
      )
      for (let ch = 0; ch < data.buffer.numberOfChannels; ch++)
        data.reverse.copyToChannel(data.buffer.getChannelData(ch).slice().reverse(), ch)
    }
    let buffer = m.reverse ? data.reverse! : data.buffer
    let from = m.from,
      to = m.to
    if (m.mode === 'granular') {
      buffer = texture(ctx, buffer, m)
      from = 0
      to = 1
    }
    if (m.mode === 'slice') {
      const cuts = boundaries(m),
        i = pitch - m.root
      if (i < 0 || i >= cuts.length - 1) return
      from = cuts[i]
      to = cuts[i + 1]
    }
    const speed = sampleSpeed(track, m, pitch)
    const length = (to - from) * buffer.duration
    if (length <= 0 || (!loop && elapsed * speed >= length)) return
    const offset = from * buffer.duration + ((elapsed * speed) % length)
    const dur = loop ? Infinity : Math.max(0.001, (to * buffer.duration - offset) / speed)
    const start = Math.max(ctx.currentTime, at)
    const pool = voicesFor(out)
    const shared = pool?.desk.buffer(buffer)
    const src = shared ? undefined : ctx.createBufferSource()
    if (src) src.buffer = buffer
    if (src) linkBend(out, src)
    if (src) src.playbackRate.value = speed
    if (src && loop) {
      src.loop = true
      src.loopStart = from * buffer.duration
      src.loopEnd = to * buffer.duration
    }
    const env = src && ctx.createGain()
    const recorder = new Recorder()
    const gain: Ramp = env?.gain ?? recorder
    let ends = loop ? Infinity : start + dur
    let ring: ((end: number) => void) | undefined
    const vol = clamp(velocity, 0, 1) * (zone?.level ?? 1)
    const attack = Math.min(Math.max(0.002, track.attack), dur * 0.35, one ? Infinity : (gate ?? Infinity))
    const decay = Math.max(0.004, track.decay)
    const level = (s: number) =>
      s < attack
        ? (vol * s) / attack
        : vol * (track.sustain + (1 - track.sustain) * Math.max(0, 1 - (s - attack) / decay))
    gain.setValueAtTime(0, start)
    gain.linearRampToValueAtTime(vol, start + attack)
    gain.linearRampToValueAtTime(vol * track.sustain, start + attack + decay)
    const finish = (s: number, tail: number) => {
      if (s >= dur) return
      gain.cancelScheduledValues(start + s)
      gain.linearRampToValueAtTime(level(s), start + s)
      const end = start + Math.min(dur, s + Math.max(0.003, tail))
      gain.linearRampToValueAtTime(0, end)
      ends = end + 0.002
      sounding(out, ends)
      src?.stop(ends)
      ring?.(ends)
    }
    if (env) src.connect(env).connect(out)
    const ended = () => {
      env?.disconnect()
      unplugPad(out)
    }
    src?.addEventListener('ended', ended, { once: true })
    src?.start(start, offset)
    if (!one && gate !== undefined && gate < dur - 0.004) finish(gate, track.release)
    else if (!loop) finish(Math.max(0.0001, dur - 0.004), 0.004)
    if (pool && shared) {
      const frames = buffer.sampleRate
      ring = pool.play({
        at: start,
        end: Math.min(ends, start + 86400),
        bend: !pad,
        env: recorder,
        pad,
        parts: [
          {
            kind: 'sample',
            buffer: shared,
            offset: offset * frames,
            speed: (speed * frames) / ctx.sampleRate,
            loopStart: from * buffer.length,
            loopEnd: loop ? to * buffer.length : 0,
          },
        ],
      })
    }
    if (loop && gate === undefined) sounding(out, start + 600)
    if (!one && gate === undefined)
      release = () => finish(Math.max(0.001, ctx.currentTime - start), track.release)
  }
  const cached = bank.get(source)
  if (cached) play(cached)
  else
    void prepare(ctx, source)
      .then(play)
      .catch(() => {})
  return () => {
    if (!one) cancelled = true
    release?.()
  }
}
