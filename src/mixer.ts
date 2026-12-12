import type { Project, Track } from './model'
import { room } from './synthesis'
import { InsertChain } from './fxGraph'

function glide(param: AudioParam, value: number, time: number) {
  if (time === 0) param.value = value
  else param.setTargetAtTime(value, time, 0.008)
}

function meter(ctx: BaseAudioContext) {
  const node = ctx.createAnalyser()
  node.fftSize = 1024
  const data = new Float32Array(node.fftSize)
  let last = 0,
    peak = 0
  return {
    node,
    read() {
      const now = ctx.currentTime
      if (now === last) return peak
      node.getFloatTimeDomainData(data)
      peak = Math.max(0, peak - (now - last) * 1.65)
      for (const sample of data) peak = Math.max(peak, Math.abs(sample))
      last = now
      return Math.min(peak, 1)
    },
  }
}

function gain(ctx: BaseAudioContext, value = 1) {
  const node = ctx.createGain()
  node.gain.value = value
  return node
}

function distortion(ctx: BaseAudioContext) {
  const shaper = ctx.createWaveShaper()
  shaper.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 4) * 0.61)
  shaper.oversample = '2x'
  return shaper
}

function discard(node: GainNode) {
  const t = node.context.currentTime
  node.gain.cancelScheduledValues(t)
  node.gain.setTargetAtTime(0, t, 0.002)
  setTimeout(() => node.disconnect(), 24)
}

function channel(
  ctx: BaseAudioContext,
  id: string,
  master: AudioNode,
  roomSend: AudioNode,
  delaySend: AudioNode,
) {
  const inserts = new InsertChain(ctx, id)
  const input = gain(ctx),
    filter = ctx.createBiquadFilter(),
    drive = distortion(ctx)
  const clean = gain(ctx),
    saturated = gain(ctx, 0)
  const low = ctx.createBiquadFilter(),
    mid = ctx.createBiquadFilter(),
    high = ctx.createBiquadFilter()
  low.type = 'lowshelf'
  low.frequency.value = 150
  mid.type = 'peaking'
  mid.Q.value = 1
  high.type = 'highshelf'
  high.frequency.value = 6000
  const pan = ctx.createStereoPanner(),
    volume = gain(ctx)
  const verb = gain(ctx, 0),
    echo = gain(ctx, 0),
    monitor = meter(ctx)
  let sequence = gain(ctx),
    fresh = true
  // Sequence gets its own gate so seeking doesn't cut off live MIDI playing.
  sequence.connect(input)
  input.connect(filter)
  filter.connect(clean).connect(low)
  filter.connect(drive).connect(saturated).connect(low)
  low.connect(mid).connect(high).connect(inserts.input)
  inserts.output.connect(pan)
  pan.connect(volume).connect(monitor.node).connect(master)
  volume.connect(verb).connect(roomSend)
  volume.connect(echo).connect(delaySend)
  return {
    monitor,
    input,
    inserts,
    get sequence() {
      return sequence
    },
    reset() {
      discard(sequence)
      sequence = gain(ctx)
      sequence.connect(input)
    },
    close() {
      discard(input)
      setTimeout(() => {
        inserts.dispose()
        monitor.node.disconnect()
        verb.disconnect()
        echo.disconnect()
      }, 30)
    },
    set(track: Track, solo: boolean, bpm: number) {
      const t = fresh ? 0 : ctx.currentTime
      fresh = false
      inserts.set(track.fx, bpm)
      glide(volume.gain, track.mute || (solo && !track.solo) ? 0 : track.volume, t)
      glide(pan.pan, track.pan, t)
      glide(filter.frequency, Math.min(ctx.sampleRate * 0.48, track.cutoff), t)
      glide(filter.Q, track.resonance * 16 - 3, t)
      glide(clean.gain, 1 - track.drive, t)
      glide(saturated.gain, track.drive, t)
      glide(low.gain, track.eqLow ?? 0, t)
      glide(mid.gain, track.eqMid ?? 0, t)
      glide(mid.frequency, track.eqFreq ?? 1000, t)
      glide(high.gain, track.eqHigh ?? 0, t)
      glide(verb.gain, track.reverb * 1.8, t)
      glide(echo.gain, track.delay * 0.9, t)
    },
  }
}

export class Mixer {
  channels = new Map<string, ReturnType<typeof channel>>()
  monitor: ReturnType<typeof meter>
  master: GainNode
  metro: GainNode
  bus: GainNode
  delay: DelayNode
  reverb: ConvolverNode
  private inserts: InsertChain
  private bpm = 120
  private fresh = true

  constructor(readonly ctx: BaseAudioContext) {
    this.inserts = new InsertChain(ctx, '@master')
    this.inserts.set()
    this.bus = gain(ctx)
    this.master = gain(ctx, 0.9)
    this.monitor = meter(ctx)
    this.metro = gain(ctx)
    this.metro.connect(this.bus)

    // Shared stereo room and tempo-synchronised dotted-eighth tape echo.
    this.reverb = ctx.createConvolver()
    this.reverb.buffer = room(ctx)
    this.reverb.connect(this.bus)
    this.delay = ctx.createDelay(4)
    this.delay.delayTime.value = 0.375
    const darken = ctx.createBiquadFilter()
    darken.frequency.value = 4950
    this.delay.connect(darken).connect(gain(ctx, 0.32)).connect(this.delay)
    darken.connect(this.bus)

    // Remove DC and subsonic energy before the mix compressor reacts to it.
    const dc = ctx.createBiquadFilter()
    dc.type = 'highpass'
    dc.frequency.value = 15
    dc.Q.value = -3
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -11
    compressor.ratio.value = 3
    compressor.knee.value = 8
    compressor.attack.value = 0.003
    compressor.release.value = 0.16
    const ceiling = ctx.createWaveShaper()
    ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = i / 1024 - 1
      return Math.abs(x) <= 0.8 ? x : Math.sign(x) * (0.8 + 0.19 * Math.tanh((Math.abs(x) - 0.8) / 0.19))
    })
    this.bus.connect(this.inserts.input)
    this.inserts.output
      .connect(dc)
      .connect(compressor)
      .connect(this.master)
      .connect(ceiling)
      .connect(this.monitor.node)
      .connect(ctx.destination)
  }

  setTrack(track: Track, solo: boolean) {
    let strip = this.channels.get(track.id)
    if (!strip) {
      strip = channel(this.ctx, track.id, this.bus, this.reverb, this.delay)
      this.channels.set(track.id, strip)
    }
    strip.set(track, solo, this.bpm)
    return strip
  }

  set(project: Project) {
    this.bpm = project.bpm
    this.inserts.set(project.fx, this.bpm)
    const solo = project.tracks.some((t) => t.solo)
    for (const t of project.tracks) this.setTrack(t, solo)
    for (const [id, strip] of this.channels) {
      if (project.tracks.some((t) => t.id === id)) continue
      strip.close()
      this.channels.delete(id)
    }
    const now = this.fresh ? 0 : this.ctx.currentTime
    this.fresh = false
    glide(this.master.gain, project.master, now)
    glide(this.delay.delayTime, 45 / project.bpm, now)
  }

  syncEffects(beat: number, time: number) {
    this.inserts.sync(beat, time)
    for (const strip of this.channels.values()) strip.inserts.sync(beat, time)
  }

  resetMetro() {
    discard(this.metro)
    this.metro = gain(this.ctx)
    this.metro.connect(this.bus)
  }
}
