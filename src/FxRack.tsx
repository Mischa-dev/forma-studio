import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Play,
  Pause,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  GripVertical,
  Layers,
  Plus,
  Power,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  AudioLines,
  Crosshair,
  FolderPlus,
  Check,
  Shrink,
} from 'lucide-react'
import { Btn, css, type S } from './ui'
import { drag, vol } from './utils'
import { clamp, uid } from './model'
import {
  fxCategories,
  fxCatalog,
  fxColors,
  fxTypes,
  makeFx,
  makeFxPreset,
  fxPresets,
  type Fx,
  type FxParam,
  type FxType,
} from './fx'
import { fxMonitor } from './fxGraph'
import { fxSchema } from './fxSchema'
import './fx.css'

const mix: FxParam = { name: 'Mix', min: 0, max: 1, unit: 'mix', initial: 1 }
const color = (type: FxType) => fxColors[fxCatalog[type].category]
const normal = (n: number, p: FxParam) =>
  clamp(p.log ? Math.log(n / p.min) / Math.log(p.max / p.min) : (n - p.min) / (p.max - p.min), 0, 1)
const value = (ratio: number, p: FxParam) => {
  const r = clamp(ratio, 0, 1)
  const n = p.log ? p.min * (p.max / p.min) ** r : p.min + r * (p.max - p.min)
  return clamp(p.integer ? Math.round(n) : Number(n.toFixed(5)), p.min, p.max)
}
function format(n: number, p: FxParam) {
  if (p.labels) return p.labels[n]
  if (p.unit === 'mix') return Math.round(n * 100) + '%'
  if (p.unit === 'Hz' && n >= 1000) return +(n / 1000).toFixed(2) + ' kHz'
  const suffix = ['%', ':1', ''].includes(p.unit) ? p.unit : ' ' + p.unit
  return (
    (p.min < 0 && n > 0 ? '+' : '') +
    +n.toFixed(p.integer || Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2) +
    suffix
  )
}

type Control = { id: string; name: string; param: FxParam; n: number; set: (list: Fx[], n: number) => Fx[] }
function controls(f: Fx): Control[] {
  const spec = fxCatalog[f.type]
  const fields = { ...spec.params, mix: { ...mix, initial: spec.mix } }
  return Object.entries(fields).map(([k, param]) => ({
    id: f.id + '/' + k,
    name: param.name,
    param,
    n: k === 'mix' ? f.mix : f.params[k],
    set: (list, n) =>
      list.map((unit) =>
        unit.id !== f.id
          ? unit
          : k === 'mix'
            ? { ...unit, mix: n }
            : { ...unit, params: { ...unit.params, [k]: n } },
      ),
  }))
}
function Knob({ c, edit }: { c: Control; edit: (change: Control['set'], n: number, group: string) => void }) {
  const { param: p, name, n } = c
  const ratio = normal(n, p)
  const [typing, setTyping] = useState('')
  const [editing, setEditing] = useState(false)
  const update = (v: number) => edit(c.set, clamp(p.integer ? Math.round(v) : v, p.min, p.max), c.id)
  const commit = () => {
    setEditing(false)
    if (typing.trim() && Number.isFinite(+typing)) update(Number(typing) / (p.unit === 'mix' ? 100 : 1))
  }
  return (
    <div className={'fx-knob' + (p.unit === 'mix' ? ' is-mix' : '')}>
      <div
        role="slider"
        className="dial"
        tabIndex={0}
        aria-label={name}
        title={name + ' · Drag vertically or use arrow keys. Double-click to reset.'}
        aria-valuemin={p.min}
        aria-valuemax={p.max}
        aria-valuenow={n}
        aria-valuetext={format(n, p)}
        onPointerDown={(e) =>
          drag(e, (dx, dy) => update(value(ratio + (dx * 0.35 - dy) / (e.shiftKey ? 780 : 128), p)))
        }
        onDoubleClick={() => update(p.initial)}
        onKeyDown={(e) => {
          const dir = ['ArrowUp', 'ArrowRight'].includes(e.key)
            ? 1
            : ['ArrowDown', 'ArrowLeft'].includes(e.key)
              ? -1
              : 0
          if (!dir) return
          e.preventDefault()
          update(p.integer ? n + dir : value(ratio + dir * (e.shiftKey ? 0.001 : 0.01), p))
        }}
      >
        <div className="knob">
          <svg viewBox="0 0 50 50">
            <circle cx="25" cy="25" r="23" pathLength="360" strokeDasharray="276 360" />
            <circle cx="25" cy="25" r="23" pathLength="360" strokeDasharray={ratio * 276 + ' 360'} />
          </svg>
          <div>
            <b style={{ transform: 'rotate(' + (ratio * 276 - 138) + 'deg)' }} />
          </div>
        </div>
        <span>{name}</span>
      </div>
      {p.labels ? (
        <select value={n} aria-label={name + ' value'} onChange={(e) => update(+e.target.value)}>
          {p.labels.map((v, i) => (
            <option value={i} key={v}>
              {v}
            </option>
          ))}
        </select>
      ) : editing ? (
        <input
          autoFocus
          type="text"
          aria-label={name + ' value'}
          inputMode="decimal"
          value={typing}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onChange={(e) => setTyping(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') setEditing(false)
          }}
        />
      ) : (
        <button
          title="Type a value"
          onClick={() => {
            setTyping(String(+(p.unit === 'mix' ? n * 100 : n).toFixed(3)))
            setEditing(true)
          }}
        >
          {format(n, p)}
        </button>
      )}
    </div>
  )
}

// Small diagrams express each device's contour. The filled spectrum behind
// the contour comes directly from the selected device's analyser during play.
const tau = 2 * Math.PI
function sketch(type: FxType, p: Record<string, number>, x: number) {
  const shape = fxCatalog[type].category
  if (shape === 'Tone') {
    const f = 30 * 640 ** x
    const peak = (hz: number, q = 1) => Math.exp(-Math.pow(Math.log2(f / hz) * q, 2))
    if (type === 'airBand') return 0.5 - p.gain / 44 / (1 + (p.freq / f) ** 3)
    if (type === 'subCut') return 0.17 + 0.68 / (1 + (f / p.freq) ** 4)
    if (type === 'contour') return 0.5 - (p.low / (1 + (f / 165) ** 3) + p.high / (1 + (4700 / f) ** 3)) / 50
    if (type === 'tilt') return 0.5 - (p.tilt / 36) * Math.tanh(Math.log(f / p.pivot))
    if (type === 'filter') return 0.8 - (0.59 * (1 / (1 + (p.low / f) ** 4))) / (1 + (f / p.high) ** 4)
    if (type === 'notch') return 0.22 + 0.7 * peak(p.freq, p.q * 0.8)
    if (type === 'presence') return 0.55 - (p.air * 0.0038) / (1 + (p.freq / f) ** 3)
    if (type === 'bass') return 0.57 - (p.gain * 0.04) / (1 + (f / p.freq) ** 3)
    return 0.5 - (p.gain / 44) * peak(p.freq, p.q)
  }
  if (shape === 'Drive') {
    const t = Math.sin(tau * x)
    if (type === 'rectify') return 0.7 - 0.5 * Math.abs(t)
    if (type === 'sineDrive') return 0.5 - 0.38 * Math.sin(5.4 * clamp(t * 10 ** (p.drive / 20), -1, 1))
    if (type === 'clipper') return 0.5 - clamp(t * 10 ** (p.drive / 20), -0.39, 0.39)
    if (type === 'bitcrusher') {
      const k = 2 ** (p.bits - 1)
      return 0.5 - (Math.round(t * k * 0.36) / k) * 1.15
    }
    if (type === 'wavefold') return 0.5 - 0.4 * Math.sin(t * 10 ** (p.drive / 20) + p.bias)
    if (type === 'fuzz')
      return 0.5 - 0.38 * Math.tanh(8 * t) * (1 - p.octave / 100) - p.octave * 0.0035 * Math.abs(t)
    return 0.5 - 0.39 * Math.tanh(t * 10 ** (p.drive / 20))
  }
  if (shape === 'Dynamics') {
    const bend = clamp(1 + (p.threshold ?? -21) / 60, 0.1, 0.9)
    if (type === 'pump') return 0.1 + 0.8 * (p.depth / 100) * (1 - ((x * 3) % 1)) ** 3
    if (type === 'gate') return x < bend ? 0.9 : 0.9 - 0.8 * x
    if (type === 'deesser')
      return 0.34 + 0.004 * p.amount * Math.exp(-Math.pow(Math.log2((30 * 640 ** x) / p.freq), 2))
    if (type === 'limiter') return 0.9 - Math.min(1.28 * x, 0.82 + p.ceiling * 0.035)
    if (type === 'transient') return 0.85 - 0.46 * Math.exp(-x * 4) - p.punch * 0.03 * Math.exp(-x * 28)
    return 0.9 - 0.82 * (x < bend ? x : bend + (x - bend) / (p.ratio || 10))
  }
  if (shape === 'Space') {
    const z = type === 'reverse' ? 1 - x : x
    if (type === 'slapback')
      return (
        0.5 -
        0.4 *
          Math.cos(x * tau * 15) *
          Math.max(Math.exp(-((x - 0.12) ** 2) * 740), 0.7 * Math.exp(-((x - 0.68) ** 2) * 480))
      )
    const decay = p.decay ? 6 / p.decay : p.feedback ? 2 - p.feedback * 0.015 : 2.8
    return (
      0.5 -
      0.43 *
        Math.sin(x * tau * 21) *
        Math.exp(-z * decay) *
        (p.feedback ? Math.abs(Math.cos(tau * x * 3)) : 1)
    )
  }
  if (type === 'stereo') return 0.5 - 0.4 * Math.sin(x * tau * 3) * Math.sin(x * Math.PI)
  if (type === 'pitch') return 0.5 - 0.37 * Math.sin(x * tau * 2 * 2 ** (p.pitch / 12))
  if (type === 'telephone') return 0.5 - (0.32 * Math.sin(x * tau * 7)) / (1 + 48 * (x - 0.5) ** 2)
  if (type === 'robot') return 0.5 - 0.3 * Math.sign(Math.sin(x * tau * 4))
  if (type === 'comb') return 0.5 - 0.4 * Math.cos(x * tau * 6) * Math.exp(-x * 1.8)
  const phase = x * (p.rate ? Math.min(8, p.rate * 2 + 1) : type === 'ringmod' ? 7 : 2)
  return (
    0.5 -
    0.38 *
      Math.sin(phase * tau) *
      (p.depth ? Math.min(1, p.depth / 75) : 0.84) *
      (type === 'stutter' ? 1 - ((x * 4) % 1) : 1)
  )
}
function Curve({ type, params }: { type: FxType; params?: Record<string, number> }) {
  const p =
    params || Object.fromEntries(Object.entries(fxCatalog[type].params).map(([key, v]) => [key, v.initial]))
  const steps = params ? 192 : 60
  const points = Array.from(
    { length: steps + 1 },
    (_, i) => (i / steps) * 180 + ',' + sketch(type, p, i / steps) * 75,
  )
  return (
    <svg viewBox="0 0 180 75" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={points.join(' ')}
        vectorEffect="non-scaling-stroke"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}
function Scope({ owner, fx }: { owner: string; fx: Fx }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!,
      g = el.getContext('2d')
    if (!g) return
    const bytes = new Uint8Array(512)
    function draw() {
      const node = fxMonitor(owner, fx.id)
      g!.clearRect(0, 0, el.width, el.height)
      if (!node) return
      node.getByteFrequencyData(bytes)
      g!.fillStyle = color(fx.type) + '64'
      for (let j = 0; j < 100; j++) {
        const n = bytes[Math.round(511 ** (j / 100))] / 255
        g!.fillRect(j * 5, el.height * (1 - n), 4, el.height * n)
      }
    }
    draw()
    const timer = setInterval(draw, 42)
    return () => clearInterval(timer)
  }, [owner, fx.id, fx.type])
  return (
    <div className="fx-scope" title="Parameter contour and live output spectrum">
      <canvas ref={ref} width={500} height={160} />
      <Curve type={fx.type} params={fx.params} />
    </div>
  )
}

function Macro({
  list,
  fx,
  change,
}: {
  list: Fx[]
  fx: Fx
  change: (fn: (l: Fx[]) => Fx[], group?: string) => void
}) {
  const params = list.flatMap((unit, i) =>
    controls(unit).map((c) => ({ ...c, title: i + 1 + ' · ' + fxCatalog[unit.type].name + ' / ' + c.name })),
  )
  const [axes, assign] = useState(['', ''])
  const self = controls(fx)
  const x = params.find((c) => c.id === axes[0]) || self[0]
  const y = params.find((c) => c.id === axes[1] && c.id !== x.id) || (self[1].id === x.id ? self[0] : self[1])
  const xv = normal(x.n, x.param),
    yv = normal(y.n, y.param)
  const move = (a: number, b: number) =>
    change((l) => y.set(x.set(l, value(a, x.param)), value(b, y.param)), fx.id + '-macro')
  return (
    <section className="fx-macro">
      <div>
        <Crosshair size={14} /> XY macro
      </div>
      <div
        role="group"
        aria-label="XY macro pad"
        title="Move two parameters together. Choose the targets below."
        tabIndex={0}
        className="fx-pad"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const go = (px: number, py: number) => move((px - r.x) / r.width, 1 - (py - r.y) / r.height)
          go(e.clientX, e.clientY)
          drag(e, (_x, _y, ev) => go(ev.clientX, ev.clientY))
        }}
        onKeyDown={(e) => {
          if (!e.key.startsWith('Arrow')) return
          e.preventDefault()
          move(
            xv + (e.key === 'ArrowRight' ? 0.02 : e.key === 'ArrowLeft' ? -0.02 : 0),
            yv + (e.key === 'ArrowUp' ? 0.02 : e.key === 'ArrowDown' ? -0.02 : 0),
          )
        }}
      >
        <b style={{ left: xv * 100 + '%', bottom: yv * 100 + '%' }} />
      </div>
      {[x, y].map((axis, i) => (
        <label key={i}>
          <span>{i ? 'Y' : 'X'}</span>
          <select
            aria-label={'Macro ' + (i ? 'Y' : 'X') + ' target'}
            value={axis.id}
            title={params.find((c) => c.id === axis.id)?.title}
            onChange={(e) => assign(i ? [x.id, e.target.value] : [e.target.value, y.id])}
          >
            {list.map((f, index) => (
              <optgroup key={f.id} label={index + 1 + ' · ' + fxCatalog[f.type].name}>
                {controls(f).map((c) => (
                  <option key={c.id} disabled={c.id === (i ? x.id : y.id)} value={c.id}>
                    {index + 1} · {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <small>{format(axis.n, axis.param)}</small>
        </label>
      ))}
    </section>
  )
}

const featured: FxType[] = [
  'eq',
  'compressor',
  'reverb',
  'chorus',
  'delay',
  'bitcrusher',
  'pitch',
  'tape',
  'stereo',
  'stutter',
  'deesser',
  'shimmer',
]
function Library({ add, autofocus = false }: { add: (type: FxType) => void; autofocus?: boolean }) {
  const [category, choose] = useState('')
  const [query, search] = useState('')
  const results = [...featured, ...fxTypes.filter((t) => !featured.includes(t))].filter((t) => {
    const def = fxCatalog[t]
    return (
      (!category || def.category === category) &&
      [t, def.name, def.category, def.description]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
  })
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.scrollTo(0, 0)
  }, [category, query])
  return (
    <div className="fx-library">
      <div className="fx-filters">
        <label>
          <Search size={14} />
          <input
            type="search"
            aria-label="Search effects"
            value={query}
            placeholder="Find an effect"
            autoFocus={autofocus}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) add(results[0])
            }}
          />
        </label>
        {['', ...fxCategories].map((c) => (
          <button key={c} className={c === category ? 'picked' : ''} onClick={() => choose(c)}>
            {c || 'All'}
          </button>
        ))}
      </div>
      <div ref={box} className="fx-tiles">
        {results.map((type) => (
          <button
            key={type}
            style={css({ '--fx': color(type) })}
            title={fxCatalog[type].description}
            onClick={() => add(type)}
          >
            <Curve type={type} />
            {fxCatalog[type].name}
            <Plus size={13} />
          </button>
        ))}
        {!results.length && (
          <p>
            No effects found.{' '}
            <button
              onClick={() => {
                choose('')
                search('')
              }}
            >
              Clear filters
            </button>
          </p>
        )}
      </div>
    </div>
  )
}
function PatchSwatch({ types }: { types: FxType[] }) {
  return (
    <span className="fx-swatch">
      {types.map((t, i) => (
        <b key={i} style={{ background: color(t) }} />
      ))}
    </span>
  )
}
type Saved = { id: string; name: string; list: Fx[] }
const bank = 'forma:insert-presets'
function saved() {
  try {
    const data = JSON.parse(localStorage.getItem(bank) || '[]') as Saved[]
    return data.filter(
      (d) =>
        typeof d.name === 'string' &&
        typeof d.id === 'string' &&
        Array.isArray(d.list) &&
        d.list.length > 0 &&
        d.list.length <= 16 &&
        d.list.every((f) => fxSchema.safeParse(f).success),
    )
  } catch {
    return []
  }
}

export default function FxRack({ s, onChannel }: S & { onChannel?: () => void }) {
  const master = s.masterTarget
  const bus = s.mixBus
  const [selected, select] = useState('')
  const [dialog, open] = useState<'' | 'add' | 'presets'>('')
  const [custom, remember] = useState(saved)
  const [name, setName] = useState('')
  const [macro, setMacro] = useState(false)
  const [moving, dragging] = useState('')
  const owner = s.channelKey
  const list = (master ? s.project.fx : bus ? bus.fx : s.track.fx) || []
  const fx = list.find((f) => f.id === selected) || list[0]
  const index = list.indexOf(fx)
  useEffect(() => {
    if (s.insertEditor.track === owner) select(s.insertEditor.id)
  }, [s.insertEditor, owner])
  const active = fx && fxCatalog[fx.type]
  const allOff = !!fx && list.every((f) => f.bypass)
  const previous = useRef(new Set<string>())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!dialog) return
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') open('')
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [dialog])
  useEffect(() => {
    box.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [fx?.id])
  function change(fn: (a: Fx[]) => Fx[], group?: string) {
    const project = s.current.current
    if (master) s.patch({ fx: fn(project.fx || []) }, group)
    else if (bus) {
      const live = project.buses?.find((q) => q.id === bus.id)
      if (live) s.modBus(live, { fx: fn(live.fx || []) }, group)
    } else {
      const track = project.tracks.find((t) => t.id === owner)
      if (track) s.modTrack(track, { fx: fn(track.fx || []) }, group)
    }
  }
  function patch(f: Fx, v: Partial<Fx>) {
    change((a) => a.map((q) => (q.id === f.id ? { ...q, ...v } : q)))
  }
  function add(f: Fx) {
    if (list.length >= 16) {
      s.tell('This rack already has 16 inserts.')
      return
    }
    change((a) => [...a, f])
    select(f.id)
    open('')
  }
  function order(id: string, to: number) {
    change((a) => {
      const next = [...a],
        from = a.findIndex((q) => q.id === id)
      if (from === -1) return a
      next.splice(to, 0, ...next.splice(from, 1))
      return next
    })
    select(id)
  }
  function load(chain: Fx[]) {
    change(() => chain)
    select(chain[0].id)
    open('')
  }
  function store(next: Saved[]) {
    try {
      localStorage.setItem(bank, JSON.stringify(next))
      remember(next)
      setName('')
    } catch {
      s.tell('Could not save the preset on this device.')
    }
  }
  function bypassAll() {
    if (!allOff) previous.current = new Set(list.filter((f) => f.bypass).map((f) => f.id))
    change((a) => a.map((f) => ({ ...f, bypass: !allOff || previous.current.has(f.id) })))
  }
  return (
    <div className="fx-rack" style={css({ '--fx': fx ? color(fx.type) : 'var(--lime)' })}>
      <div className="fx-tools">
        <div className="fx-target">
          <button
            aria-pressed={!master && !bus}
            onClick={() => s.targetMix('')}
            title={'Track inserts · ' + s.track.name}
          >
            <span />
            {s.track.name}
          </button>
          {!!s.project.buses?.length && (
            <select
              className="fx-buses"
              aria-label="Bus inserts"
              value={bus?.id || ''}
              onChange={(e) => s.targetMix(e.target.value ? '@bus:' + e.target.value : '')}
              style={{ color: bus?.color }}
            >
              <option value="">Bus…</option>
              {s.project.buses.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <button aria-pressed={master} onClick={() => s.targetMix('@master')}>
            Master
          </button>
        </div>
        <div className="grow" />
        <Btn
          icon={Power}
          size={14}
          label={allOff ? 'Enable chain' : 'Bypass chain'}
          active={allOff}
          disabled={!fx}
          onClick={bypassAll}
        >
          <span>Bypass</span>
        </Btn>
        <Btn icon={Layers} size={15} label="Chain presets" onClick={() => open('presets')}>
          Presets
        </Btn>
        <Btn
          icon={Plus}
          size={15}
          label="Add effect"
          cls="fx-add"
          disabled={list.length >= 16}
          onClick={() => open('add')}
        >
          Add effect
        </Btn>
        {onChannel && (
          <>
            <i />
            <Btn icon={SlidersHorizontal} size={15} label="Channel controls" onClick={onChannel}>
              <span>Channel</span>
            </Btn>
          </>
        )}
      </div>
      {!fx ? (
        <div className="fx-landing">
          <div className="fx-start">
            <div className="fx-cap">Starter chains</div>
            {fxPresets.map((p) => (
              <button key={p.id} onClick={() => load(makeFxPreset(p.id))} title={p.description}>
                <PatchSwatch types={p.chain.map(([t]) => t)} />
                {p.name}
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          <Library add={(t) => add(makeFx(t))} />
        </div>
      ) : (
        <div className={'fx-edit' + (macro ? ' fx-xy' : '')}>
          <div className="fx-order">
            <div className="fx-cap">
              Signal chain <small>{list.length} / 16</small>
            </div>
            <div className="fx-rows" ref={box}>
              {list.map((unit, i) => (
                <div
                  key={unit.id}
                  className={'fx-row' + (fx.id === unit.id ? ' selected' : '') + (unit.bypass ? ' off' : '')}
                  style={css({ '--fx': color(unit.type) })}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', unit.id)
                    dragging(unit.id)
                  }}
                  onDragEnd={() => dragging('')}
                  onDragOver={(e) => {
                    if (moving) e.preventDefault()
                  }}
                  onDrop={(e) => {
                    if (moving) {
                      e.stopPropagation()
                      e.preventDefault()
                      order(moving, i)
                      dragging('')
                    }
                  }}
                >
                  <Btn
                    icon={Power}
                    size={13}
                    label={(unit.bypass ? 'Enable ' : 'Bypass ') + fxCatalog[unit.type].name}
                    onClick={() => patch(unit, { bypass: !unit.bypass })}
                  />
                  <button onClick={() => select(unit.id)}>
                    <small>{String(i + 1).padStart(2, '0')}</small>
                    {fxCatalog[unit.type].name}
                  </button>
                  <GripVertical size={13} />
                </div>
              ))}
            </div>
          </div>
          <div className={'fx-device' + (fx.bypass ? ' bypassed' : '')}>
            <div className="fx-title">
              <strong>{active.name}</strong>
              <small>{active.category}</small>
              <div className="grow" />
              <Btn
                icon={ArrowUp}
                size={14}
                label="Move effect earlier"
                disabled={index === 0}
                onClick={() => order(fx.id, index - 1)}
              />
              <Btn
                icon={ArrowDown}
                size={14}
                label="Move effect later"
                disabled={index === list.length - 1}
                onClick={() => order(fx.id, index + 1)}
              />
              <Btn
                icon={Copy}
                size={14}
                label="Duplicate effect"
                disabled={list.length >= 16}
                onClick={() => add({ ...fx, id: uid() })}
              />
              <Btn
                icon={RotateCcw}
                size={14}
                label="Reset effect"
                onClick={() => patch(fx, { ...makeFx(fx.type), id: fx.id })}
              />
              <Btn
                icon={Trash2}
                size={14}
                label="Remove effect"
                onClick={() => {
                  change((a) => a.filter((f) => f.id !== fx.id))
                  select(list[index + 1]?.id || list[index - 1]?.id || '')
                }}
              />
              <Btn
                icon={macro ? Shrink : Crosshair}
                cls="fx-macro-toggle"
                size={14}
                label="XY macro"
                active={macro}
                onClick={() => setMacro(!macro)}
              />
            </div>
            <div className="fx-center">
              <Scope fx={fx} owner={owner} />
              <div className="fx-knobs">
                {controls(fx).map((c) => (
                  <Knob c={c} key={c.id} edit={(fn, n, g) => change((a) => fn(a, n), g)} />
                ))}
              </div>
            </div>
            <p>{fx.bypass ? 'Bypassed · Use the power button to enable this effect.' : active.description}</p>
          </div>
          <Macro key={owner + fx.id} list={list} fx={fx} change={change} />
        </div>
      )}
      {dialog &&
        createPortal(
          <div
            className="overlay"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) open('')
            }}
          >
            <div
              className="fx-popup"
              role="dialog"
              aria-modal="true"
              aria-label={dialog === 'add' ? 'Add effect' : 'Chain presets'}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Escape') open('')
              }}
            >
              <div className="fx-pop-head">
                <AudioLines size={19} />
                <strong>{dialog === 'add' ? 'Add effect' : 'Chain presets'}</strong>
                <small>{s.channelName}</small>
                <div className="grow" />
                <Btn icon={X} label="Close effects browser" onClick={() => open('')} />
              </div>
              {dialog === 'add' ? (
                <Library autofocus add={(t) => add(makeFx(t))} />
              ) : (
                <>
                  <p>Loading a preset replaces this chain. Undo restores your previous settings.</p>
                  {!!list.length && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (name.trim()) store([{ id: uid(), name: name.trim(), list }, ...custom])
                      }}
                    >
                      <FolderPlus size={16} />
                      <input
                        type="text"
                        placeholder="Name this chain"
                        maxLength={48}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                      <button disabled={!name.trim()} type="submit">
                        <Check size={14} /> Save locally
                      </button>
                    </form>
                  )}
                  <div className="fx-preset-grid">
                    {custom.map((item) => (
                      <div key={item.id}>
                        <button onClick={() => load(item.list.map((f) => ({ ...f, id: uid() })))}>
                          <PatchSwatch types={item.list.map((f) => f.type)} />
                          <strong>{item.name}</strong>
                          <span>My preset · {item.list.length} effects</span>
                        </button>
                        <Btn
                          icon={Trash2}
                          size={15}
                          label={'Delete preset ' + item.name}
                          onClick={() => store(custom.filter((p) => p.id !== item.id))}
                        />
                      </div>
                    ))}
                    {fxPresets.map((p) => (
                      <div key={p.id}>
                        <button onClick={() => load(makeFxPreset(p.id))}>
                          <PatchSwatch types={p.chain.map(([t]) => t)} />
                          <strong>{p.name}</strong>
                          <span>{p.description}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

export function QuickStrip({ s, close }: S & { close: () => void }) {
  const t = s.track,
    list = t.fx || []
  const [id, select] = useState(list[0]?.id ?? '')
  const fx = list.find((f) => f.id === id)
  const [q, search] = useState('')
  const [category, filter] = useState('')
  const [swap, replace] = useState(false)
  const [alternate, store] = useState<Fx>()
  const panel = useRef<HTMLDialogElement>(null)
  const results = fxTypes.filter((k) => {
    const d = fxCatalog[k]
    return (
      (!category || category === d.category) &&
      q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((w) =>
          [d.name, d.category, d.description, k, d.category === 'Drive' ? 'distortion saturation' : '']
            .join(' ')
            .toLowerCase()
            .includes(w),
        )
    )
  })
  useEffect(() => {
    const el = panel.current!
    el.showModal()
    return () => el.close()
  }, [])
  function change(fn: (items: Fx[]) => Fx[], group?: string) {
    const live = s.current.current.tracks.find((x) => x.id === t.id)
    if (live) s.modTrack(live, { fx: fn(live.fx || []) }, group)
  }
  const chains =
    category === 'Chains'
      ? fxPresets.filter((p) =>
          [p.name, p.description, p.id].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
        )
      : []
  function appendChain(p: (typeof fxPresets)[number]) {
    if (p.chain.length + list.length > 16) return
    const units = makeFxPreset(p.id)
    change((items) => [...items, ...units])
    search('')
    filter('')
    select(units[0].id)
    replace(false)
  }
  function add(type: FxType) {
    const next = makeFx(type)
    search('')
    if (swap && fx) change((a) => a.map((x) => (x.id === id ? next : x)))
    else if (list.length < 16) change((a) => [...a, next])
    else return
    replace(false)
    select(next.id)
  }
  function move(index: number, by: number) {
    change((items) => {
      const a = [...items]
      const [src] = a.splice(index, 1)
      a.splice(index + by, 0, src)
      return a
    })
  }
  function go(p: 'EQ' | 'Effects' | 'Mixer' | 'Pads' | 'Instrument' | 'Audio' | 'Sampler') {
    if (fx) s.focusInsert({ track: t.id, id })
    close()
    s.openPanel(p)
  }
  return createPortal(
    <dialog
      className="channel-inspector"
      aria-label={'Channel strip for ' + t.name}
      ref={panel}
      onCancel={close}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === panel.current) close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    >
      <div className="ci-main" style={css({ '--ci': t.color })}>
        <header>
          <i />
          <strong title={t.name}>{t.name}</strong>
          <span className="grow" />
          <Btn label="Close channel strip" icon={X} onClick={close} />
        </header>
        <div className="ci-links">
          <button
            onClick={() =>
              go(
                t.instrument === 'drums'
                  ? 'Pads'
                  : t.instrument === 'audio'
                    ? 'Audio'
                    : t.sampler
                      ? 'Sampler'
                      : 'Instrument',
              )
            }
          >
            {t.kitName || t.sampler?.name || (t.instrument === 'audio' ? 'Audio' : 'Instrument')}
          </button>
          <button onClick={() => go('EQ')}>EQ</button>
          <button onClick={() => go('Mixer')}>Mixer</button>
          <button onClick={() => go('Effects')}>Rack</button>
        </div>
        <div className="ci-mix">
          <Btn
            label={s.playing ? 'Pause mix' : 'Play mix'}
            icon={s.playing ? Pause : Play}
            onClick={s.togglePlay}
            active={s.playing}
          />
          <Btn label="Mute channel" active={t.mute} onClick={() => s.modTrack(t, { mute: !t.mute })}>
            M
          </Btn>
          <Btn label="Solo channel" active={t.solo} onClick={() => s.modTrack(t, { solo: !t.solo })}>
            S
          </Btn>
          <input
            type="range"
            aria-label="Channel level"
            min={0}
            max={1}
            step={0.01}
            value={t.volume}
            style={css({ '--value': t.volume * 100 + '%' })}
            onChange={(e) => s.modTrack(t, { volume: +e.target.value }, t.id + 'volume')}
            onDoubleClick={() => s.modTrack(t, { volume: 0.76 })}
          />
          <output>{vol(t.volume)}</output>
        </div>
        <section className="ci-stack">
          <div className="ci-chain">
            {list.map((unit, i) => (
              <div
                key={unit.id}
                className="ci-slot"
                style={css({ '--fx': color(unit.type) })}
                data-current={id === unit.id}
                data-off={unit.bypass}
              >
                <Btn
                  icon={Power}
                  size={14}
                  label={'Bypass slot ' + (i + 1)}
                  active={!unit.bypass}
                  onClick={() =>
                    change((a) => a.map((x) => (x.id === unit.id ? { ...x, bypass: !x.bypass } : x)))
                  }
                />
                <button
                  onClick={() => {
                    select(unit.id)
                    replace(false)
                  }}
                >
                  {i + 1}. {fxCatalog[unit.type].name}
                </button>
                <Btn
                  icon={ArrowUp}
                  size={14}
                  disabled={!i}
                  label={'Move up slot ' + (i + 1)}
                  onClick={() => move(i, -1)}
                />
                <Btn
                  icon={ArrowDown}
                  size={14}
                  disabled={i === list.length - 1}
                  label={'Move down slot ' + (i + 1)}
                  onClick={() => move(i, 1)}
                />
                <Btn
                  icon={Trash2}
                  size={14}
                  label={'Remove slot ' + (i + 1)}
                  onClick={() => {
                    change((a) => a.filter((x) => x.id !== unit.id))
                    replace(false)
                  }}
                />
              </div>
            ))}
            <button
              className="ci-add"
              disabled={list.length >= 16}
              onClick={() => {
                replace(false)
                select('')
                panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
              }}
            >
              ＋ Audio FX · {list.length}/16
            </button>
          </div>
          {fx && (
            <div className="ci-plugin" style={css({ '--fx': color(fx.type) })}>
              <header>
                {fxCatalog[fx.type].name}
                <div className="grow" />
                <button
                  title="Store the current settings, then switch back and forth"
                  onClick={() => {
                    if (alternate?.id === id)
                      change((a) => a.map((x) => (x.id === id ? { ...alternate, bypass: x.bypass } : x)))
                    store(fx)
                  }}
                >
                  {alternate?.id === id ? 'Swap A/B' : 'Save A'}
                </button>
                <button
                  aria-pressed={swap}
                  onClick={() => {
                    replace(!swap)
                    if (category === 'Chains') filter('')
                  }}
                >
                  Replace
                </button>
              </header>
              <p>{fxCatalog[fx.type].description}</p>
              <div className="fx-knobs">
                {controls(fx).map((c) => (
                  <Knob key={c.id} c={c} edit={(fn, n, g) => change((a) => fn(a, n), g)} />
                ))}
              </div>
            </div>
          )}
        </section>
        <div className="ci-query">
          <input
            autoFocus
            type="search"
            placeholder={swap && fx ? 'Choose replacement…' : 'Search plug-ins…'}
            aria-label="Search plug-ins"
            value={q}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && chains.length) appendChain(chains[0])
              else if (e.key === 'Enter' && results.length) add(results[0])
            }}
          />
          <select
            value={category}
            aria-label="Plug-in family"
            onChange={(e) => {
              filter(e.target.value)
              if (e.target.value === 'Chains') replace(false)
            }}
          >
            <option value="">All families</option>
            <option value="Chains">Chains</option>
            {fxCategories.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        {swap && fx && <p>Replacing {fxCatalog[fx.type].name} in place</p>}
        <section className="ci-list" key={category + q}>
          {results.map((k) => (
            <button
              key={k}
              title={fxCatalog[k].description}
              disabled={list.length >= 16 && !(swap && fx)}
              style={css({ '--fx': color(k) })}
              onClick={() => add(k)}
            >
              <i />
              {fxCatalog[k].name}
            </button>
          ))}
          {chains.map((p) => (
            <button
              key={p.id}
              title={p.description}
              disabled={p.chain.length + list.length > 16}
              onClick={() => appendChain(p)}
            >
              + {p.name} · {p.chain.length}
            </button>
          ))}
          {!results.length && !chains.length && <p>No matches in this family.</p>}
        </section>
      </div>
    </dialog>,
    document.body,
  )
}
