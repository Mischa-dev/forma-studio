import { useState, useMemo, useEffect, useRef, useLayoutEffect } from 'react'
import {
  PanelTopClose,
  PanelTopOpen,
  Upload,
  Download,
  Trash2,
  Save,
  ChevronDown,
  PaintBucket,
  Info,
} from 'lucide-react'
import {
  type Doc,
  type Grade,
  type Item,
  toneBands,
  hueFamilies,
  nano,
  round,
  gradeSchema,
  errorText,
} from './model'
import { snapshot } from '../sdk/capture'
import { atValue, curveOf, segment, track } from '../video/animation/curves'
import { draw, canvas, download, safeFilename } from './media'
import {
  Group,
  IconButton,
  Modal,
  Popup,
  Reset,
  Tabs,
  Help,
  Num,
  Select,
  Slider,
  trackPointer,
} from './widgets'
import { type Workbench } from './workbench'
import { type Update } from './Inspector'
import { type SavedLook, savedLooks, changeLook } from './storage'
import { maxCubeBytes, parseCube } from './lut'
import { curveTable, hasGrade, cubeText } from './grade'
import { type Scope, scopeNames, updateScope } from './scopes'
import './color.css'

const descriptions: Record<Scope, string> = {
  Histogram:
    'Dark tones are on the left and highlights on the right. Peaks at the ends can mean lost detail.',
  Waveform: 'Luma by horizontal position. Black is 0 and white is 100 on this full-range display.',
  'RGB parade': 'Red, green and blue levels side by side. Neutrals sit at the same height in all three.',
  Vectorscope:
    'The angle shows hue. Stronger colors extend from the neutral center. The dashed line is a skin tone reference.',
}
type ReadFrame = () => { source?: HTMLCanvasElement; stamp: unknown }
export function Scopes({ frame, initial = 'Histogram' }: { frame: ReadFrame; initial?: Scope }) {
  const [mode, choose] = useState<Scope>(initial),
    [enabled, enable] = useState(true),
    [help, toggle] = useState(false)
  const ref = useRef<HTMLCanvasElement>(null),
    levels = useRef<HTMLDivElement>(null)
  const read = useRef(frame)
  useLayoutEffect(() => {
    read.current = frame
  })
  useEffect(() => {
    if (!enabled) return
    const screen = ref.current,
      sample = canvas()
    let stamp: unknown
    function render() {
      if (!screen || document.hidden || !screen.clientWidth) return
      const frame = read.current()
      if (!frame.source || frame.stamp === stamp || frame.source.width < 2 || frame.source.height < 2) return
      stamp = frame.stamp
      const [dark, white] = updateScope(mode, frame.source, sample, screen)
      if (levels.current)
        levels.current.textContent =
          '0 · ' + (100 * dark).toFixed(1) + '%     255 · ' + (100 * white).toFixed(1) + '%'
    }
    const interval = window.setInterval(render, 165)
    render()
    return () => window.clearInterval(interval)
  }, [enabled, mode])
  return (
    <div className="s-scopes">
      <div className="s-strip">
        <Select
          label="Color scope"
          hide
          value={mode}
          values={scopeNames}
          set={(k) => {
            choose(k)
            enable(true)
          }}
        />
        <span className="grow" />
        <IconButton icon={Info} active={help} label="Read the scope" size={14} run={() => toggle(!help)} />
        <IconButton
          icon={enabled ? PanelTopClose : PanelTopOpen}
          label={(enabled ? 'Hide' : 'Show') + ' scopes'}
          size={14}
          run={() => enable(!enabled)}
        />
      </div>
      {enabled && (
        <canvas ref={ref} className="s-hist" aria-label={mode === 'Histogram' ? 'RGB histogram' : mode} />
      )}
      {help && (
        <>
          <Help>{descriptions[mode]}</Help>
          {enabled && (
            <>
              <div className="s-hist-value" ref={levels} />
              <Help>Estimated share of preview pixels touching either channel limit.</Help>
            </>
          )}
        </>
      )}
    </div>
  )
}
type GradeProps = { grade: Grade; apply: (g: Grade) => void }
type Triple = [number, number, number]
export function Balance({ grade, apply }: GradeProps) {
  const [zone, select] = useState('Shadows')
  const zones = ['Shadows', 'Midtones', 'Highlights']
  const field = toneBands[zones.indexOf(zone)]
  const [x, y, z] = grade[field] || [0, 0, 0]
  function change(a: number, b: number, v = z) {
    const m = Math.max(1, Math.hypot(a, b) / 100)
    apply({ [field]: [round(a / m, 1), round(b / m, 1), v] })
  }
  const [hue, setHue] = useState<(typeof hueFamilies)[number]>('red')
  const h = grade.hues?.[hue] || [0, 0, 0]
  function mix(k: number, v: number) {
    const values = h.slice() as Triple
    values[k] = v
    apply({ hues: { ...grade.hues, [hue]: values } })
  }
  return (
    <>
      <Group
        title="Color wheels"
        initial={false}
        trail={
          <Reset
            label="Reset color wheels"
            run={() => apply({ lowTone: undefined, midTone: undefined, highTone: undefined })}
          />
        }
      >
        <Tabs value={zone} options={zones} set={select} />
        <div className="s-balance">
          <div
            role="group"
            aria-label={zone + ' wheel'}
            className="s-wheel"
            tabIndex={0}
            onDoubleClick={() => change(0, 0)}
            onKeyDown={(e) => {
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return
              e.stopPropagation()
              e.preventDefault()
              const inc = e.shiftKey ? 10 : 1
              if (e.key === 'Home') change(0, 0)
              else
                change(
                  x + inc * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')),
                  y + inc * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')),
                )
            }}
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              const place = (a: number, b: number) =>
                change(200 * ((a - r.left) / r.width - 0.5), 200 * ((b - r.top) / r.height - 0.5))
              place(e.clientX, e.clientY)
              trackPointer(e, (ev) => place(ev.clientX, ev.clientY))
            }}
          >
            <i style={{ left: (x + 100) / 2 + '%', top: (y + 100) / 2 + '%' }} />
          </div>
          <div className="s-coord">
            <Num
              label={zone + ' horizontal'}
              caption="X"
              compact
              value={x}
              min={-100}
              max={100}
              step={0.1}
              set={(v) => change(v, y)}
            />
            <Num
              label={zone + ' vertical'}
              caption="Y"
              compact
              value={y}
              min={-100}
              max={100}
              step={0.1}
              set={(v) => change(x, v)}
            />
            <button className="s-chip" onClick={() => change(0, 0, 0)}>
              Reset
            </button>
          </div>
        </div>
        <Slider label={zone + ' level'} min={-100} max={100} value={z} set={(v) => change(x, y, v)} />
      </Group>
      <Group
        title="Color mixer"
        initial={false}
        trail={<Reset label="Reset color mixer" run={() => apply({ hues: undefined })} />}
      >
        <div className="s-color-families">
          {hueFamilies.map((v, k) => (
            <button
              key={v}
              title={v}
              aria-label={'Mix ' + v}
              aria-pressed={v === hue}
              style={{
                background: [
                  '#fa5555',
                  '#ffa141',
                  '#ffe563',
                  '#5cd392',
                  '#49d4da',
                  '#5889ff',
                  '#956aff',
                  '#f865bc',
                ][k],
              }}
              onClick={() => setHue(v)}
            />
          ))}
        </div>
        <Slider label="Hue shift" min={-100} max={100} value={h[0]} set={(n) => mix(0, n)} />
        <Slider label="Color saturation" min={-100} max={100} value={h[1]} set={(n) => mix(1, n)} />
        <Slider label="Luminance" min={-100} max={100} value={h[2]} set={(n) => mix(2, n)} />
      </Group>
    </>
  )
}

function transferable(g: Grade) {
  const { key, softness, tolerance, spill, ...colors } = g
  return colors
}
function pixelated(a: Item, amount: number, video: boolean) {
  if (!amount) return false
  if (!video) return amount * a.scale > 1
  // Test the visible interval, not the inactive base or only the midpoint.
  // Standard eases are monotonic between keys. A custom cubic can also
  // have two interior extrema. Bound work by keys, not timeline length.
  const end = Math.max(0, a.duration - 1e-6)
  const visible = (t: number) => amount * atValue(a, 'scale', t) > 1
  if (visible(0) || visible(end)) return true
  const keys = track(a, 'scale')
  return keys.some((left, index) => {
    if (left.at > end) return false
    if (amount * left.values.scale! > 1) return true
    const right = keys[index + 1]
    if (!right || curveOf(left, 'scale').mode !== 'bezier') return false
    const [p, q, r, s] = segment('scale', left, right)
    const A = -p[1] + 3 * q[1] - 3 * r[1] + s[1]
    const B = 2 * (p[1] - 2 * q[1] + r[1])
    const C = q[1] - p[1]
    const disc = B * B - 4 * A * C
    if (disc < 0) return false
    const roots =
      A === 0
        ? B === 0
          ? []
          : [-C / B]
        : [(-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A)]
    return roots.some((u) => {
      if (!(u > 0 && u < 1)) return false
      const v = 1 - u
      const at = v ** 3 * p[0] + 3 * v * v * u * q[0] + 3 * v * u * u * r[0] + u ** 3 * s[0]
      return at <= end && visible(at)
    })
  })
}
function graded(a: Item, video: boolean) {
  const { lut, lutMix, hues, curve, redCurve, greenCurve, blueCurve, posterize, pixelate, ...rest } =
    transferable(a.grade || {})
  return (
    hasGrade(rest) ||
    !!(lut && lutMix !== 0) ||
    (posterize ?? 0) >= 2 ||
    pixelated(a, pixelate ?? 0, video) ||
    Object.values(hues || {}).some((ch) => ch?.some(Boolean)) ||
    [curve, redCurve, greenCurve, blueCurve].some((c) => c?.length && curveTable(c).some((v, j) => v !== j))
  )
}
/** A look for one layer, which keeps the layer's own chroma key. */
export function withLook(g: Grade, entry: Item) {
  return {
    ...transferable(g),
    key: entry.grade?.key,
    softness: entry.grade?.softness,
    tolerance: entry.grade?.tolerance,
    spill: entry.grade?.spill,
  }
}

// The inspector follows the last click. It isn't necessarily the graded
// reference: Shift-clicking a new, ungraded clip changes the inspector.
function MatchLook({ w, close }: { w: Workbench; close: () => void }) {
  const [{ original, selected, selection }] = useState(() => ({
    original: w.d,
    selected: w.movable.filter((a) => a.type !== 'audio'),
    selection: w.s.ids,
  }))
  const [candidates] = useState(() => new Set(selected.filter((a) => graded(a, original.kind === 'video'))))
  // Always require direction. An eligibility check can never know intent.
  const [source, choose] = useState<Item>()
  const targets = selected.filter((a) => a !== source)
  const [targetId, see] = useState('')
  const target = targets.find((a) => a.id === targetId) || targets[0]
  const [error, warn] = useState('')
  const [rendered, ready] = useState<Doc>()
  const before = useRef<HTMLCanvasElement>(null),
    after = useRef<HTMLCanvasElement>(null)
  const draft = useMemo(() => {
    if (!source) return original
    const ids = new Set(selected.filter((a) => a !== source).map((a) => a.id))
    return {
      ...original,
      items: original.items.map((a) =>
        ids.has(a.id) ? { ...a, grade: withLook(source.grade || {}, a) } : a,
      ),
    }
  }, [original, selected, source])
  const at = original.kind === 'video' ? target.start + target.duration / 2 : 0
  useEffect(() => {
    let stopped = false
    warn('')
    ready(undefined)
    async function preview() {
      for (const [doc, ref] of [
        [original, before],
        [draft, after],
      ] as const) {
        const frame = await snapshot(w, doc, at)
        const c = ref.current
        if (stopped || !c) return
        c.width = frame.width
        c.height = frame.height
        draw(c).drawImage(frame, 0, 0)
      }
      ready(draft)
    }
    if (source && candidates.has(source))
      void preview().catch((e) => {
        if (!stopped) warn(errorText(e))
      })
    return () => {
      stopped = true
    }
  }, [original, draft, w, at, source, candidates])
  const current = () =>
    w.d === original && w.s.ids.length === selection.length && selection.every((id, j) => w.s.ids[j] === id)
  const pick = (list: Item[], name: string, value: Item | undefined, change: (v: Item) => void) => (
    <Select
      label={name}
      values={value ? list.map((a) => a.id) : ['', ...list.map((a) => a.id)]}
      value={value?.id ?? ''}
      set={(id) => change(list.find((a) => a.id === id)!)}
      format={(id) => {
        if (!id) return 'Choose a reference…'
        const a = list.find((q) => q.id === id)!
        return selected.indexOf(a) + 1 + '. ' + a.name + (candidates.has(a) ? '' : ' · no look')
      }}
    />
  )
  return (
    <Modal title="Match colors" subtitle="My looks" width={620} close={close}>
      <div className="s-form">
        {pick(selected, 'Copy look from', source, choose)}
        {source &&
          original.kind === 'video' &&
          pick(targets, 'Frame at midpoint of', target, (a) => see(a.id))}
        <Help>
          Copy the reference’s adjustments to {selected.length - 1} other selected{' '}
          {selected.length === 2 ? 'item' : 'items'}. This replaces their looks, not their chroma keys or
          source media. Preview shows the whole composition, including any layers above the selection.
        </Help>
        {!current() ? (
          <p role="alert">Project or selection changed. Close and match again.</p>
        ) : !source && candidates.size > 1 ? (
          <p role="status">Several items have looks. Choose which one to copy.</p>
        ) : !source || !candidates.has(source) ? (
          <p role="status">Choose a reference with a look. An ungraded reference won’t clear other looks.</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : rendered !== draft ? (
          <p role="status">Rendering preview…</p>
        ) : null}
        <div className="s-grid2" hidden={rendered !== draft}>
          <div>
            Before
            <canvas style={{ width: '100%' }} aria-label="Before match" ref={before} />
          </div>
          <div>
            After
            <canvas style={{ width: '100%' }} aria-label="After match" ref={after} />
          </div>
        </div>
        <div className="s-strip">
          <button className="s-secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="s-action grow"
            disabled={!current() || rendered !== draft || !source || !candidates.has(source)}
            onClick={() => {
              if (!current()) return close()
              w.s.edit(draft, 'Match selected colors')
              close()
            }}
          >
            Apply look to {selected.length - 1}
          </button>
        </div>
      </div>
    </Modal>
  )
}

type LibraryProps = GradeProps & { i: Item; w: Workbench; set: Update }
export function LookActions({ i, w, grade, set }: LibraryProps) {
  const [saved, show] = useState<SavedLook[]>([]),
    [dialog, open] = useState<'' | 'new' | 'manage' | 'match'>('')
  const [name, write] = useState('')
  const load = () =>
    void savedLooks()
      .then(show)
      .catch((e) => w.s.tell(errorText(e)))
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  const others = w.movable.filter((a) => a.id !== i.id && a.type !== 'audio')
  async function save() {
    const title = name.trim()
    if (!title) return
    const id = nano()
    await w.s.task('Saving look…', async () => {
      show(await changeLook(id, { id, name: title, grade: transferable(grade) }))
      open('')
      write('')
      w.s.tell('Saved to My looks on this device')
    })
  }
  return (
    <>
      <Popup
        label="My looks"
        align="right"
        commands={[
          {
            name: 'Save current look',
            run: () => {
              write('')
              open('new')
            },
            icon: Save,
          },
          { name: 'Manage my looks', run: () => open('manage'), disabled: !saved.length },
          ...(others.length
            ? [{ name: 'Match ' + others.length + ' selected', icon: PaintBucket, run: () => open('match') }]
            : []),
          ...saved.map((v) => ({
            name: v.name,
            id: v.id,
            group: 'Device looks',
            run: () => set({ grade: withLook(gradeSchema.parse(v.grade), i) }, 'Look · ' + v.name),
          })),
        ]}
      >
        My looks <ChevronDown size={12} />
      </Popup>
      {dialog === 'match' && <MatchLook w={w} close={() => open('')} />}
      {dialog === 'new' && (
        <Modal title="Save a look" subtitle="Photo + Video" close={() => open('')} width={370}>
          <form
            className="s-form"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <input
              className="s-input"
              autoFocus
              value={name}
              name="name"
              placeholder="Look name"
              aria-label="Look name"
              maxLength={64}
              onChange={(e) => write(e.target.value)}
            />
            <Help>
              Reuse color, detail and effects in both editors on this device. Chroma keys stay with their
              original layer.
            </Help>
            <button className="s-action" disabled={!name.trim()}>
              Save look
            </button>
          </form>
        </Modal>
      )}
      {dialog === 'manage' && (
        <Modal title="My looks" subtitle="On this device" close={() => open('')} width={370}>
          {saved.length ? (
            saved.map((v) => (
              <div className="s-strip" key={v.id}>
                <button
                  className="s-chip grow"
                  onClick={() => {
                    set({ grade: withLook(v.grade, i) }, 'Look · ' + v.name)
                    open('')
                  }}
                >
                  {v.name}
                </button>
                <IconButton
                  icon={Trash2}
                  label={'Delete ' + v.name}
                  run={() => {
                    if (confirm('Delete “' + v.name + '” from this device?'))
                      void changeLook(v.id)
                        .then(show)
                        .catch((e) => w.s.tell(errorText(e)))
                  }}
                />
              </div>
            ))
          ) : (
            <Help>No saved looks.</Help>
          )}
        </Modal>
      )}
    </>
  )
}
export function LUTControls({ i, w, grade, apply }: LibraryProps) {
  const file = useRef<HTMLInputElement>(null)
  const read = async (f: File) => {
    await w.s.task('Reading .cube…', async () => {
      if (f.size > maxCubeBytes) throw Error('Choose a .cube file under 24 MB.')
      const lut = parseCube(await f.text(), f.name)
      if (w.record?.grade !== i.grade || w.record?.id !== i.id || !w.movable.some((a) => a.id === i.id))
        throw Error('Selection or grade changed. Choose the LUT again.')
      apply({ lut, lutMix: 100 })
    })
  }
  return (
    <Group
      title="LUT"
      initial={!!grade.lut}
      trail={
        grade.lut ? (
          <Reset label="Remove LUT" run={() => apply({ lut: undefined, lutMix: undefined })} />
        ) : undefined
      }
    >
      {grade.lut && (
        <>
          <b className="s-lut-name">{grade.lut.name}</b>
          <Slider
            label="LUT strength"
            value={grade.lutMix ?? 100}
            reset={100}
            unit="%"
            set={(lutMix) => apply({ lutMix })}
          />
        </>
      )}
      <div className="s-grid2">
        <button className="s-chip" onClick={() => file.current?.click()}>
          <Upload size={13} /> Load .cube
        </button>
        <button
          className="s-chip"
          onClick={() =>
            download(
              new Blob([cubeText(grade, i.name)], { type: 'text/plain' }),
              safeFilename(i.name).slice(0, 100) + '.cube',
            )
          }
        >
          <Download size={13} /> Export LUT
        </button>
      </div>
      <input
        hidden
        type="file"
        accept=".cube"
        ref={file}
        aria-label="Import LUT"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void read(f)
          e.target.value = ''
        }}
      />
      <Help>
        Import a 1D or 3D LUT as a 17³ color table. Export the current color treatment at 33³. Noise, keying
        and spatial effects stay in Forma.
      </Help>
    </Group>
  )
}
