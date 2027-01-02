import { orbitOutput, configureOrbit, discardOrbit } from './orbit/output'
import { bendSignal, releaseBend } from './bend'
import { echoTime, type FxWindow } from './effectTiming'
import { Equalizer } from './equalizer'
import { Detector } from './sidechain'
import { busKey, routing, type Route } from './routing'
import type { Project, Track, Bus, Parameter, AutomationPoint } from './model'
import { type Binding, initial, toValue, scheduleCurve } from './automation'
import { room } from './synthesis'
import { InsertChain } from './fxGraph'
import { fxLatency, fxTail } from './fx'
import { Hold, mixLatency } from './latency'
import { wideKit } from './drumVoice'
import type { Piece } from './freeze'
import { follow, type Activity } from './activity'
import { closeVoices, openVoices } from './engine/output'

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

function busChannel(ctx: BaseAudioContext, bus: Bus, master: AudioNode) {
  const eq = new Equalizer(ctx)
  const inserts = new InsertChain(ctx, busKey(bus.id))
  const pan = ctx.createStereoPanner(),
    volume = gain(ctx),
    monitor = meter(ctx)
  let fresh = true,
    resting = false,
    tail = 0
  eq.output.connect(inserts.input)
  const hold = new Hold(pan, volume)
  inserts.output.connect(pan)
  volume.connect(monitor.node).connect(master)
  return {
    input: eq.input,
    inserts,
    monitor,
    /** Rest once every track has been quiet for longer than this bus rings. */
    rest(quiet: number) {
      if (resting || !inserts.still || quiet < tail) return
      resting = true
      inserts.output.disconnect(pan)
    },
    wake() {
      if (!resting) return
      resting = false
      inserts.output.connect(pan)
    },
    /** Wait for the slowest bus, `latest` samples behind. */
    align(b: Bus, latest: number, before: number) {
      inserts.lag(before / ctx.sampleRate)
      hold.set(latest - fxLatency(b.fx, ctx.sampleRate), fresh)
    },
    set(b: Bus, bpm: number) {
      tail = 1 + 2 * fxTail(b.fx, bpm)
      const time = fresh ? 0 : ctx.currentTime
      eq.set(b.eqOff ? undefined : b.eq)
      inserts.set(b.fx, bpm)
      glide(volume.gain, b.mute ? 0 : b.volume, time)
      glide(pan.pan, b.pan, time)
      fresh = false
    },
    close() {
      discard(volume)
      setTimeout(() => {
        eq.close()
        inserts.dispose()
        hold.close()
        monitor.node.disconnect()
      }, 30)
    },
  }
}
type BusChannels = Map<string, ReturnType<typeof busChannel>>

function channel(
  ctx: BaseAudioContext,
  id: string,
  master: AudioNode,
  roomSend: AudioNode,
  delaySend: AudioNode,
  onWake = () => {},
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
  const live = !('startRendering' in ctx)
  // Once a strip's sound has died away, unplug it so its effects stop
  // computing. The next note plugs it back in before it's due.
  const activity: Activity = { until: 0 }
  let resting = false,
    tail = 0
  activity.wake = () => {
    if (!resting) return
    resting = false
    inserts.output.connect(pan)
    onWake()
  }
  function open(node: GainNode) {
    if (!live) return
    follow(node, activity)
    openVoices(node)
  }
  open(input)
  open(sequence)
  // A frozen track's recording joins after the effects it already contains.
  let ice = gain(ctx),
    iceUntil = 0
  const thawed = gain(ctx),
    iceHold = new Hold(thawed, pan)
  ice.connect(thawed)
  let wide = false
  function widen(node: GainNode) {
    node.channelCountMode = wide ? 'explicit' : 'max'
  }
  function melt() {
    iceUntil = 0
    discard(ice)
    ice = gain(ctx)
    widen(ice)
    ice.connect(thawed)
  }
  const fading = new Map<GainNode, number>()
  function stopFades() {
    for (const old of fading.keys()) {
      discardOrbit(old)
      closeVoices(old)
      releaseBend(old)
      discard(old)
    }
    fading.clear()
  }
  function retire(old: GainNode, at: number) {
    fading.set(old, at)
    const until = Math.max(ctx.currentTime, at - 0.003)
    old.gain.cancelScheduledValues(until)
    old.gain.setValueAtTime(1, until)
    old.gain.linearRampToValueAtTime(0, at)
    function release() {
      if (fading.get(old) !== at) return
      const delay = at - ctx.currentTime
      if (delay > 0 && ctx.state !== 'closed') {
        setTimeout(release, Math.max(80, delay * 1000 + 12))
        return
      }
      discardOrbit(old)
      closeVoices(old)
      releaseBend(old)
      old.disconnect()
      fading.delete(old)
    }
    setTimeout(release, Math.max(12, 1000 * (at - ctx.currentTime) + 12))
  }
  // Sequence gets its own gate so seeking doesn't cut off live MIDI playing.
  // The song waits here for slower tracks. Notes played by hand join after it,
  // so they sound at once whatever effects the other tracks have.
  const song = gain(ctx),
    hold = new Hold(song, input)
  sequence.connect(song)
  input.connect(filter)
  filter.connect(clean)
  const eq = new Equalizer(ctx)
  clean.connect(eq.input)
  // Oversampled drive and the three EQ bands are the most expensive part of an
  // ordinary strip. Patch each in the first time it's needed. A flat band is an
  // exact pass-through and drive fades up from silence, so neither can click.
  let toned = false,
    driven = false
  function engage(key: Parameter) {
    if (key === 'drive' && !driven) {
      driven = true
      filter.connect(drive).connect(saturated).connect(toned ? low : eq.input)
    } else if (key.startsWith('eq') && key !== 'eqFreq' && !toned) {
      toned = true
      for (const node of driven ? [clean, saturated] : [clean]) {
        node.disconnect()
        node.connect(low)
      }
      low.connect(mid).connect(high).connect(eq.input)
    }
  }
  eq.output.connect(inserts.input)
  inserts.output.connect(pan)
  const duck = gain(ctx),
    detector = new Detector(duck)
  pan.connect(duck).connect(volume).connect(monitor.node).connect(master)
  let destination = master
  const sends = new Map<string, { node: GainNode; bus: AudioNode }>()
  function route(track: Track, plan: Route, buses: BusChannels, time: number) {
    const output = track.output ? buses.get(track.output)?.input || master : master
    if (output !== destination) {
      monitor.node.disconnect(destination)
      monitor.node.connect(output)
      destination = output
    }
    for (const [key, entry] of sends) {
      if (buses.get(key)?.input === entry.bus && track.sends?.some((s) => s.id === key)) continue
      duck.disconnect(entry.node)
      entry.node.disconnect()
      sends.delete(key)
    }
    for (const s of track.sends || []) {
      const bus = buses.get(s.id)
      if (!bus) continue
      let entry = sends.get(s.id)
      if (!entry) {
        entry = { node: gain(ctx, 0), bus: bus.input }
        duck.connect(entry.node).connect(bus.input)
        sends.set(s.id, entry)
      }
      glide(entry.node.gain, plan.returns.has(s.id) ? s.level * (s.pre ? 1 : track.volume) : 0, time)
    }
  }
  volume.connect(verb).connect(roomSend)
  volume.connect(echo).connect(delaySend)
  // Seconds until the song reaches the controls before and after the effects.
  let slowest = 0
  const reaches = (key: Parameter) =>
    key === 'pan' || key === 'reverb' || key === 'delay' ? slowest : hold.seconds
  const parameters: Binding[] = [
    { key: 'pan', param: pan.pan },
    { key: 'cutoff', param: filter.frequency, transform: (v) => (v >= 24000 ? ctx.sampleRate / 2 : Math.min(v, ctx.sampleRate * 0.48)) },
    { key: 'resonance', param: filter.Q, transform: (v) => v * 16 - 3 },
    { key: 'drive', param: clean.gain, transform: (v) => 1 - v },
    { key: 'drive', param: saturated.gain },
    { key: 'reverb', param: verb.gain, transform: (v) => v * 1.8 },
    { key: 'delay', param: echo.gain, transform: (v) => v * 0.9 },
    { key: 'eqLow', param: low.gain },
    { key: 'eqMid', param: mid.gain },
    { key: 'eqHigh', param: high.gain },
    { key: 'eqFreq', param: mid.frequency },
  ]
  const automated = new Set<AudioParam>()
  // Hold written controls through note retriggers and mixer refreshes during a take.
  const writing = new Set<AudioParam>()
  let lastTempo = 120
  let latest: Track
  // A pass owns only the controls the musician actually touched. During a
  // hold, scheduled loop chases skip those parameters, while notes, sends
  // and unrelated lanes keep playing. Releasing a control restores a curve.
  const rides = new Map<Parameter, number | AutomationPoint[]>()
  function ride(
    key: Parameter,
    next: number | AutomationPoint[],
    beat: number,
    at: number,
    map: import('./conductor').TempoMap,
    end: number,
  ) {
    const fresh = typeof rides.get(key) !== 'number'
    rides.set(key, next)
    engage(key)
    function bind(param: AudioParam | undefined, transform?: (v: number) => number, reset = false, late = 0) {
      if (!param) return
      if (reset) automated.add(param)
      function value(n: number) {
        const v = toValue(key, n)
        return transform ? transform(v) : v
      }
      if (typeof next === 'number') {
        if (fresh) {
          if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(at)
          else param.cancelScheduledValues(at)
        }
        glide(param, value(next), at)
      } else
        scheduleCurve(
          param,
          next,
          beat,
          at + late,
          map,
          end,
          ctx.sampleRate,
          value,
          key === 'cutoff' || key === 'eqFreq',
        )
    }
    if (key === 'volume') bind(sequence.gain)
    else if (key === 'bend') bind(bendSignal(sequence).offset)
    else if (key === 'macroX' || key === 'macroY') bind(orbitOutput(sequence)?.macroParam(key))
    else for (const b of parameters) if (key === b.key) bind(b.param, b.transform, true, reaches(key))
  }
  function resetCurves() {
    rides.clear()
    if (!automated.size) return
    for (const { key, param, transform } of parameters) {
      if (!automated.has(param) || writing.has(param)) continue
      param.cancelScheduledValues(ctx.currentTime)
      const v = toValue(key, initial(latest, key))
      glide(param, transform ? transform(v) : v, ctx.currentTime)
    }
    automated.clear()
  }
  return {
    monitor,
    detector,
    /** Rest after the last sound and everything the effects made of it. */
    rest(now: number) {
      if (!resting && live && inserts.still && now >= activity.until + tail) {
        inserts.output.disconnect(pan)
        resting = true
      }
      return resting && now >= iceUntil
    },
    /** Play the recording from `from` seconds into the song until `to`. */
    playFrozen(pieces: Piece[], from: number, to: number, at: number) {
      for (const { at: start, buffer } of pieces) {
        const begin = Math.max(start, from),
          end = Math.min(start + buffer.duration, to)
        if (end - begin < 0.002) continue
        const src = ctx.createBufferSource(),
          level = ctx.createGain()
        src.buffer = buffer
        src.connect(level).connect(ice)
        // Start on a whole sample. Between two, the browser has to interpolate,
        // which audibly dulls the treble.
        const rate = ctx.sampleRate
        const on = Math.round((at + begin - from) * rate) / rate,
          off = at + end - from
        // A few milliseconds of fade wherever the recording is cut into.
        if (begin > start) {
          level.gain.setValueAtTime(0, on)
          level.gain.linearRampToValueAtTime(1, on + 0.004)
        }
        if (end < start + buffer.duration) {
          level.gain.setValueAtTime(1, Math.max(on + 0.004, off - 0.004))
          level.gain.linearRampToValueAtTime(0, off)
        }
        src.start(on, Math.round((begin - start) * rate) / rate)
        src.stop(off)
        src.addEventListener('ended', () => level.disconnect(), { once: true })
        iceUntil = Math.max(iceUntil, off)
      }
      onWake()
    },
    tap: pan,
    /** What the track's instruments and clips play, before anything changes it. */
    dry: song,
    /** Seconds the song waits here, and notes played by hand don't. */
    get wait() {
      return hold.seconds
    },
    postInsert: duck,
    printed: inserts.output,
    prepareLive() {
      bendSignal(input)
    },
    moveOrbit(x: number, y: number) {
      for (const bus of [input, sequence]) {
        const o = orbitOutput(bus)
        o?.manual('macroX', x)
        o?.manual('macroY', y)
      }
    },
    resetOrbit() {
      orbitOutput(input)?.clear()
      orbitOutput(sequence)?.clear()
    },
    resetLive() {
      orbitOutput(input)?.clear()
      writing.clear()
      if (!latest) return
      const now = ctx.currentTime
      glide(input.gain, 1, now)
      for (const { key, param, transform } of parameters) {
        if (automated.has(param)) continue
        const v = toValue(key, initial(latest, key))
        glide(param, transform ? transform(v) : v, now)
      }
    },
    control(param: import('./model').Parameter, value: number) {
      const now = ctx.currentTime
      if (param === 'macroX' || param === 'macroY') orbitOutput(input)?.manual(param, value)
      else if (param === 'bend') {
        bendSignal(input).offset.setTargetAtTime(toValue(param, value), now, 0.003)
        const strip = orbitOutput(input)
        if (strip?.engine === 'plugin') strip.bend(toValue(param, value))
      } else if (param === 'volume') glide(input.gain, value, now)
      else
        for (const b of parameters)
          if (b.key === param) {
            if (!writing.has(b.param)) {
              b.param.cancelScheduledValues(now)
              automated.delete(b.param)
              writing.add(b.param)
            }
            engage(param)
            const v = toValue(param, value)
            glide(b.param, b.transform ? b.transform(v) : v, now)
          }
    },
    ride,
    automate(track: Track, beat: number, at: number, spb: import('./conductor').TempoMap, boundary: number) {
      orbitOutput(sequence)?.automate(beat, at, spb, boundary, rides)
      for (const [key, data] of rides) if (typeof data !== 'number') ride(key, data, beat, at, spb, boundary)
      if (!rides.has('volume') && track.automation?.length)
        scheduleCurve(sequence.gain, track.automation, beat, at, spb, boundary, ctx.sampleRate)
      if (!track.curves) return
      if (!rides.has('bend') && track.curves.bend?.length)
        scheduleCurve(
          bendSignal(sequence).offset,
          track.curves.bend,
          beat,
          at,
          spb,
          boundary,
          ctx.sampleRate,
          (v) => toValue('bend', v),
        )
      for (const { key, param, transform } of parameters) {
        const curve = track.curves[key]
        if (!curve?.length || writing.has(param) || rides.has(key)) continue
        automated.add(param)
        engage(key)
        scheduleCurve(
          param,
          curve,
          beat,
          at + reaches(key),
          spb,
          boundary,
          ctx.sampleRate,
          (v) => {
            const mapped = toValue(key, v)
            return transform ? transform(mapped) : mapped
          },
          key === 'cutoff' || key === 'eqFreq',
        )
      }
    },
    input,
    inserts,
    get sequence() {
      return sequence
    },
    lighten(on: boolean) {
      drive.oversample = on ? 'none' : '2x'
    },
    // Grid channels are free of automation. Swap their gate at a future
    // audio-clock time without cutting tails from sends or a held MIDI key.
    switchAt(at: number) {
      for (const [old, end] of fading) if (end > at) retire(old, at)
      retire(sequence, at)
      sequence = gain(ctx)
      open(sequence)
      if (latest) configureOrbit(sequence, latest, lastTempo, true)
      sequence.connect(song)
    },
    reset() {
      melt()
      stopFades()
      resetCurves()
      discardOrbit(sequence)
      closeVoices(sequence)
      releaseBend(sequence)
      discard(sequence)
      sequence = gain(ctx)
      open(sequence)
      if (latest) configureOrbit(sequence, latest, lastTempo, true)
      sequence.connect(song)
    },
    close() {
      melt()
      stopFades()
      discardOrbit(sequence)
      closeVoices(sequence)
      releaseBend(sequence)
      discardOrbit(input)
      closeVoices(input)
      releaseBend(input)
      discard(input)
      setTimeout(() => {
        detector.dispose()
        eq.close()
        song.disconnect()
        hold.close()
        thawed.disconnect()
        iceHold.close()
        duck.disconnect()
        for (const entry of sends.values()) entry.node.disconnect()
        sends.clear()
        inserts.dispose()
        monitor.node.disconnect()
        verb.disconnect()
        echo.disconnect()
      }, 30)
    },
    set(track: Track, plan: Route, buses: BusChannels, bpm: number, latency: number) {
      const t = fresh ? 0 : ctx.currentTime
      const own = Math.max(0, latency - fxLatency(track.fx, ctx.sampleRate))
      hold.set(own, fresh)
      iceHold.set(own, fresh)
      inserts.lag(hold.seconds)
      slowest = latency / ctx.sampleRate
      fresh = false
      inserts.set(track.fx, bpm)
      eq.set(track.eqOff ? undefined : track.eq)
      route(track, plan, buses, t)
      glide(volume.gain, plan.dry ? track.volume : 0, t)
      latest = track
      lastTempo = bpm
      if (wide !== wideKit(track)) {
        wide = !wide
        widen(inserts.output)
        widen(ice)
      }
      tail = 1 + 2 * fxTail(track.fx, bpm)
      configureOrbit(input, track, bpm, false)
      configureOrbit(sequence, track, bpm, true)
      for (const { key, param, transform } of parameters) {
        if (automated.has(param) || writing.has(param)) continue
        const v = toValue(key, initial(track, key))
        if (v) engage(key)
        glide(param, transform ? transform(v) : v, t)
      }
    },
  }
}

/** What Studio mode adds after the Master inserts. */
export function studioFinish(ctx: BaseAudioContext, fader: GainNode) {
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
  dc.connect(compressor).connect(fader).connect(ceiling)
  return { input: dc, output: ceiling, compressor }
}

export class Mixer {
  channels = new Map<string, ReturnType<typeof channel>>()
  buses: BusChannels = new Map()
  private eq: Equalizer
  private routes = new Map<string, Route>()
  private stereo?: AnalyserNode[]
  compressor: DynamicsCompressorNode
  monitor: ReturnType<typeof meter>
  master: GainNode
  private direct: GainNode
  private ambience: GainNode
  metro: GainNode
  bus: GainNode
  /** Everything that skips the buses, held level with what goes through them. */
  private dry: GainNode
  private dryHold: Hold
  private metroIn: GainNode
  private metroHold: Hold
  private latency = { tracks: 0, buses: 0, master: 0 }
  delay: DelayNode
  reverb: ConvolverNode
  private inserts: InsertChain
  private bpm = 120
  private fresh = true
  private light = false
  private quietSince = 0
  private readonly wake = () => {
    this.quietSince = Infinity
    for (const bus of this.buses.values()) bus.wake()
  }

  constructor(readonly ctx: BaseAudioContext) {
    this.eq = new Equalizer(ctx)
    this.inserts = new InsertChain(ctx, '@master')
    this.inserts.set()
    this.bus = gain(ctx)
    this.master = gain(ctx, 0.9)
    this.monitor = meter(ctx)
    this.direct = gain(ctx, 0)
    this.inserts.output.connect(this.direct).connect(this.monitor.node)
    this.dry = gain(ctx)
    this.dryHold = new Hold(this.dry, this.bus)
    this.metroIn = gain(ctx)
    this.metroHold = new Hold(this.metroIn, this.dry)
    this.metro = gain(ctx)
    this.metro.connect(this.metroIn)

    // Shared stereo room and tempo-synchronised dotted-eighth tape echo.
    this.reverb = ctx.createConvolver()
    this.reverb.buffer = room(ctx)
    this.ambience = gain(ctx)
    this.ambience.connect(this.dry)
    this.reverb.connect(this.ambience)
    this.delay = ctx.createDelay(4)
    this.delay.delayTime.value = 0.375
    const darken = ctx.createBiquadFilter()
    darken.frequency.value = 4950
    this.delay.connect(darken).connect(gain(ctx, 0.32)).connect(this.delay)
    darken.connect(this.ambience)

    const studio = studioFinish(ctx, this.master)
    this.compressor = studio.compressor
    this.bus.connect(this.eq.input)
    this.eq.output.connect(this.inserts.input)
    this.inserts.output.connect(studio.input)
    studio.output.connect(this.monitor.node).connect(ctx.destination)
  }

  setTrack(track: Track, solo: boolean) {
    let strip = this.channels.get(track.id)
    if (!strip) {
      strip = channel(this.ctx, track.id, this.dry, this.reverb, this.delay, this.wake)
      this.channels.set(track.id, strip)
      if (this.light) strip.lighten(true)
    }
    strip.set(
      track,
      this.routes.get(track.id) ?? { dry: !track.mute && (!solo || track.solo), returns: new Set() },
      this.buses,
      this.bpm,
      this.latency.tracks,
    )
    return strip
  }

  set(project: Project) {
    const retime = this.bpm !== project.bpm || this.fresh
    this.bpm = project.bpm
    this.eq.set(project.eqOff ? undefined : project.eq)
    this.routes = routing(project)
    const latency = (this.latency = mixLatency(project, this.ctx.sampleRate))
    this.dryHold.set(latency.buses, this.fresh)
    this.inserts.lag((latency.tracks + latency.buses) / this.ctx.sampleRate)
    this.metroHold.set(latency.tracks, this.fresh)
    const buses = project.buses || []
    for (const bus of buses) {
      if (!this.buses.has(bus.id)) this.buses.set(bus.id, busChannel(this.ctx, bus, this.bus))
      this.buses.get(bus.id)!.align(bus, latency.buses, latency.tracks)
      this.buses.get(bus.id)!.set(bus, this.bpm)
    }
    for (const [id, node] of this.buses)
      if (!buses.some((q) => q.id === id)) {
        node.close()
        this.buses.delete(id)
      }
    this.inserts.set(project.fx, this.bpm)
    const solo = project.tracks.some((t) => t.solo)
    for (const t of project.tracks) this.setTrack(t, solo)
    for (const t of project.tracks) {
      const tap = t.duck && t.duck.source !== t.id ? this.channels.get(t.duck.source)?.tap : undefined
      this.channels.get(t.id)!.detector.set(tap, t.duck)
    }
    for (const [id, strip] of this.channels) {
      if (project.tracks.some((t) => t.id === id)) continue
      strip.close()
      this.channels.delete(id)
    }
    const now = this.fresh ? 0 : this.ctx.currentTime
    this.fresh = false
    const clean = project.masterMode === 'clean'
    glide(this.master.gain, clean ? 0 : project.master, now)
    glide(this.direct.gain, clean ? project.master : 0, now)
    if (retime) glide(this.delay.delayTime, 45 / project.bpm, now)
  }

  // Offline only. Keep the detector and send graph intact while printing one
  // exact tap, before any master processing and without summing it twice.
  capture(id: string, raw = false, preFader = false, print = false) {
    const target =
      id === '@ambience'
        ? this.ambience
        : id.startsWith('@bus:')
          ? this.buses.get(id.slice(5))?.monitor.node
          : raw
            ? this.channels.get(id)?.dry
            : print
              ? this.channels.get(id)?.printed
              : preFader
              ? this.channels.get(id)?.postInsert
              : this.channels.get(id)?.monitor.node
    if (!target) throw Error('This mixer channel is no longer available.')
    this.monitor.node.disconnect(this.ctx.destination)
    target.connect(this.ctx.destination)
  }
  // Oversampling is the dearest part of the drive stage. Give it up while the
  // audio thread is behind; the added aliasing is far quieter than a dropout.
  lighten(on: boolean) {
    this.light = on
    for (const strip of this.channels.values()) strip.lighten(on)
  }
  /** Rest every track and bus that has nothing left to play. */
  rest() {
    const now = this.ctx.currentTime
    let quiet = true
    for (const strip of this.channels.values()) if (!strip.rest(now)) quiet = false
    if (!quiet) this.quietSince = Infinity
    else {
      this.quietSince = Math.min(this.quietSince, now)
      for (const bus of this.buses.values()) bus.rest(now - this.quietSince)
    }
    return quiet
  }
  /** Seconds the song is behind a track played by hand, or behind silence with no track. */
  behind(id?: string) {
    if (id !== undefined) return this.channels.get(id)?.wait ?? this.latency.tracks / this.ctx.sampleRate
    const { tracks, buses, master } = this.latency
    return (tracks + buses + master) / this.ctx.sampleRate
  }
  meterFor(id?: string) {
    if (!id || id === '@master') return this.monitor
    if (id.startsWith('@bus:')) return this.buses.get(id.slice(5))?.monitor
    return this.channels.get(id)?.monitor
  }

  stereoMonitor() {
    if (!this.stereo) {
      const out = this.ctx.createChannelSplitter(2)
      this.monitor.node.connect(out)
      this.stereo = [0, 1].map((k) => {
        const channel = this.ctx.createAnalyser()
        channel.fftSize = 2048
        out.connect(channel, k)
        return channel
      })
    }
    return this.stereo
  }

  scheduleEffects(w: FxWindow) {
    if (!w.chase && w.map.segments.length === 1) return
    echoTime(this.delay.delayTime, 0.75, w)
    for (const bus of this.buses.values()) bus.inserts.schedule(w)
    this.inserts.schedule(w)
    for (const strip of this.channels.values()) strip.inserts.schedule(w)
  }

  syncEffects(beat: number, time: number) {
    for (const bus of this.buses.values()) bus.inserts.sync(beat, time)
    this.inserts.sync(beat, time)
    for (const strip of this.channels.values()) strip.inserts.sync(beat, time)
  }

  resetMetro() {
    discard(this.metro)
    this.metro = gain(this.ctx)
    this.metro.connect(this.metroIn)
  }
}
