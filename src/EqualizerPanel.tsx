import { tone, useLight } from './look/look'
import { fit, Stereo } from './suite/Stereo'
import { useState, useRef, useEffect, useMemo, type PointerEvent } from 'react'
import {
  Activity,
  Power,
  Trash2,
  Plus,
  SlidersHorizontal,
  RotateCcw,
  ChevronDown,
  Pause,
  Play,
} from 'lucide-react'
import { type Band, bandTypes, clamp, uid } from './model'
import { type S, css, Btn, Menu } from './ui'
import { defaultBands, eqPresets, bandPreset, hasGain, busKey } from './routing'
import { configureBand } from './equalizer'
import { engine } from './audio'
import { drag } from './utils'
import './console.css'
import './equalizer.css'

const colors = ['#ff8c78', '#ffc571', '#c1ec84', '#66dabc', '#6cd4ff', '#a99dff', '#ec9fd2', '#ff996e']
const labels: Record<Band['type'], string> = {
  lowshelf: 'Low shelf',
  highshelf: 'High shelf',
  peaking: 'Bell',
  highpass: 'Low cut',
  lowpass: 'High cut',
  bandpass: 'Band pass',
  notch: 'Notch',
}
const freqTicks = [
  20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1250,
  1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 12500, 15000, 20000,
]
const major = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
const xFor = (hz: number) => Math.log10(hz / 20) / 3
const hzFor = (x: number) => 20 * 1000 ** clamp(x, 0, 1)
const short = (n: number) => (n >= 1000 ? Math.round(n / 100) / 10 + 'k' : Math.round(n) + '')
const yFor = (db: number) => 0.5 - db / 48
function Spectrum({ id, freeze }: { id: string; freeze: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (freeze) return
    let frame = 0,
      stamp = -1,
      held = new Float32Array(384)
    let bins = new Float32Array(2048)
    function paint(now: number) {
      frame = requestAnimationFrame(paint)
      if (now - stamp < 30) return
      stamp = now
      const { g, w, h } = fit(el)
      g.clearRect(0, 0, w, h)
      const meter = engine.spectrum(id)
      if (!meter || !w || !h) return
      if (meter.fftSize < 4096) meter.fftSize = 4096
      if (bins.length !== meter.frequencyBinCount) bins = new Float32Array(meter.frequencyBinCount)
      meter.smoothingTimeConstant = 0.76
      meter.getFloatFrequencyData(bins)
      const nyquist = meter.context.sampleRate / 2
      const grad = g.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, tone('#9eaac693'))
      grad.addColorStop(1, tone('#8f9fbd12'))
      g.beginPath()
      for (let j = 0; j < held.length; j++) {
        const fraction = j / (held.length - 1),
          x = w * fraction
        const start = (hzFor(fraction) * bins.length) / nyquist
        const a = Math.min(bins.length - 1, Math.max(1, Math.floor(start)))
        const b = Math.min(
          bins.length - 1,
          Math.max(a, Math.floor((hzFor((j + 1) / (held.length - 1)) * bins.length) / nyquist)),
        )
        let highest = bins[a]
        if (b === a && Number.isFinite(highest) && Number.isFinite(bins[a + 1]))
          highest += (bins[a + 1] - highest) * Math.max(0, start - a)
        for (let k = a; k <= b && a !== b; k++) highest = Math.max(highest, bins[k])
        const amp = clamp((highest + 92) / 85, 0, 1)
        held[j] = Math.max(amp, held[j] - 0.019)
        g.lineTo(x, (1 - held[j]) * h)
      }
      g.strokeStyle = tone('#b7c5df70')
      g.lineWidth = 1
      g.stroke()
      g.lineTo(w, h)
      g.lineTo(0, h)
      g.closePath()
      g.fillStyle = grad
      g.fill()
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [id, freeze])
  return <canvas ref={ref} className="eq-spectrum" aria-label="Post-fader frequency spectrum" />
}
function Response({ bands, selected, bypass }: { bands: Band[]; selected: number; bypass: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const light = useLight()
  const [filter] = useState(() => new OfflineAudioContext(1, 1, 48000).createBiquadFilter())
  useEffect(() => {
    const el = ref.current!
    function draw() {
      const { g, w, h } = fit(el)
      if (!w || !h) return
      g.clearRect(0, 0, w, h)
      const n = Math.max(120, Math.min(1240, Math.round(w)))
      const frequencies = Float32Array.from({ length: n + 1 }, (_, j) => hzFor(j / n))
      const magnitude = new Float32Array(n + 1),
        phase = new Float32Array(n + 1),
        all = new Float32Array(n + 1)
      const render = (db: Float32Array, color: string, main = false) => {
        g.beginPath()
        for (let j = 0; j <= n; j++) g.lineTo((j / n) * w, yFor(db[j]) * h)
        g.lineWidth = main ? 2 : 1.3
        g.strokeStyle = color
        g.stroke()
        if (!main) {
          g.lineTo(w, h / 2)
          g.lineTo(0, h / 2)
          g.closePath()
          g.fillStyle = tone(colors[selected]) + '1e'
          g.fill()
        }
      }
      if (!bypass)
        for (const [index, b] of bands.entries()) {
          if (b.off) continue
          configureBand(filter, b, true)
          filter.getFrequencyResponse(frequencies, magnitude, phase)
          for (let j = 0; j <= n; j++) {
            magnitude[j] = 20 * Math.log10(Math.max(0.00001, magnitude[j]))
            all[j] += magnitude[j]
          }
          if (index === selected) render(magnitude, colors[selected] + '98')
        }
      render(all, tone(bypass ? '#999ea7' : '#f0f5ef'), true)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    return () => observer.disconnect()
  }, [bands, selected, bypass, filter, light])
  return <canvas ref={ref} className="eq-response" aria-label="Combined EQ response" />
}
function Value({
  label,
  n,
  range,
  set,
  step,
}: {
  label: string
  n: number
  range: [number, number]
  set: (v: number) => void
  step: number
}) {
  const [text, edit] = useState<string>()
  return (
    <label className="eq-number">
      <span
        onPointerDown={(e) =>
          drag(e, (x, y, m) => set(clamp(n + (x - y) * step * (m.shiftKey ? 0.1 : 1), ...range)))
        }
      >
        {label}
      </span>
      <input
        aria-label={'Band ' + label}
        type="text"
        inputMode="decimal"
        value={text ?? Number(n.toFixed(label === 'Hz' ? 0 : 2))}
        onChange={(e) => edit(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          if (text?.trim() && Number.isFinite(+text)) set(clamp(+text, ...range))
          edit(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            edit(undefined)
            set(clamp(n + step * (e.key === 'ArrowUp' ? 1 : -1), ...range))
          }
        }}
      />
    </label>
  )
}

export default function EqualizerPanel({ s }: S) {
  const target = s.masterTarget ? s.project : s.mixBus || s.track
  const blank = useMemo(() => defaultBands(), [s.channelKey])
  const bands = target.eq?.length ? target.eq : blank
  const [selected, select] = useState(2),
    [freeze, hold] = useState(false),
    [show, scope] = useState(innerWidth > 730)
  const [cursor, move] = useState<[number, number]>()
  const index = Math.min(bands.length - 1, selected)
  const band = bands[index]
  const graph = useRef<HTMLDivElement>(null)
  const bypass = !!target.eqOff
  const key = 'eq-' + s.channelKey
  function toggle() {
    const patch = { eqOff: !bypass }
    if (s.masterTarget) s.patch(patch)
    else if (s.mixBus) s.modBus(s.mixBus, patch)
    else s.modTrack(s.track, patch)
  }
  function patch(j: number, v: Partial<Band>, group = '') {
    s.updateEQ(
      bands.map((b, q) => (j === q ? { ...b, ...v } : b)),
      group ? key + j + group : undefined,
    )
  }
  function add(hz = 800, db = 0) {
    if (bands.length >= 8) {
      s.tell('An EQ can have up to eight bands. Remove one first.')
      return
    }
    s.updateEQ([...bands, { id: uid(), type: 'peaking', freq: hz, q: 1.2, gain: db, off: false }])
    select(bands.length)
  }
  function down(e: PointerEvent, j: number) {
    if (e.button) return
    e.stopPropagation()
    select(j)
    const b = bands[j],
      r = graph.current!.getBoundingClientRect(),
      id = uid()
    drag(e, (x, y, m) => {
      if (Math.abs(x) + Math.abs(y) < 2) return
      const k = m.shiftKey ? 0.2 : 1
      const change: Partial<Band> = { off: false, freq: hzFor(xFor(b.freq) + (x / r.width) * k) }
      if (hasGain(b.type)) change.gain = clamp(b.gain - ((48 * y) / r.height) * k, -24, 24)
      else change.q = clamp(b.q * 2 ** (((-6 * y) / r.height) * k), 0.1, 24)
      patch(j, change, id)
    })
  }
  const color = colors[index]
  const p = s.project
  return (
    <div className="eq-view" style={css({ '--band': color })}>
      <div className="cs-tools">
        <select
          aria-label="EQ channel"
          value={s.channelKey}
          onChange={(e) => {
            const id = e.target.value
            const t = p.tracks.find((q) => q.id === id)
            if (t) s.choose(t, t.clips[0])
            else s.targetMix(id)
          }}
        >
          <option value="@master">Master</option>
          <optgroup label="Tracks">
            {p.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
          {!!p.buses?.length && (
            <optgroup label="Buses">
              {p.buses.map((b) => (
                <option key={b.id} value={busKey(b.id)}>
                  {b.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <Btn label="EQ enabled" icon={Power} size={14} active={!bypass} onClick={toggle} />
        <Menu
          button={
            <>
              Presets <ChevronDown size={12} />
            </>
          }
          label="EQ presets"
        >
          <label>Replace EQ bands</label>
          {(Object.keys(eqPresets) as (keyof typeof eqPresets)[]).map((k) => (
            <button
              key={k}
              onClick={() => {
                s.updateEQ(bandPreset(k))
                select(2)
              }}
            >
              {k}
            </button>
          ))}
        </Menu>
        <Btn label="Reset equalizer" icon={RotateCcw} size={13} onClick={() => s.updateEQ()} />
        <i />
        <Btn label="Add EQ band" icon={Plus} size={14} disabled={bands.length >= 8} onClick={() => add()}>
          Band
        </Btn>
        <Btn
          label="Freeze spectrum"
          icon={freeze ? Play : Pause}
          active={freeze}
          size={13}
          onClick={() => hold(!freeze)}
        >
          Freeze
        </Btn>
        <Btn label="Stereo scope" icon={Activity} active={show} size={15} onClick={() => scope(!show)}>
          Stereo
        </Btn>
        <div className="grow" />
        <button onClick={() => s.openPanel('Mixer')}>
          <SlidersHorizontal size={14} /> Mixer
        </button>
      </div>
      <div className="eq-middle">
        <div className="eq-pane">
          <div
            className="eq-graph"
            ref={graph}
            title="Drag a point to shape a band. Scroll over it to adjust Q. Double-click the graph to add a bell."
            onDoubleClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              add(
                hzFor((e.clientX - r.x) / r.width),
                clamp(24 - (48 * (e.clientY - r.y)) / r.height, -24, 24),
              )
            }}
            onPointerLeave={() => move(undefined)}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              move([hzFor((e.clientX - r.x) / r.width), 24 - (48 * (e.clientY - r.y)) / r.height])
            }}
          >
            {freqTicks.map((hz) => (
              <i
                key={hz}
                className={'eq-vertical ' + (major.includes(hz) ? 'eq-major' : '')}
                style={{ left: xFor(hz) * 100 + '%' }}
              >
                {major.includes(hz) && <small>{short(hz)}</small>}
              </i>
            ))}
            {[-18, -12, -6, 0, 6, 12, 18].map((n) => (
              <i
                key={n}
                className={'eq-horizontal ' + (!n ? 'eq-major' : '')}
                style={{ top: yFor(n) * 100 + '%' }}
              >
                <small>
                  {n > 0 ? '+' : ''}
                  {n}
                </small>
              </i>
            ))}
            <Spectrum id={s.channelKey} freeze={freeze} />
            <Response selected={index} bands={bands} bypass={bypass} />
            {bands.map((b, j) => (
              <button
                key={b.id}
                className={'eq-handle' + (b.off || bypass ? ' off' : '')}
                aria-label={'Band ' + (j + 1) + ' ' + labels[b.type]}
                aria-pressed={index === j}
                style={css({
                  left: 'clamp(0px, ' + xFor(b.freq) * 100 + '%, 100%)',
                  top: 'clamp(4px, ' + yFor(hasGain(b.type) ? b.gain : 0) * 100 + '%, calc(100% - 4px))',
                  '--hue': colors[j],
                })}
                title={
                  labels[b.type] +
                  ' · ' +
                  Math.round(b.freq) +
                  ' Hz · Q ' +
                  b.q.toFixed(2) +
                  ' · Double-click to bypass'
                }
                onPointerDown={(e) => down(e, j)}
                onClick={() => select(j)}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  patch(j, { off: !b.off })
                }}
                onWheel={(e) => {
                  e.stopPropagation()
                  select(j)
                  patch(j, { q: clamp(b.q * (e.deltaY > 0 ? 0.9 : 1.1111), 0.1, 24) }, 'q')
                }}
              >
                {j + 1}
              </button>
            ))}
            <span className="eq-readout">
              {bypass
                ? 'BYPASSED'
                : cursor
                  ? Math.round(cursor[0]) + ' Hz  ' + cursor[1].toFixed(1) + ' dB'
                  : 'POST  /  FFT'}
            </span>
          </div>
        </div>
        {show && <Stereo engine={engine} clean={p.masterMode === 'clean'} />}
      </div>
      <div className="eq-band">
        <div className="eq-nums">
          {bands.map((b, j) => (
            <button
              key={b.id}
              style={css({ '--hue': colors[j] })}
              aria-pressed={j === index}
              aria-label={'Select band ' + (j + 1)}
              onClick={() => select(j)}
            >
              {j + 1}
            </button>
          ))}
        </div>
        <Btn
          icon={Power}
          size={14}
          active={!band.off}
          label="Enable selected band"
          onClick={() => patch(index, { off: !band.off })}
        />
        <select
          aria-label="Filter type"
          value={band.type}
          onChange={(e) => patch(index, { type: e.target.value as Band['type'], off: false })}
        >
          {bandTypes.map((k) => (
            <option value={k} key={k}>
              {labels[k]}
            </option>
          ))}
        </select>
        <Value
          label="Hz"
          n={band.freq}
          range={[20, 20000]}
          step={Math.max(1, band.freq / 120)}
          set={(freq) => patch(index, { freq, off: false }, 'freq')}
        />
        {hasGain(band.type) && (
          <Value
            label="dB"
            n={band.gain}
            range={[-24, 24]}
            step={0.25}
            set={(gain) => patch(index, { gain, off: false }, 'gain')}
          />
        )}
        {!band.type.includes('shelf') && (
          <Value
            label="Q"
            n={band.q}
            range={[0.1, 24]}
            step={0.025}
            set={(q) => patch(index, { q, off: false }, 'q')}
          />
        )}
        <Btn
          label="Remove EQ band"
          size={14}
          icon={Trash2}
          disabled={bands.length <= 1}
          onClick={() => {
            s.updateEQ(bands.filter((_, j) => index !== j))
            select(Math.max(0, index - 1))
          }}
        />
      </div>
    </div>
  )
}
