import { errorText } from '../explain'
import { useRef, useState, useMemo, type PointerEvent } from 'react'
import {
  FlipVertical2,
  ArrowLeftRight,
  Upload,
  Download,
  SlidersVertical,
  PencilLine,
  Eraser,
  Check,
  X,
} from 'lucide-react'
import { Num, IconButton, trackPointer } from '../suite/widgets'
import { download, safeFilename } from '../suite/media'
import { clamp } from '../model'
import { cycles, shapes, type Wave } from './schema'
import { analyze, synthesize, cycleOf, normalize } from './tables'
import { type Sample, firstSound, takeCycle, cycleWav, estimate, decodeWave } from './samples'
import { path, Trace } from './controls'

type Props = {
  id: 'A' | 'B'
  choose: (id: 'A' | 'B') => void
  w: Wave
  set: (p: Partial<Wave>) => void
  copy: () => void
  name: string
}

function SampleView({
  sample,
  set,
  close,
}: {
  sample: Sample
  set: (q: number[]) => void
  close: () => void
}) {
  const [span, range] = useState(() => firstSound(sample))
  const { raw, rate } = sample
  const { start, period } = span
  const clock = useMemo(
    () =>
      Array.from({ length: 512 }, (_, k) => {
        const stop = Math.min(raw.length, Math.ceil((raw.length * (k + 1)) / 512))
        let peak = 0
        for (let n = Math.floor((k * raw.length) / 512); n < stop; n++)
          peak = Math.max(peak, Math.abs(raw[n]))
        return peak
      }),
    [raw],
  )
  const update = (s: number, p: number) => {
    const period = Math.round(clamp(p, 8, Math.min(8192, raw.length)))
    range({ start: clamp(Math.round(s), 0, raw.length - period), period })
  }
  const auto = (n: number) => update(n, estimate(raw, rate, n))
  function find(e: PointerEvent) {
    const b = e.currentTarget.getBoundingClientRect()
    const pos = (x: number) => Math.round(((x - b.left) / b.width) * raw.length)
    auto(pos(e.clientX))
    trackPointer(
      e,
      (m) => update(pos(m.clientX), period),
      (m) => auto(pos(m.clientX)),
    )
  }
  const cycle = takeCycle(raw, start, period)
  return (
    <div className="or-sample">
      <div className="or-row">
        <h3>{sample.name}</h3>
        <small>{(raw.length / rate).toFixed(3)} s</small>
        <IconButton label="Close recording" icon={X} run={close} />
      </div>
      <div className="or-sample-view" onPointerDown={find} title="Choose a point to estimate its period">
        <svg viewBox="0 0 512 64" preserveAspectRatio="none">
          <path
            stroke="var(--dial-color)"
            strokeWidth=".72"
            d={clock.map((p, i) => 'M' + i + ' ' + (32 - p * 31) + 'v' + Math.max(1, p * 62)).join('')}
          />
        </svg>
        <i style={{ left: (100 * start) / raw.length + '%', width: (100 * period) / raw.length + '%' }} />
      </div>
      <Trace points={[...cycle, ...cycle]} />
      <div className="or-sample-controls">
        <Num
          label="First sample"
          min={0}
          max={raw.length - period}
          set={(n) => update(n, period)}
          value={start}
        />
        <Num
          label="Period"
          min={8}
          max={Math.min(8192, raw.length)}
          set={(n) => update(start, n)}
          value={period}
        />
        <span>{(rate / period).toFixed(1)} Hz</span>
        <button className="s-chip" onClick={() => auto(start)}>
          Detect
        </button>
        <button
          className="s-action"
          onClick={() => {
            set(cycle)
            close()
          }}
        >
          <Check size={14} />
          Use cycle
        </button>
      </div>
      <p>
        Click a sustained note to detect its pitch. Adjust the period to fit a full cycle. Only the resulting
        128 samples are saved. The source stays on this device.
      </p>
    </div>
  )
}

export function Waveform({ id, choose, w, set, copy, name }: Props) {
  const [recording, load] = useState<Sample>()
  const [warn, message] = useState(''),
    [busy, wait] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const pts = useMemo(() => cycleOf(w), [w])
  const bins = useMemo(() => analyze(pts, 63), [pts])
  const bars = bins.slice(0, 32).map(({ sin, cos }) => Math.min(1, Math.hypot(sin, cos)))
  const update = (wave: number[]) =>
    set({ shape: 'Custom', cycle: wave.map((x) => Math.round(clamp(x, -1, 1) * 1e5) / 1e5) })
  async function open(file?: File) {
    if (!file || busy) return
    wait(true)
    message('')
    try {
      const sample = await decodeWave(file)
      firstSound(sample)
      load(sample)
    } catch (e) {
      message(errorText(e, 'This browser could not read that audio.'))
    } finally {
      wait(false)
    }
  }
  function draw(e: PointerEvent, mode: 'Draw' | 'Harmonics') {
    const rect = e.currentTarget.getBoundingClientRect(),
      values = mode === 'Draw' ? pts.slice() : bars.slice()
    const length = values.length
    let previous = -1
    const move = (evt: { clientX: number; clientY: number; buttons: number; shiftKey: boolean }) => {
      const k = clamp(Math.floor(((evt.clientX - rect.left) / rect.width) * length), 0, length - 1)
      const y = 1 - (evt.clientY - rect.top) / rect.height
      const v =
        evt.buttons === 2 || evt.shiftKey
          ? 0
          : mode === 'Draw'
            ? clamp(((y - 0.5) * 2) / 0.91, -1, 1)
            : clamp(y, 0, 1) ** 2
      if (previous !== -1 && previous !== k) {
        const dir = k > previous ? 1 : -1
        for (let n = previous + dir; n !== k; n += dir)
          values[n] = values[previous] + ((v - values[previous]) * (n - previous)) / (k - previous)
      }
      values[k] = v
      previous = k
      if (mode === 'Draw') update(values)
      else
        update(
          synthesize(
            bins.map((b, i) => {
              if (i >= values.length) return b
              const angle = Math.hypot(b.cos, b.sin) < 0.00001 ? 0 : Math.atan2(b.cos, b.sin)
              return { cos: Math.sin(angle) * values[i], sin: Math.cos(angle) * values[i] }
            }),
            cycles,
          ),
        )
    }
    move(e)
    trackPointer(e, move)
  }
  const smooth = () => update(pts.map((x, i) => (x * 2 + pts[(i + 127) % 128] + pts[(i + 1) % 128]) / 4))
  return (
    <section className="or-unit or-waveform" data-osc={id}>
      <div className="or-row or-picker">
        <div className="s-tabs">
          {(['A', 'B'] as const).map((k) => (
            <button key={k} aria-pressed={id === k} onClick={() => choose(k)}>
              Wave {k}
            </button>
          ))}
        </div>
        <select
          aria-label="Wave shape"
          value={w.shape}
          onChange={(e) => set({ shape: e.target.value as Wave['shape'] })}
        >
          {shapes
            .filter((q) => q !== 'Custom' || w.cycle)
            .map((q) => (
              <option key={q}>{q}</option>
            ))}
        </select>
        <div className="grow" />
        <IconButton icon={ArrowLeftRight} label="Copy to other oscillator" run={copy} />
        <button className="s-secondary" onClick={() => picker.current?.click()} disabled={busy}>
          <Upload size={14} />
          {busy ? 'Reading…' : 'Sample audio'}
        </button>
        <IconButton
          icon={Download}
          label="Download cycle as WAV"
          run={() => download(cycleWav(pts), safeFilename(name) + ' - ' + id + '.wav')}
        />
        <input
          type="file"
          hidden
          aria-label="Audio for wave"
          ref={picker}
          accept="audio/*"
          onChange={(e) => {
            void open(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {warn && <p role="alert">{warn}</p>}
      {recording ? (
        <SampleView sample={recording} set={update} close={() => load(undefined)} />
      ) : (
        <>
          <div className="or-row">
            <h3>
              <PencilLine size={13} /> Draw one cycle
            </h3>
            <small>128 SAMPLES</small>
          </div>
          <div
            className="or-trace or-draw"
            aria-label="Draw waveform"
            onPointerDown={(e) => draw(e, 'Draw')}
            onContextMenu={(e) => e.preventDefault()}
          >
            <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden>
              <path d={path([...pts, pts[0]], true)} fill="var(--dial-color)" opacity=".11" />
              <path
                d={path([...pts, pts[0]])}
                stroke="var(--dial-color)"
                strokeWidth={2}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
          <div className="or-row or-wave-actions">
            <button className="s-chip" onClick={() => update(pts.map((v) => -v))}>
              <FlipVertical2 size={13} />
              Invert
            </button>
            <button className="s-chip" onClick={() => update(pts.slice().reverse())}>
              Reverse
            </button>
            <button className="s-chip" onClick={smooth}>
              Smooth
            </button>
            <button className="s-chip" onClick={() => update(normalize(pts))}>
              Normalize
            </button>
            <button className="s-chip" onClick={() => update(pts.map(() => 0))}>
              <Eraser size={13} />
              Clear
            </button>
          </div>
          <div className="or-row">
            <h3>
              <SlidersVertical size={14} /> Harmonics
            </h3>
            <small>01 – 32</small>
          </div>
          <div
            className="or-harmonics"
            aria-label="Draw harmonics"
            onPointerDown={(e) => draw(e, 'Harmonics')}
            onContextMenu={(e) => e.preventDefault()}
          >
            {bars.map((v, k) => (
              <div key={k} title={'Harmonic ' + (k + 1) + ' · ' + Math.round(v * 100) + '%'}>
                <i style={{ height: Math.sqrt(v) * 100 + '%' }} />
                {(k === 0 || (k + 1) % 4 === 0) && <span>{k + 1}</span>}
              </div>
            ))}
          </div>
          <p>
            Draw a wave or drag across the harmonics. Shift-drag to erase. The first harmonic sets the root.
            Higher ones add brightness.
          </p>
        </>
      )}
    </section>
  )
}
