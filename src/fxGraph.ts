import { cycleRate, echoTime, type FxWindow } from './effectTiming'
import { dynamicsNode, dynamicsReady, prepareDynamics } from './dynamics'
import { beatLengths, hasExact, insertDelay, type Fx } from './fx'

type Control = number | (() => number)
const linear = (db: number) => 10 ** (db / 20)
const tau = 2 * Math.PI
const spectra = new Map<string, () => AnalyserNode>()
/** An insert's live spectrum. It is only measured while something is reading it. */
export const fxMonitor = (owner: string, id: string) => spectra.get(owner + '/' + id)?.()
const impulses = new WeakMap<BaseAudioContext, AudioBuffer>()

// A rising, decorrelated, deterministic impulse for reverse reverb. It is
// shared by inserts on one context and stays out of the project file.
function backwards(ctx: BaseAudioContext) {
  let b = impulses.get(ctx)
  if (b) return b
  b = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 1.2), ctx.sampleRate)
  let seed = 112482
  for (let ch = 0; ch < 2; ch++) {
    const data = b.getChannelData(ch)
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      data[i] = (seed / 2147483648) * (i / data.length) ** 3.5 * Math.min(1, (data.length - i) / 420)
    }
  }
  impulses.set(ctx, b)
  return b
}

// Construct one serial chain. Parameters are bound to small update functions
// and ramped on the audio clock. Turning a dial never rebuilds the topology.
function graph(
  ctx: BaseAudioContext,
  owner: string,
  initial: Fx[],
  initialBpm: number,
  clock: { zero: number },
) {
  let nodes: AudioNode[] = []
  const own = <T extends AudioNode>(n: T) => {
    nodes.push(n)
    return n
  }
  let startable = new Set<AudioScheduledSourceNode>()
  const cleanups: (() => void)[] = []
  let syncs: (() => void)[] = []
  let timed: ((w: FxWindow) => void)[] = []
  let endings: (() => void)[] = []
  const inserts: { active(): Built | undefined }[] = []
  // Recent scheduling windows, for an effect that wakes up between them.
  let windows: FxWindow[] = []
  const updates: ((fx: Fx, bpm: number) => void)[] = []
  const input = own(ctx.createGain()),
    output = own(ctx.createGain())
  let cursor: AudioNode = input

  for (const insert of initial) {
    let current = insert,
      p = insert.params,
      bpm = initialBpm
    let setters: (() => void)[] = []
    // Until its processor has loaded, the browser's own compressor stands in.
    const exact = insert.exact && hasExact(insert.type) && dynamicsReady(ctx) ? true : undefined
    function bind(param: AudioParam, value: Control, ramp = 0.009) {
      if (typeof value === 'number') {
        param.value = value
        return
      }
      let last = value()
      param.value = last
      setters.push(() => {
        const next = value()
        if (last === next) return
        last = next
        param.setTargetAtTime(next, ctx.currentTime, ramp)
      })
    }
    function amp(g: Control = 1) {
      const n = own(ctx.createGain())
      bind(n.gain, g)
      return n
    }
    function filter(type: BiquadFilterType, freq: Control, q: Control = -3, gain: Control = 0) {
      const n = own(ctx.createBiquadFilter())
      n.type = type
      bind(
        n.frequency,
        typeof freq === 'function'
          ? () => Math.min(ctx.sampleRate * 0.485, freq())
          : Math.min(ctx.sampleRate * 0.485, freq),
      )
      bind(n.Q, q)
      bind(n.gain, gain)
      return n
    }
    function delay(time: Control, max = 1) {
      const n = own(ctx.createDelay(max))
      bind(n.delayTime, time, 0.018)
      return n
    }
    function shape(fn: (x: number) => number, smooth = false) {
      const n = own(ctx.createWaveShaper())
      n.curve = Float32Array.from({ length: 4097 }, (_, i) => fn(i / 2048 - 1))
      if (smooth) n.oversample = '2x'
      return n
    }
    function osc(freq: Control, wave: OscillatorType = 'sine') {
      const n = own(ctx.createOscillator())
      n.type = wave
      bind(n.frequency, freq)
      n.start()
      startable.add(n)
      return n
    }
    function buffer(fn: (phase: number) => number) {
      const b = ctx.createBuffer(1, 4096, ctx.sampleRate)
      const data = b.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = fn(i / data.length)
      return b
    }
    const beat = () => (beatLengths[p.division] * 60) / bpm
    function makeEcho(multiple = 1) {
      const n = delay(() => beat() * multiple, Math.max(6, 3 * multiple) + 0.1)
      timed.push((w) => echoTime(n.delayTime, beatLengths[p.division] * multiple, w))
      return n
    }
    // Tempo-locked controls are reset when the transport moves. Their
    // offsets refer to the same beat origin as the scheduled notes.
    function rhythmic(fn: (phase: number) => number, multiple = 1) {
      const b = buffer(fn),
        out = amp()
      let source: AudioBufferSourceNode | undefined,
        period = 0
      function restart() {
        const at = ctx.currentTime
        if (source) {
          source.stop(at)
          source.disconnect()
          startable.delete(source)
        }
        period = beat() * multiple
        source = ctx.createBufferSource()
        source.loop = true
        source.buffer = b
        source.playbackRate.value = b.duration / period
        source.connect(out)
        source.start(at, (((((at - clock.zero) / period) % 1) + 1) % 1) * b.duration)
        startable.add(source)
      }
      restart()
      setters.push(() => {
        if (period !== beat() * multiple) restart()
      })
      timed.push((w) =>
        cycleRate(source!.playbackRate, b.duration / (60 * beatLengths[p.division] * multiple), w),
      )
      syncs.push(restart)
      return out
    }
    function blendOsc(freq: Control) {
      const out = amp()
      osc(freq)
        .connect(amp(() => 1 - p.shape / 100))
        .connect(out)
      osc(freq, 'square')
        .connect(amp(() => p.shape / 100))
        .connect(out)
      return out
    }
    function split(signal: AudioNode) {
      const stereo = amp()
      stereo.channelCount = 2
      stereo.channelCountMode = 'explicit'
      return signal.connect(stereo).connect(own(ctx.createChannelSplitter(2)))
    }
    function sum(signal: AudioNode) {
      const mono = amp()
      mono.channelCount = 1
      mono.channelCountMode = 'explicit'
      return signal.connect(mono)
    }
    // Voltage envelope via full-wave rectification and a damped low-pass.
    function envelope(signal: AudioNode, cutoff: Control) {
      return sum(signal.connect(shape(Math.abs))).connect(filter('lowpass', cutoff, -5))
    }
    function threshold(signal: AudioNode, cutoff: Control) {
      return envelope(signal, cutoff)
        .connect(amp(() => 0.5 / linear(p.threshold)))
        .connect(
          shape((x) => {
            const t = Math.max(0, Math.min(1, (x - 0.25) * 2))
            return t * t * (3 - 2 * t)
          }),
        )
    }
    // Two read heads travel across a delay line in opposite phase. A
    // raised-cosine crossfade hides each head's reset at the window edge.
    function pitch(input: AudioNode, ratio: () => number) {
      const out = amp(),
        span = 0.072
      function control(fn: (t: number) => number) {
        const source = own(ctx.createBufferSource())
        const b = buffer(fn)
        source.buffer = b
        source.loop = true
        bind(source.playbackRate, () => (Math.abs(1 - ratio()) / span) * b.duration)
        source.start()
        startable.add(source)
        return source
      }
      for (const phase of [0, 0.5]) {
        const head = delay(0.002 + span / 2, 0.09),
          window = amp(0)
        control((t) => ((t + phase) % 1) - 0.5)
          .connect(amp(() => Math.sign(1 - ratio()) * span))
          .connect(head.delayTime)
        control((t) => 0.5 - 0.5 * Math.cos((t + phase) * tau)).connect(window.gain)
        input.connect(head).connect(window).connect(out)
      }
      return out
    }
    // Hall uses a four-line orthogonal feedback network. Plate uses six
    // independent, more tightly spaced combs and an all-pass diffuser.
    function space(signal: AudioNode, plate = false) {
      const times = plate
        ? [0.0237, 0.0289, 0.0313, 0.0347, 0.0397, 0.0421]
        : [0.0437, 0.0523, 0.0617, 0.0719]
      const source = sum(signal)
        .connect(delay(() => p.predelay / 1000, 0.21))
        .connect(filter('highpass', plate ? 180 : 90))
      const lines = times.map((t) => delay(t, 0.08))
      // A browser adds a tiny delay wherever it breaks into a loop, and with lines wired straight to
      // each other every path got a different one. Then the sound grows until it is only noise. When all
      // paths meet in one place first, the lines stay in step and the tail always dies away.
      const hub = own(ctx.createChannelMerger(lines.length)),
        split = own(ctx.createChannelSplitter(lines.length))
      if (!plate) {
        hub.connect(split)
        lines.forEach((line, i) => split.connect(line, i))
      }
      const merge = own(ctx.createChannelMerger(2))
      const returns = [amp(plate ? 0.21 : 0.28), amp(plate ? 0.21 : 0.28)]
      lines.forEach((line, i) => {
        source.connect(line)
        const damp = line.connect(filter('lowpass', () => p.tone))
        const feedback = damp.connect(amp(() => 0.001 ** (times[i] / p.decay)))
        if (plate) feedback.connect(line)
        else {
          const matrix = [
            [1, 1, 1, 1],
            [1, -1, 1, -1],
            [1, 1, -1, -1],
            [1, -1, -1, 1],
          ]
          lines.forEach((_, j) => feedback.connect(amp(matrix[i][j] * 0.5)).connect(hub, 0, j))
        }
        damp.connect(amp(i % 3 === 0 ? -1 : 1)).connect(returns[i % 2])
      })
      returns.forEach((v, i) => {
        let node: AudioNode = v
        for (const f of plate ? [470, 930, 1530, 2380, 3700] : [410, 1300, 2400])
          node = node.connect(filter('allpass', f * (1 + i * 0.085), 1.5))
        node.connect(merge, 0, i)
      })
      return merge
    }

    const src = cursor,
      fxOut = amp(),
      wet = amp(() => (current.bypass ? 0 : current.mix))
    const tone = () => filter('lowpass', () => p.tone)
    const drive = () => amp(() => linear(p.drive))
    const outputLevel = () => amp(() => linear(p.level))
    const depth = () => p.depth / 100
    const rate = () => p.rate
    const feedback = () => p.feedback / 100
    const type = insert.type
    const process = () => {
      let effect: AudioNode
      switch (type) {
        case 'eq':
          effect = src.connect(
            filter(
              'peaking',
              () => p.freq,
              () => p.q,
              () => p.gain,
            ),
          )
          break
        case 'notch':
          effect = src.connect(
            filter(
              'notch',
              () => p.freq,
              () => p.q,
            ),
          )
          break
        case 'filter':
          effect = src
            .connect(
              filter(
                'highpass',
                () => p.low,
                () => p.resonance,
              ),
            )
            .connect(
              filter(
                'lowpass',
                () => p.high,
                () => p.resonance,
              ),
            )
          break
        case 'tilt':
          effect = src
            .connect(
              filter(
                'lowshelf',
                () => p.pivot,
                1,
                () => -p.tilt,
              ),
            )
            .connect(
              filter(
                'highshelf',
                () => p.pivot,
                1,
                () => p.tilt,
              ),
            )
            .connect(outputLevel())
          break
        case 'presence': {
          const bus = amp()
          src.connect(bus)
          src
            .connect(filter('highpass', () => p.freq))
            .connect(drive())
            .connect(shape((x) => Math.tanh(x * 1.7), true))
            .connect(filter('highpass', () => p.freq))
            .connect(amp(() => p.air * 0.006))
            .connect(bus)
          effect = bus
          break
        }
        case 'bass': {
          const bus = amp()
          src
            .connect(
              filter(
                'lowshelf',
                () => p.freq,
                1,
                () => p.gain,
              ),
            )
            .connect(bus)
          src
            .connect(filter('lowpass', () => p.freq))
            .connect(amp(3))
            .connect(shape((x) => Math.abs(x), true))
            .connect(filter('highpass', () => p.freq))
            .connect(amp(() => p.harmonics * 0.009))
            .connect(bus)
          effect = bus
          break
        }
        case 'compressor':
        case 'parallel':
        case 'limiter': {
          if (exact) {
            const limit = type === 'limiter'
            const unit = dynamicsNode(ctx, limit ? 'limiter' : 'compressor')
            own(unit.node)
            endings.push(unit.stop)
            bind(unit.param('release'), () => p.release / 1000)
            if (limit) {
              bind(unit.param('ceiling'), () => p.ceiling)
              effect = src.connect(amp(() => linear(p.input))).connect(unit.node)
            } else {
              bind(unit.param('threshold'), () => p.threshold)
              bind(unit.param('attack'), () => p.attack / 1000)
              bind(unit.param('ratio'), type === 'parallel' ? 12 : () => p.ratio)
              effect = src.connect(unit.node).connect(amp(() => linear(p.makeup)))
            }
            break
          }
          // The sound of songs made before these effects matched their settings.
          const c = own(ctx.createDynamicsCompressor())
          const limit = type === 'limiter'
          bind(c.threshold, limit ? () => p.ceiling - 2 : () => p.threshold)
          bind(c.attack, limit ? 0.001 : () => p.attack / 1000)
          bind(c.release, () => p.release / 1000)
          bind(c.ratio, limit ? 20 : type === 'parallel' ? 12 : () => p.ratio)
          c.knee.value = limit ? 1 : type === 'parallel' ? 12 : 7
          if (limit) {
            effect = src
              .connect(amp(() => linear(p.input)))
              .connect(c)
              .connect(amp(() => 1 / linear(p.ceiling)))
              .connect(shape((x) => x))
              .connect(amp(() => linear(p.ceiling)))
          } else {
            // Compensate for the native compressor's automatic makeup gain.
            effect = src
              .connect(c)
              .connect(
                amp(() =>
                  linear(p.makeup + 0.6 * p.threshold * (1 - 1 / (type === 'parallel' ? 12 : p.ratio))),
                ),
              )
          }
          break
        }
        case 'gate': {
          const vca = amp(() => linear(p.floor))
          threshold(src, () => Math.min(160, 550 / p.release))
            .connect(amp(() => 1 - linear(p.floor)))
            .connect(vca.gain)
          effect = src.connect(vca)
          break
        }
        case 'deesser': {
          const bus = amp(),
            vca = amp(1)
          const high = src.connect(filter('highpass', () => p.freq)).connect(filter('highpass', () => p.freq))
          src
            .connect(filter('lowpass', () => p.freq))
            .connect(filter('lowpass', () => p.freq))
            .connect(bus)
          threshold(high, 120)
            .connect(amp(() => -p.amount / 100))
            .connect(vca.gain)
          high.connect(vca).connect(bus)
          effect = bus
          break
        }
        case 'transient': {
          const diff = amp(4)
          envelope(src, 160).connect(diff)
          envelope(src, () => 360 / p.length)
            .connect(amp(-1))
            .connect(diff)
          const vca = amp(() => linear(p.sustain))
          diff
            .connect(shape((x) => Math.sqrt(Math.max(0, x))))
            .connect(amp(() => linear(p.punch) - 1))
            .connect(vca.gain)
          effect = src.connect(vca)
          break
        }
        case 'clipper':
        case 'diode':
        case 'valve':
        case 'rectify':
        case 'sineDrive':
        case 'crossover':
        case 'scream':
        case 'cabinet': {
          const curves: Record<string, (x: number) => number> = {
            clipper: (x) => Math.max(-0.55, Math.min(0.55, x)),
            diode: (x) => (x < 0 ? 0.35 * Math.tanh(4 * x) : 0.72 * Math.tanh(2 * x)),
            valve: (x) => Math.tanh(x * 1.3 + 0.24) - Math.tanh(0.24),
            rectify: (x) => Math.abs(x) * 1.22,
            sineDrive: (x) => Math.sin(x * 5.4) * 0.55,
            crossover: (x) => Math.sign(x) * Math.max(0, Math.abs(x) - 0.09),
            scream: (x) => 0.47 * Math.tanh(x * 5),
            cabinet: (x) => 0.72 * Math.atan(2 * x),
          }
          let input: AudioNode = src.connect(
            filter('highpass', type === 'scream' ? 470 : type === 'cabinet' ? 92 : 28),
          )
          if (type === 'scream') input = input.connect(filter('peaking', 960, 0.84, 8))
          let output: AudioNode = input
            .connect(drive())
            .connect(shape(curves[type], true))
            .connect(filter('highpass', 26))
          if (type === 'cabinet')
            output = output.connect(filter('peaking', 135, 2, 5)).connect(filter('lowpass', 3700, 1))
          effect = output.connect(tone()).connect(outputLevel())
          break
        }
        case 'autoWah': {
          const f = filter(
            'bandpass',
            () => p.freq,
            () => Math.pow(10, p.resonance / 20),
          )
          envelope(src, 18)
            .connect(amp(() => depth() * 9000))
            .connect(f.detune)
          effect = src.connect(f).connect(amp(1.7))
          break
        }
        case 'rotary': {
          const bus = amp(),
            rotor = own(ctx.createStereoPanner()),
            wobble = delay(0.006, 0.03),
            lfo = osc(rate)
          lfo.connect(amp(depth)).connect(rotor.pan)
          lfo.connect(amp(() => depth() * 0.0012)).connect(wobble.delayTime)
          src.connect(filter('lowpass', () => p.freq)).connect(bus)
          src
            .connect(filter('highpass', () => p.freq))
            .connect(wobble)
            .connect(rotor)
            .connect(bus)
          effect = bus
          break
        }
        case 'chopper': {
          const gate = amp(() => 1 - 0.5 * depth())
          osc(rate, 'square')
            .connect(filter('lowpass', 200))
            .connect(amp(() => depth() * 0.5))
            .connect(gate.gain)
          effect = src.connect(gate)
          break
        }
        case 'formant': {
          const bus = amp(1.18)
          src
            .connect(
              filter(
                'bandpass',
                () => p.freq,
                () => p.q,
              ),
            )
            .connect(bus)
          src
            .connect(
              filter(
                'bandpass',
                () => p.second,
                () => p.q * 1.4,
              ),
            )
            .connect(amp(0.75))
            .connect(bus)
          effect = bus
          break
        }
        case 'pump': {
          const vca = amp()
          rhythmic((t) => -Math.pow(1 - t, 3))
            .connect(amp(depth))
            .connect(vca.gain)
          effect = src.connect(vca)
          break
        }
        case 'duckEcho': {
          const echo = makeEcho(),
            vca = amp()
          const bus = src.connect(echo).connect(tone())
          bus.connect(amp(feedback)).connect(echo)
          envelope(src, 6)
            .connect(amp(5))
            .connect(shape((x) => -Math.max(0, x)))
            .connect(amp(depth))
            .connect(vca.gain)
          effect = bus.connect(vca)
          break
        }
        case 'multiTap': {
          const bus = amp()
          for (const [i, pos] of [-1, 0.12, 1].entries()) {
            const pan = own(ctx.createStereoPanner())
            bind(pan.pan, () => pos * depth())
            src
              .connect(makeEcho(i + 1))
              .connect(amp(0.7 ** (i + 1)))
              .connect(pan)
              .connect(bus)
          }
          effect = bus.connect(tone())
          break
        }
        case 'double': {
          const copy = delay(() => p.time / 1000, 0.08)
          osc(rate)
            .connect(amp(() => depth() * 0.003))
            .connect(copy.delayTime)
          effect = src.connect(copy)
          break
        }
        case 'lofiBox':
          effect = src
            .connect(
              filter(
                'bandpass',
                () => p.freq,
                () => p.q,
              ),
            )
            .connect(drive())
            .connect(shape((x) => 0.46 * Math.tanh(x * 3), true))
            .connect(filter('lowpass', 4200))
          break
        case 'subCut':
          effect = src.connect(filter('highpass', () => p.freq)).connect(filter('highpass', () => p.freq))
          break
        case 'airBand':
          effect = src.connect(
            filter(
              'highshelf',
              () => p.freq,
              0,
              () => p.gain,
            ),
          )
          break
        case 'contour':
          effect = src
            .connect(filter('lowshelf', 165, 0, () => p.low))
            .connect(filter('highshelf', 4700, 0, () => p.high))
            .connect(outputLevel())
          break
        case 'overdrive':
          effect = src
            .connect(filter('highpass', 65))
            .connect(drive())
            .connect(shape((x) => 0.74 * Math.tanh(x * 1.6), true))
            .connect(tone())
            .connect(outputLevel())
          break
        case 'fuzz': {
          const clipped = src.connect(drive()).connect(shape((x) => Math.tanh(7 * x), true)),
            bus = amp(0.39)
          clipped.connect(amp(() => 1 - p.octave / 100)).connect(bus)
          clipped
            .connect(shape((x) => 2 * Math.abs(x), true))
            .connect(amp(() => p.octave / 100))
            .connect(bus)
          effect = bus.connect(filter('highpass', 85)).connect(tone())
          break
        }
        case 'bitcrusher': {
          // Quantise at a fixed resolution and rescale before and after it.
          const quant = own(ctx.createWaveShaper())
          let bits = 0
          const quantize = () => {
            if (p.bits === bits) return
            bits = p.bits
            const half = 2 ** (bits - 1)
            quant.curve = Float32Array.from(
              { length: 65537 },
              (_, i) => Math.round((i / 32768 - 1) * half) / half,
            )
          }
          quantize()
          setters.push(quantize)
          effect = src
            .connect(amp(() => linear(p.input)))
            .connect(quant)
            .connect(amp(() => 1 / linear(p.input)))
            .connect(tone())
          break
        }
        case 'wavefold': {
          const pre = src.connect(amp(() => linear(p.drive) / 16))
          const bias = own(ctx.createConstantSource())
          bind(bias.offset, () => p.bias / 16)
          bias.start()
          startable.add(bias)
          bias.connect(pre)
          effect = pre
            .connect(shape((x) => Math.sin(16 * x) * 0.48, true))
            .connect(filter('highpass', 38))
            .connect(tone())
          break
        }
        case 'tape': {
          const tape = delay(0.008, 0.02)
          osc(0.47)
            .connect(amp(() => p.wow * 0.000054))
            .connect(tape.delayTime)
          osc(6.2)
            .connect(amp(() => p.flutter * 0.000004))
            .connect(tape.delayTime)
          effect = src
            .connect(tape)
            .connect(filter('peaking', 110, 0.8, 1.6))
            .connect(drive())
            .connect(shape((x) => Math.tanh(x * 1.45) * 0.78, true))
            .connect(tone())
            .connect(amp(() => linear(-p.drive * 0.55)))
          break
        }
        case 'chorus':
        case 'vibrato': {
          const channels = split(src),
            merge = own(ctx.createChannelMerger(2))
          const lfo = osc(rate)
          for (const ch of [0, 1]) {
            const pitchMod = type === 'vibrato'
            const tap = delay(pitchMod ? 0.036 : () => p.delay / 1000, 0.08)
            const depthScale = () =>
              pitchMod
                ? ((2 ** (p.depth / 1200) - 1) / (tau * p.rate)) * (ch ? 1 - (2 * p.fade) / 100 : 1)
                : depth() * 0.004 * (ch ? 1 - p.spread / 50 : 1)
            lfo.connect(amp(depthScale)).connect(tap.delayTime)
            channels.connect(tap, ch, 0)
            tap.connect(merge, 0, ch)
          }
          effect = merge
          break
        }
        case 'flanger': {
          const tap = delay(0.005, 0.018)
          osc(rate, 'triangle')
            .connect(amp(() => depth() * 0.00475))
            .connect(tap.delayTime)
          tap.connect(filter('lowpass', 8500)).connect(amp(feedback)).connect(tap)
          effect = src.connect(tap)
          break
        }
        case 'phaser': {
          const lfo = osc(rate).connect(amp(() => depth() * 2200))
          let stage = src
          for (const multiple of [0.6, 0.9, 1.45, 2.15]) {
            const filterNode = filter('allpass', () => p.freq * multiple, 0.7)
            lfo.connect(filterNode.detune)
            stage = stage.connect(filterNode)
          }
          effect = stage
          break
        }
        case 'tremolo':
        case 'autopan': {
          const wave = blendOsc(rate)
          if (type === 'tremolo') {
            const vca = amp(() => 1 - depth() * 0.5)
            wave.connect(amp(() => depth() * 0.5)).connect(vca.gain)
            effect = src.connect(vca)
          } else {
            const pan = own(ctx.createStereoPanner())
            wave.connect(amp(depth)).connect(pan.pan)
            effect = src.connect(pan)
          }
          break
        }
        case 'stereo': {
          const channels = split(src),
            merge = own(ctx.createChannelMerger(2))
          const left = amp(),
            right = delay(() => p.haas / 1000, 0.035)
          channels.connect(left, 0)
          channels.connect(right, 1)
          for (const [ch, input, opposite] of [
            [0, left, right],
            [1, right, left],
          ] as const) {
            input.connect(amp(() => 0.5 + p.width / 200)).connect(merge, 0, ch)
            opposite.connect(amp(() => 0.5 - p.width / 200)).connect(merge, 0, ch)
          }
          const pan = own(ctx.createStereoPanner())
          bind(pan.pan, () => p.balance / 100)
          effect = merge.connect(pan)
          break
        }
        case 'delay':
        case 'comb': {
          const tap = type === 'comb' ? delay(() => 1 / p.freq, 0.04) : makeEcho()
          const echo = src.connect(tap).connect(tone())
          echo.connect(amp(feedback)).connect(tap)
          effect = echo
          break
        }
        case 'pingpong': {
          const merge = own(ctx.createChannelMerger(2)),
            left = makeEcho(),
            right = makeEcho()
          sum(src).connect(left)
          const a = left.connect(tone()),
            b = right.connect(tone())
          a.connect(amp(feedback)).connect(right)
          b.connect(amp(feedback)).connect(left)
          a.connect(merge, 0, 0)
          b.connect(merge, 0, 1)
          effect = merge
          break
        }
        case 'slapback': {
          const echo = sum(src).connect(tone()),
            merge = own(ctx.createChannelMerger(2))
          echo.connect(delay(() => p.time / 1000, 0.3)).connect(merge, 0, 0)
          echo.connect(delay(() => (p.time + p.offset) / 1000, 0.3)).connect(merge, 0, 1)
          effect = merge
          break
        }
        case 'reverb':
        case 'plate':
          effect = space(src, type === 'plate')
          break
        case 'shimmer':
          effect = space(pitch(src, () => 2))
          break
        case 'reverse': {
          const ir = own(ctx.createConvolver())
          ir.buffer = backwards(ctx)
          effect = src
            .connect(delay(() => p.time / 1000, 0.5))
            .connect(tone())
            .connect(ir)
            .connect(amp(() => linear(p.level) * 2))
          break
        }
        case 'ringmod': {
          const vca = amp(0)
          blendOsc(() => p.freq).connect(vca.gain)
          effect = src.connect(vca).connect(tone())
          break
        }
        case 'pitch':
          effect = pitch(src, () => 2 ** ((p.pitch + p.fine / 100) / 12)).connect(tone())
          break
        case 'telephone':
          effect = src
            .connect(filter('highpass', () => p.freq / (1.1 + p.width * 0.04)))
            .connect(filter('lowpass', () => p.freq * (1.15 + p.width * 0.028)))
            .connect(filter('peaking', () => p.freq, 1.5, 5))
            .connect(drive())
            .connect(shape((x) => Math.tanh(2 * x) * 0.47, true))
          break
        case 'robot': {
          const vca = amp(0)
          envelope(src, 56).connect(amp(2.4)).connect(vca.gain)
          effect = osc(() => p.freq, 'sawtooth')
            .connect(vca)
            .connect(
              filter(
                'peaking',
                () => p.formant,
                2,
                () => p.resonance,
              ),
            )
            .connect(filter('lowpass', 5200))
          break
        }
        case 'wobble': {
          const f = filter(
            'lowpass',
            () => p.freq,
            () => p.resonance,
          )
          rhythmic((t) => Math.sin(tau * t))
            .connect(amp(() => depth() * 3200))
            .connect(f.detune)
          effect = src.connect(f)
          break
        }
        case 'stutter': {
          const capture = amp(0),
            bus = amp()
          rhythmic((t) => (t >= 0.25 ? 0 : Math.max(0, Math.min(1, t * 220, (0.25 - t) * 220))), 4).connect(
            capture.gain,
          )
          src.connect(capture).connect(bus)
          for (const i of [1, 2, 3]) {
            capture
              .connect(makeEcho(i))
              .connect(amp(() => (1 - p.decay / 100) ** i))
              .connect(bus)
          }
          effect = bus.connect(tone())
          break
        }
        default:
          throw new Error('Unknown audio effect')
      }
      return effect
    }
    const base = setters
    let built: Built | undefined
    let resting = 0
    // A bypassed effect has no nodes at all. Build it afresh when it's turned
    // on, so no stale echo is left in its delay lines.
    function build() {
      const outer = { nodes, startable, syncs, timed, endings }
      built = {
        nodes: (nodes = []),
        startable: (startable = new Set()),
        syncs: (syncs = []),
        timed: (timed = []),
        endings: (endings = []),
        setters: (setters = []),
      }
      process().connect(wet)
      ;({ nodes, startable, syncs, timed, endings } = outer)
      setters = base
      const now = ctx.currentTime
      windows.forEach((w, i) => {
        if (windows[i + 1]?.at <= now || !built!.timed.length) return
        const late = Math.max(0, now - w.at)
        const from = late ? Math.min(w.to, w.map.advance(w.from, late)) : w.from
        built!.timed.forEach((apply) => apply({ ...w, from, at: w.at + late, chase: w.chase || late > 0 }))
      })
    }
    function rest() {
      built?.startable.forEach((source) => source.stop())
      built?.endings.forEach((end) => end())
      built?.nodes.forEach((node) => node.disconnect())
      built = undefined
    }
    const idle = () => !!current.bypass || !current.mix
    inserts.push({ active: () => built })
    // Some effects hold their sound back a little. Hold the dry sound back as
    // much when blending the two, to avoid comb filtering.
    const latency = insertDelay({ type, exact }, ctx.sampleRate) / ctx.sampleRate
    const aligned = latency ? src.connect(delay(latency, 0.1)) : src
    const dry = amp(() => (current.bypass || !current.mix ? (latency ? 0 : 1) : 1 - current.mix))
    if (latency) {
      const direct = src.connect(amp(() => (current.bypass || !current.mix ? 1 : 0)))
      direct.connect(fxOut)
    }
    aligned.connect(dry).connect(fxOut)
    wet.connect(fxOut)
    if (!idle()) build()
    cursor = fxOut
    if (!('startRendering' in ctx)) {
      // Even an unconnected analyser keeps everything before it computing.
      const key = owner + '/' + insert.id
      let analyser: AnalyserNode | undefined
      let timer = 0
      const stop = () => {
        if (analyser) fxOut.disconnect(analyser)
        analyser = undefined
      }
      const read = () => {
        if (!analyser) {
          analyser = ctx.createAnalyser()
          analyser.fftSize = 1024
          analyser.smoothingTimeConstant = 0.77
          fxOut.connect(analyser)
        }
        clearTimeout(timer)
        timer = window.setTimeout(stop, 1000)
        return analyser
      }
      spectra.set(key, read)
      cleanups.push(() => {
        clearTimeout(timer)
        stop()
        if (spectra.get(key) === read) spectra.delete(key)
      })
    }
    updates.push((next, tempo) => {
      if (current === next && bpm === tempo) return
      current = next
      p = next.params
      bpm = tempo
      setters.forEach((update) => update())
      built?.setters.forEach((update) => update())
      clearTimeout(resting)
      if (!idle()) {
        if (!built) build()
      } else if (built) resting = window.setTimeout(rest, 80)
    })
    cleanups.push(() => {
      clearTimeout(resting)
      rest()
    })
  }
  cursor.connect(output)
  return {
    input,
    output,
    set(list: Fx[], bpm: number) {
      updates.forEach((fn, i) => fn(list[i], bpm))
    },
    schedule(window: FxWindow) {
      const now = ctx.currentTime
      windows = window.chase ? [window] : [...windows.filter((w, i) => !(windows[i + 1]?.at <= now)), window]
      for (const insert of inserts) insert.active()?.timed.forEach((apply) => apply(window))
    },
    sync() {
      windows = []
      for (const insert of inserts) insert.active()?.syncs.forEach((restart) => restart())
    },
    /** Free of tempo-locked movement, which has to keep running in time. */
    get still() {
      return inserts.every((insert) => !insert.active()?.syncs.length)
    },
    dispose() {
      cleanups.forEach((fn) => fn())
      nodes.forEach((node) => node.disconnect())
    },
  }
}

type Built = {
  nodes: AudioNode[]
  startable: Set<AudioScheduledSourceNode>
  syncs: (() => void)[]
  timed: ((w: FxWindow) => void)[]
  endings: (() => void)[]
  setters: (() => void)[]
}

export class InsertChain {
  readonly input: GainNode
  readonly output: GainNode
  private order = ''
  private active?: ReturnType<typeof graph>
  private clock = { zero: 0 }
  private late = 0
  private bpm = 120
  private entries?: Fx[]
  private closed = false
  constructor(
    private ctx: BaseAudioContext,
    private owner: string,
  ) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
  }
  set(fx: Fx[] = [], bpm = this.bpm) {
    if (this.active && this.entries === fx && this.bpm === bpm) return
    this.entries = fx
    this.bpm = bpm
    const ready = dynamicsReady(this.ctx)
    if (!ready && fx.some((f) => f.exact) && !('startRendering' in this.ctx))
      prepareDynamics(this.ctx).then(
        () => {
          const { entries } = this
          this.entries = undefined
          if (!this.closed) this.set(entries)
        },
        () => {},
      )
    const order = fx.map((f) => f.id + ':' + f.type + (f.exact && ready ? '!' : '')).join('/')
    if (this.active && order === this.order) {
      this.active.set(fx, bpm)
      return
    }
    const old = this.active
    this.order = order
    const next = graph(this.ctx, this.owner, fx, bpm, this.clock)
    this.active = next
    this.input.connect(next.input)
    next.output.connect(this.output)
    if (!old) return
    const close = () => {
      this.input.disconnect(old.input)
      old.dispose()
    }
    if ('startRendering' in this.ctx) {
      close()
      return
    }
    const t = this.ctx.currentTime
    next.output.gain.setValueAtTime(0, t)
    next.output.gain.linearRampToValueAtTime(1, t + 0.018)
    old.output.gain.cancelScheduledValues(t)
    old.output.gain.setTargetAtTime(0, t, 0.005)
    setTimeout(close, 70)
  }
  schedule(window: FxWindow) {
    this.active?.schedule(this.late ? { ...window, at: window.at + this.late } : window)
  }
  /** Say how many seconds late the song gets here, so tempo-locked movement stays with it. */
  lag(seconds: number) {
    this.clock.zero += seconds - this.late
    this.late = seconds
  }
  sync(beat: number, time: number) {
    this.clock.zero = time + this.late - (beat * 60) / this.bpm
    this.active?.sync()
  }
  get still() {
    return this.active?.still ?? true
  }
  dispose() {
    this.closed = true
    if (this.active) this.input.disconnect(this.active.input)
    this.active?.dispose()
    this.active = undefined
    this.output.disconnect()
  }
}
