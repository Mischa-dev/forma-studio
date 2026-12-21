import { orbitVoice, engineFor } from './orbit/output'
import { padHit, padVoice, unplugPad } from './drumVoice'
import { biquad, Recorder, voicesFor, waveId, type PadShape, type Ramp } from './engine/output'
import type { Part } from './engine/dsp'
import { strings as partials } from './engine/waves'
import { sounding } from './activity'
import { linkBend } from './bend'
import { clamp } from './model'
import type { Track, Wave } from './model'
import { instrumentVoice } from './instruments'
import { sampleReady, sampleVoice } from './samplerVoice'
import { processNote } from './performanceMap'

type Shape = Wave | PeriodicWave
const strings = new WeakMap<BaseAudioContext, Record<'piano' | 'guitar', PeriodicWave>>()
const noise = new WeakMap<BaseAudioContext, AudioBuffer>()
const tau = Math.PI * 2

// Live contexts whose audio thread has started missing deadlines. New notes
// leave out their faintest layers there, because a dropout damages every sound
// at once. Exports use their own context and always render every layer.
const strained = new WeakSet<BaseAudioContext>()
export function strain(ctx: BaseAudioContext, on: boolean) {
  if (on) strained.add(ctx)
  else strained.delete(ctx)
}

// One reproducible white-noise source per context keeps drums consistent on bounce.
function noiseBuffer(ctx: BaseAudioContext) {
  let buffer = noise.get(ctx)
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.25), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let seed = 247
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      data[i] = seed / 2147483648
    }
    noise.set(ctx, buffer)
  }
  return buffer
}

function stringTimbre(ctx: BaseAudioContext, kind: 'piano' | 'guitar') {
  let waves = strings.get(ctx)
  if (!waves) {
    const harmonics = (values: number[]) =>
      ctx.createPeriodicWave(new Float32Array(values.length), new Float32Array(values))
    waves = {
      guitar: harmonics(partials.guitar),
      piano: harmonics(partials.piano),
    }
    strings.set(ctx, waves)
  }
  return waves[kind]
}

// MIDI notes and keyboard previews use exactly the same voices and signal path.
// An undefined gate means a key is held. The returned closure releases it.
export function voice(
  out: AudioNode,
  track: Track,
  pitch: number,
  velocity: number,
  at: number,
  gate?: number,
  elapsed = 0,
  regionGain = 1,
): () => void {
  const struck = processNote(track, { pitch, velocity })
  if (!struck || struck.velocity <= 0 || regionGain <= 0) return () => {}
  pitch = struck.pitch
  velocity = struck.velocity * regionGain
  if (engineFor(track)) return orbitVoice(out, track, pitch, velocity, at, gate, elapsed)
  // The voice engine plays the same recipes on the audio thread. Otherwise
  // build the note from Web Audio nodes.
  let pool = voicesFor(out)
  let pad: PadShape | undefined
  if (track.instrument === 'drums' && track.pads?.length && !track.sampler) {
    let hit = pool && padHit(out, track, pitch, at, struck.velocity)
    if (hit?.track.sampler && !sampleReady(pool!, hit.track)) hit = pool = undefined
    if (pool) {
      if (!hit) return () => {}
      pad = hit.shape
      track = hit.track
    } else {
      const wired = padVoice(out, track, pitch, at, struck.velocity)
      if (!wired) return () => {}
      out = wired.out
      track = wired.track
    }
  }
  if (track.sampler) return sampleVoice(out, track, pitch, velocity, at, gate, elapsed, struck.velocity, pad)
  if (track.program !== undefined) return instrumentVoice(out, track, pitch, velocity, at, gate, elapsed)
  const ctx = out.context
  const kind = track.instrument
  const drumRate = kind === 'drums' ? 2 ** (track.detune / 1200) : 1
  const f = 440 * 2 ** ((pitch - 69 + track.detune / 100) / 12)
  const sources: AudioScheduledSourceNode[] = []
  // When each decaying partial has faded past -100 dB, so held notes don't
  // keep computing sound nobody can hear.
  const faded = new Map<AudioScheduledSourceNode, number>()
  const lean = kind !== 'drums' && strained.has(ctx)
  let main = 0
  const parts: Part[] = []
  const rate = ctx.sampleRate
  const env = pool ? undefined : ctx.createGain()
  env?.connect(out)
  // Chromium keeps mixing a finished voice's nodes into the track until they
  // are garbage collected, so unplug each voice when its last layer ends.
  let playing = 0
  const ended = () => {
    if (--playing) return
    env?.disconnect()
    unplugPad(out)
  }
  const start = (node: AudioScheduledSourceNode) => {
    sources.push(node)
    playing++
    node.addEventListener('ended', ended, { once: true })
    node.start(at)
  }
  const layer = (freq: number, shape: Shape, gain: number, pan = 0, decay = 0, glide = 0, vibrato = 0) => {
    main ||= gain
    if (lean && gain < main * 0.3) return
    if (pool) {
      const fade = decay ? Math.max(0.01, decay * 11.5 - elapsed) : Infinity
      parts.push({
        kind: 'tone',
        wave: waveId(typeof shape === 'string' ? (shape as Wave) : (kind as 'piano' | 'guitar')),
        freq: Math.min(freq * drumRate, rate * 0.48),
        glide,
        glideFrames: 0.051 * rate,
        gain: gain * (decay ? Math.exp(-elapsed / decay) : 1),
        decay: decay * rate,
        pan,
        vibrato: lean ? 0 : vibrato,
        frames: Math.round(fade * rate),
      })
      return
    }
    const osc = ctx.createOscillator(),
      amp = ctx.createGain()
    // Following vibrato and bend per block instead of per sample costs a sixth
    // as much. Steps under 3 ms apart are inaudible on a phase-continuous pitch.
    osc.detune.automationRate = 'k-rate'
    if (typeof shape === 'string') osc.type = shape as Wave
    else osc.setPeriodicWave(shape)
    if (kind !== 'drums') linkBend(out, osc)
    freq = Math.min(freq * drumRate, ctx.sampleRate * 0.48)
    // Chromium reads the first few samples of a note from before its start time,
    // so give those the right pitch too. Otherwise every hit begins differently.
    osc.frequency.value = freq * (1 + glide)
    osc.frequency.setValueAtTime(freq * (1 + glide), at)
    if (glide) osc.frequency.exponentialRampToValueAtTime(freq, at + 0.051)
    if (vibrato && !lean) {
      const lfo = ctx.createOscillator(),
        depth = ctx.createGain()
      lfo.frequency.value = vibrato
      depth.gain.value = 4
      lfo.connect(depth).connect(osc.detune)
      start(lfo)
    }
    amp.gain.value = gain
    if (decay) {
      amp.gain.setValueAtTime(gain * Math.exp(-elapsed / decay), at)
      amp.gain.setTargetAtTime(0, at, decay)
    }
    if (decay) faded.set(osc, at + Math.max(0.01, decay * 11.5 - elapsed))
    osc.connect(amp)
    if (pan) {
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = pan
      amp.connect(stereo).connect(env!)
    } else amp.connect(env!)
    start(osc)
  }
  const burst = (
    level: number,
    center: number,
    type: 'highpass' | 'bandpass',
    falloff: number,
    delay = 0,
    q = 0.7,
  ) => {
    const hiss = noiseBuffer(ctx)
    const cutoff = Math.min(center * drumRate, ctx.sampleRate * 0.46)
    if (pool) {
      parts.push({
        kind: 'burst',
        buffer: pool.desk.buffer(hiss)!,
        offset: ((pitch % 7) * 0.026 + delay) * rate,
        speed: drumRate,
        gain: level,
        decay: falloff * rate,
        delay: Math.round(delay * rate),
        frames: Math.round((delay + Math.min(1, falloff * 8)) * rate),
        filter: biquad(type, cutoff, q, rate),
      })
      return
    }
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      amp = ctx.createGain()
    src.buffer = hiss
    src.playbackRate.value = drumRate
    filter.type = type
    filter.frequency.value = cutoff
    filter.Q.value = q
    amp.gain.setValueAtTime(level, at + delay)
    amp.gain.setTargetAtTime(0, at + delay, falloff)
    src.connect(filter).connect(amp).connect(env!)
    playing++
    src.addEventListener('ended', ended, { once: true })
    src.start(at + delay, (pitch % 7) * 0.026 + delay)
    src.stop(at + delay + Math.min(1, falloff * 8))
  }

  const vel = clamp(velocity, 0, 4)
  if (kind === 'drums') {
    // General MIDI kit, repeated on the laptop keyboard's home octave.
    const home = [36, 37, 38, 40, 39, 42, 44, 46, 56, 45, 48, 49, 51, 53, 41, 43, 47]
    const p = pitch < 35 ? 36 : (home[pitch - 60] ?? pitch)
    gate = Math.min(0.55, Math.max(0.1, gate ?? 0.13))
    if (p === 35 || p === 36) {
      layer(51, 'sine', 0.95, 0, 0.125, 2.15)
      layer(96, 'triangle', 0.18, 0, 0.013, 0.9)
      burst(0.22, 3250, 'highpass', 0.004)
    } else if (p === 38 || p === 40) {
      layer(p === 40 ? 218 : 186, 'sine', 0.5, 0, 0.058, 0.29)
      layer(344, 'triangle', 0.2, 0, 0.037)
      burst(0.8, 1840, 'bandpass', 0.076, 0, 0.44)
      burst(0.21, 6400, 'highpass', 0.08)
    } else if (p === 39) {
      for (const t of [0, 0.011, 0.021, 0.033]) burst(0.81, 1550, 'bandpass', t ? 0.013 : 0.006, t, 0.63)
      burst(0.45, 2450, 'bandpass', 0.106, 0.026)
    } else if ([41, 43, 45, 47, 48, 50].includes(p)) {
      const drum = 89 * 2 ** ((p - 41) / 9)
      layer(drum, 'sine', 0.53, 0, 0.124, 0.35)
      layer(drum * 1.46, 'sine', 0.22, 0, 0.073, 0.45)
      burst(0.12, 1200, 'bandpass', 0.021)
    } else if (p === 37 || p === 56 || p === 75) {
      layer(705, 'sine', 0.3, 0, 0.021)
      layer(1124, 'sine', 0.22, 0, 0.014)
      burst(0.32, 2500, 'bandpass', 0.012)
    } else {
      const open = p === 46
      const crash = [49, 51, 52, 53, 55, 57, 59].includes(p)
      if (crash) gate = 0.55
      const decay = crash ? 0.256 : open ? 0.097 : p === 44 ? 0.016 : 0.03
      burst(crash ? 0.32 : 0.38, 7400, 'highpass', decay)
      burst(0.16, 10900, 'bandpass', decay * 0.76)
      if (crash || open) {
        layer(4461, 'square', 0.025, 0.25, decay)
        layer(6214, 'square', 0.022, -0.25, decay * 0.9)
      }
    }
  } else
    switch (kind) {
      case 'bass':
        layer(f, track.wave, 0.32, 0, 0, 0.02)
        layer(f, 'sine', 0.29)
        layer(f >= 61 ? f / 2 : f * 2, 'sine', 0.13)
        break
      case 'pad':
        layer(f, track.wave, 0.096, 0, 0, 0, 0.33)
        layer(f * 0.994, track.wave, 0.074, -0.64, 0, 0, 0.4)
        layer(f * 1.005, track.wave, 0.074, 0.64, 0, 0, 0.27)
        layer(f / 2, 'sine', 0.051)
        break
      case 'pluck':
        layer(f, track.wave, 0.38, 0, 0.3)
        layer(f * 2.008, 'sine', 0.11, 0.2, 0.113)
        layer(f * 3.004, 'sine', 0.063, -0.2, 0.086)
        break
      case 'guitar':
        layer(f, stringTimbre(ctx, kind), 0.36, 0, 1.5)
        layer(f * 1.002, 'triangle', 0.13, 0.19, 1)
        layer(f * 2.996, 'sine', 0.068, -0.24, 0.14)
        layer(f * 4.998, 'sine', 0.047, 0, 0.09)
        burst(0.11 * vel, 2750, 'bandpass', 0.014)
        break
      case 'piano': {
        // Faster damping on the higher keys. Out-of-tune partials give the
        // initial hammer transient a different colour from the ringing strings.
        const damp = clamp(1.55 * Math.sqrt(250 / f), 0.32, 2.7)
        layer(f, stringTimbre(ctx, kind), 0.29, -0.14, damp)
        layer(f * 1.0015, 'sine', 0.135, 0.14, damp * 0.75)
        layer(f * 2.003, 'sine', 0.074 * vel, 0.12, damp * 0.42)
        layer(f * 4.013, 'triangle', 0.049 * vel, -0.1, 0.13)
        layer(f * 6.057, 'sine', 0.044 * vel, 0, 0.065)
        burst(0.08 * vel, 890, 'bandpass', 0.011)
        break
      }
      default:
        layer(f, track.wave, 0.28)
        layer(f * 0.996, track.wave, 0.116, -0.53)
        layer(f * 1.004, track.wave, 0.116, 0.53)
        layer(f * 2, 'sine', 0.057, 0, 0.127)
    }

  const a = Math.max(0.001, kind === 'drums' ? track.attack - 0.005 : track.attack)
  const d = Math.max(0.003, track.decay)
  const s = track.sustain
  const r = Math.max(0.009, track.release)
  const valueAt = (t: number) => vel * (t < a ? t / a : t < a + d ? 1 + ((s - 1) * (t - a)) / d : s)
  const recorder = new Recorder()
  const g: Ramp = env?.gain ?? recorder
  const schedule = (seconds: number) => {
    // At note-off, truncate any outstanding attack or decay ramps exactly
    // where the gate closed. This also works on WebKit without cancelAndHold.
    g.cancelScheduledValues(at)
    g.setValueAtTime(0, at)
    if (elapsed) g.linearRampToValueAtTime(valueAt(elapsed), at + Math.min(0.004, seconds))
    for (const t of [a, a + d]) {
      if (t > elapsed + (elapsed ? 0.004 : 0) && t < seconds + elapsed) {
        g.linearRampToValueAtTime(valueAt(t), at + t - elapsed)
      }
    }
    g.linearRampToValueAtTime(valueAt(seconds + elapsed), at + seconds)
    g.setTargetAtTime(0, at + seconds, r / 4.8)
    g.setValueAtTime(0, at + seconds + r + 0.002)
    const end = at + seconds + r + 0.004
    sounding(out, end)
    if (pool) return end
    sources.forEach((src) => src.stop(Math.min(end, faded.get(src) ?? end)))
    return end
  }
  const end = schedule(gate ?? 90)
  const release = pool?.play({ at, end, bend: kind !== 'drums', parts, env: recorder, pad })
  if (kind === 'drums') return () => {}
  return () => {
    const end = schedule(Math.max(0.005, ctx.currentTime - at))
    release?.(end)
  }
}

export function click(out: AudioNode, at: number, downbeat: boolean) {
  const ctx = out.context
  const osc = ctx.createOscillator(),
    amp = ctx.createGain()
  osc.frequency.value = downbeat ? 1650 : 1050
  amp.gain.setValueAtTime(downbeat ? 0.32 : 0.22, at)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.047)
  osc.connect(amp).connect(out)
  osc.start(at)
  osc.stop(at + 0.048)
}

export function room(ctx: BaseAudioContext) {
  const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * 1.86), ctx.sampleRate)
  for (let c = 0; c < ir.numberOfChannels; c++) {
    const data = ir.getChannelData(c)
    let seed = 1122 + c,
      smooth = 0
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      smooth += (1 - Math.exp((-tau * 5250) / ir.sampleRate)) * (seed / 2147483648 - smooth)
      const t = i / ir.sampleRate
      data[i] = smooth * Math.exp(-3.88 * t) * clamp((t - 0.018) / 0.024, 0, 1)
    }
  }
  return ir
}
