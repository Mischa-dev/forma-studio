import { themed } from './look/look'
import { Pan, Fader } from './suite/Fader'
import { useState, useCallback, useEffect, useRef } from 'react'
import {
  Waypoints,
  Plus,
  ChevronDown,
  ChevronRight,
  Check,
  Layers,
  AudioLines,
  PanelRightClose,
  Power,
  Ellipsis,
  Activity,
  Gem,
  Trash2,
  ArrowUpRight,
  Route,
  Headphones,
  GitMerge,
  ArrowDownUp,
} from 'lucide-react'
import { type S, Btn, css, Menu } from './ui'
import { mastering, styles } from './master/chain'
import { type Track, type Bus, type Duck, clamp } from './model'
import { engine } from './audio'
import {
  type Route as PlaybackRoute,
  busKey,
  createBus,
  removeBus,
  sendKinds,
  sendLevel,
  duckSettings,
} from './routing'
import { fxCatalog } from './fx'
import { vol } from './utils'
import { live } from './view'
import { onScreen } from './visible'
import { soloAlone, swipeSwitches } from './gestures'
import './console.css'

export const mixLabel = (n: number) => (n > 1e-5 ? (20 * Math.log10(n)).toFixed(1) : '−∞')
const pct = (n: number) => Math.round(n * 100) + '%'
const scale = (value: number) => clamp((60 + 20 * Math.log10(Math.max(value, 1e-4))) / 60, 0, 1)
const stopDb = [0, -6, -12, -18, -24, -36, -48, -60]
const span = ['#b697ff', '#f196c1', '#ff9f77', '#efcb6b', '#68deb7', '#54d3f3']

type Intent = 'Routing' | 'Sidechain' | 'Channel'
type Focus = { intent: Intent; open: (view?: Intent) => void }
function Peak({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const parent = ref.current!
    const bars = [...parent.querySelectorAll<HTMLElement>('.cs-live')]
    const cap = parent.querySelector<HTMLElement>('i')!
    const data = new Float32Array(2048)
    let at = 0,
      peak = 0,
      level = [0, 0],
      hold = 0
    function draw(t: number) {
      if (t - at < 30) return
      at = t
      const master = id === '@master' ? engine.stereoScope() : undefined
      if (master)
        for (let i = 0; i < 2; i++) {
          master[i].getFloatTimeDomainData(data)
          let m = 0
          for (let j = 0; j < data.length; j++) m = Math.max(m, Math.abs(data[j]))
          level[i] = Math.max(level[i] * 0.84, m)
        }
      else level = [engine.level(id), 0]
      const current = Math.max(...level)
      if (peak <= current) {
        peak = current
        hold = t + 850
      } else if (t > hold) peak *= 0.93
      cap.style.bottom = scale(peak) * 100 + '%'
      cap.style.opacity = peak > 0.001 ? '1' : '0'
      cap.style.backgroundColor = peak >= 0.98 ? themed('#ff7768') : 'var(--color)'
      bars.forEach((el, i) => (el.style.transform = 'scaleY(' + scale(level[i]) + ')'))
    }
    return onScreen(parent, draw)
  }, [id])
  return (
    <div className="cs-meter" ref={ref}>
      <div>
        <span className="cs-live" />
      </div>
      {id === '@master' && (
        <div>
          <span className="cs-live" />
        </div>
      )}
      <i />
    </div>
  )
}
const Strip = live(function Strip({ s, t, b, open }: { t?: Track; b?: Bus } & S & Pick<Focus, 'open'>) {
  const target = t || b
  const id = t?.id || (b ? busKey(b.id) : '@master')
  const name = target?.name || 'Master'
  const v = target ? target.volume : s.project.master
  const main = !target,
    chosen = s.channelKey === id
  const parent = t?.output ? s.project.buses?.find((b) => b.id === t.output) : undefined
  const eq = target ? target.eq : s.project.eq,
    fx = target ? target.fx : s.project.fx
  function set(changes: Partial<Pick<Track, 'mute' | 'solo' | 'volume' | 'pan'>>, group?: string) {
    if (t) s.modTrack(t, changes, group)
    else if (b) s.modBus(b, changes, group)
    else if (changes.volume !== undefined) s.patch({ master: changes.volume }, group)
  }
  function select(routeNotes = false) {
    if (t) {
      if (routeNotes && s.recording && s.arm !== t.id) s.choose(t, t.clips[0])
      else if (s.track.id !== t.id) s.focusTrack(t, t.clips[0])
      s.targetMix('')
    } else s.targetMix(id)
  }
  return (
    <div
      className={
        'channel mix-strip' + (main ? ' output' : '') + (chosen ? ' current' : '') + (b ? ' bus' : '')
      }
      style={css({ '--color': target?.color || 'var(--lime)' })}
      data-channel={id}
    >
      <button
        className="cs-title"
        title={name}
        aria-label={'Select channel ' + name}
        aria-pressed={chosen}
        onClick={() => select(true)}
        onDoubleClick={() => open(b ? 'Channel' : 'Routing')}
      >
        <i />
        <strong>{name}</strong>
      </button>
      <div
        className="cs-row cs-toggles"
        data-switches={t?.id}
        onPointerDown={(e) => t && swipeSwitches(e, s, t)}
      >
        {target ? (
          <>
            <Btn
              label={'Mute ' + name}
              active={target.mute}
              toggles="mute"
              onClick={() => set({ mute: !target.mute })}
            >
              M
            </Btn>
            <Btn
              label={'Solo ' + name}
              active={target.solo}
              toggles="solo"
              onClick={(e) => (e.altKey && t ? soloAlone(s, t) : set({ solo: !target.solo }))}
            >
              S
            </Btn>
            {t ? (
              <Btn
                label={'Arm ' + name}
                active={s.arm === t.id}
                cls="cs-arm"
                onClick={() => {
                  select(true)
                  s.setArm(s.arm === t.id ? '' : t.id)
                }}
              >
                <i />
              </Btn>
            ) : (
              <Btn
                label={'Settings for ' + name}
                icon={Ellipsis}
                size={13}
                onClick={() => {
                  select()
                  open('Channel')
                }}
              />
            )}
          </>
        ) : (
          <button
            className="cs-master"
            title="Master processing"
            onClick={() => {
              select()
              open('Channel')
            }}
          >
            {s.project.masterMode === 'clean' ? 'Clean' : 'Studio'} <ChevronDown size={12} />
          </button>
        )}
      </div>
      <div className="cs-row cs-process">
        <button
          aria-label={'Equalize ' + name}
          className={eq?.some((a) => !a.off) ? 'on' : ''}
          onClick={() => {
            select()
            s.openPanel('EQ')
          }}
        >
          EQ
        </button>
        <button
          aria-label={'Inserts on ' + name}
          className={fx?.some((a) => !a.bypass) ? 'on' : ''}
          onClick={() => {
            select()
            s.openPanel('Effects')
          }}
        >
          FX{fx?.length ? ' ' + fx.length : ''}
        </button>
      </div>
      {target ? (
        <Pan value={target.pan} set={(pan) => set({ pan }, id + 'pan')} />
      ) : (
        <span className="cs-io">L &nbsp; · &nbsp; R</span>
      )}
      <div className="cs-fader">
        <div className="cs-marks">
          {stopDb.map((db) => (
            <span key={db} style={{ top: (-db / 60) * 100 + '%' }}>
              {db || '0'}
            </span>
          ))}
        </div>
        <Fader
          label={name + ' volume'}
          display={vol(v)}
          value={v}
          set={(volume, reset) => set({ volume }, reset ? undefined : id + 'volume')}
        />
        <Peak id={id} />
      </div>
      <div className="cs-value" title="Set fader in dB, −60 to 0">
        <input
          type="number"
          min="-60"
          max="0"
          step=".1"
          aria-label={name + ' gain in decibels'}
          key={v}
          defaultValue={v ? Number(mixLabel(v)) : -60}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const n = clamp(Number(e.target.value), -60, 0)
            if (e.target.value && Number.isFinite(n) && Number(mixLabel(v)) !== n)
              set({ volume: n <= -60 ? 0 : 10 ** (n / 20) })
            else e.target.value = v ? mixLabel(v) : '-60'
          }}
        />
        <small>dB</small>
      </div>
      <button
        className="cs-route"
        title={'Output · ' + (parent?.name || 'Master')}
        aria-label={'Routing for ' + name}
        onClick={() => {
          select()
          open(t ? 'Routing' : 'Channel')
        }}
      >
        <span>
          {parent?.name || (b ? (b.kind === 'group' ? 'Group' : 'Return') : main ? 'Stereo out' : 'Master')}
        </span>
        <ChevronRight size={10} />
      </button>
    </div>
  )
})

function DuckView({ s }: S) {
  const t = s.track,
    duck = t.duck
  const meter = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!duck) return
    let handle = 0
    function draw() {
      const node = meter.current
      if (node) {
        const reduction = engine.reduction(t.id)
        node.querySelector('b')!.textContent = (reduction ? '-' : '') + reduction.toFixed(1) + ' dB'
        node.style.setProperty('--gr', Math.min(100, (reduction * 100) / 36) + '%')
      }
      handle = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(handle)
  }, [t.id, duck?.source])
  function set(patch: Partial<Duck>, k?: string) {
    if (duck) s.modTrack(t, { duck: { ...duck, ...patch } }, k ? t.id + 'duck' + k : undefined)
  }
  const controls = [
    ['threshold', 'Threshold', -60, 0, 1, ' dB'],
    ['ratio', 'Ratio', 1, 40, 0.5, ' : 1'],
    ['attack', 'Attack', 0.1, 200, 0.1, ' ms'],
    ['release', 'Release', 8, 2000, 1, ' ms'],
    ['depth', 'Mix', 0, 1, 0.01, ''],
  ] as const
  return (
    <>
      <div className="cs-title-line">
        <b>Sidechain compressor</b>
        {duck && (
          <Btn
            icon={Power}
            label="Enable sidechain"
            active={!duck.off}
            onClick={() => set({ off: !duck.off })}
            size={14}
          />
        )}
      </div>
      <label className="cs-field">
        Trigger
        <select
          aria-label="Sidechain source"
          value={duck?.source || ''}
          onChange={(e) => {
            const source = e.target.value
            s.modTrack(t, {
              duck: source ? { ...duckSettings(source), ...duck, source } : undefined,
            })
          }}
        >
          <option value="">Off</option>
          {s.project.tracks
            .filter((q) => q.id !== t.id)
            .map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
        </select>
      </label>
      {duck ? (
        <>
          <div className="cs-reduction" ref={meter}>
            <span>Gain reduction</span>
            <b>0.0 dB</b>
            <i />
          </div>
          {controls.map(([key, label, min, max, step, unit]) => (
            <label key={key} className="cs-slider-field">
              <span>{label}</span>
              <input
                aria-label={'Sidechain ' + label}
                type="range"
                min={min}
                max={max}
                step={step}
                value={duck[key]}
                onChange={(e) => set({ [key]: +e.target.value }, key)}
              />
              <small>{key === 'depth' ? pct(duck.depth) : duck[key] + unit}</small>
            </label>
          ))}
          <div className="cs-inline">
            {(
              [
                ['Subtle', -21, 3, 13, 248, 0.55],
                ['Kick', -32, 8, 1, 153, 0.93],
                ['Vocal', -25, 4, 8, 349, 0.66],
              ] as const
            ).map(([name, threshold, ratio, attack, release, depth]) => (
              <button key={name} onClick={() => set({ threshold, ratio, attack, release, depth })}>
                {name}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>
          Select another track to turn this one down when that track gets louder. For a pumping bass, select
          the bass channel here and choose the kick as its trigger.
        </p>
      )}
      <p>The detector listens before the trigger fader, even if you mute that track.</p>
    </>
  )
}

type Add = (kind: Bus['kind'], preset?: (typeof sendKinds)[number], assign?: boolean) => void
function Routes({ s, add }: S & { add: Add }) {
  const t = s.track,
    channels = s.project.buses || []
  const groups = channels.filter((b) => b.kind === 'group'),
    aux = channels.filter((b) => b.kind === 'aux')
  const rows = new Set(s.selected.map((r) => r.track.id))
  const several = rows.has(t.id) && rows.size > 1
  return (
    <>
      <b>Output</b>
      <label className="cs-field">
        Route to
        <select
          aria-label="Channel output"
          value={t.output || ''}
          onChange={(e) => {
            if (e.target.value === '+') add('group', undefined, true)
            else s.modTrack(t, { output: e.target.value || undefined })
          }}
        >
          <option value="">Master</option>
          {groups.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
          <option value="+">+ New group</option>
        </select>
      </label>
      {several && (
        <button className="cs-action" onClick={() => add('group', undefined, true)}>
          Group {rows.size} selected tracks
        </button>
      )}
      <div className="cs-title-line">
        <b>Effects sends</b>
        <Menu
          label="Add return"
          align="right"
          button={
            <>
              <Plus size={13} />
              Return
            </>
          }
        >
          {sendKinds.map((p) => (
            <button onClick={() => add('aux', p, true)} key={p}>
              {fxCatalog[p].name}
            </button>
          ))}
        </Menu>
      </div>
      {aux.map((a) => {
        const send = t.sends?.find((x) => x.id === a.id)
        const pre = !!send?.pre,
          amount = send?.level || 0
        return (
          <div key={a.id} className="cs-send" style={css({ '--color': a.color })}>
            <div className="cs-title-line">
              <button
                title="Edit return effects"
                onClick={() => {
                  s.targetMix(busKey(a.id))
                  s.openPanel('Effects')
                }}
              >
                {a.name}
                <ArrowUpRight size={12} />
              </button>
              <button
                className={pre ? 'on' : ''}
                title="Toggle pre or post fader"
                aria-label={'Tap point for ' + a.name}
                onClick={() => s.modTrack(t, { sends: sendLevel(t, a.id, amount, !pre) })}
              >
                {pre ? 'Pre' : 'Post'}
              </button>
            </div>
            <label>
              <input
                type="range"
                min="0"
                max="1"
                step=".005"
                aria-label={'Send to ' + a.name}
                value={amount}
                onChange={(e) =>
                  s.modTrack(t, { sends: sendLevel(t, a.id, +e.target.value, pre) }, t.id + 'send' + a.id)
                }
                onDoubleClick={() => s.modTrack(t, { sends: sendLevel(t, a.id, 0, pre) })}
              />
              <span>{mixLabel(amount)} dB</span>
            </label>
          </div>
        )
      })}
      {!aux.length && (
        <p>Add one effect return to share its sound across tracks. A new return starts fully wet.</p>
      )}
      <b>Built-in sends</b>
      {(['reverb', 'delay'] as const).map((k) => (
        <label key={k} className="cs-slider-field">
          <span>{k === 'reverb' ? 'Room' : 'Echo'}</span>
          <input
            aria-label={'Built-in ' + k}
            type="range"
            min="0"
            max="1"
            step=".01"
            value={t[k]}
            onChange={(e) => s.modTrack(t, { [k]: +e.target.value }, t.id + k)}
          />
          <small>{pct(t[k])}</small>
        </label>
      ))}
    </>
  )
}
function BusView({ s, b }: { b: Bus } & S) {
  const group = b.kind === 'group'
  const [confirm, ask] = useState(false)
  const tracks = s.project.tracks
  return (
    <>
      <div className="cs-title-line">
        <b>{group ? 'Group' : 'Effect return'}</b>
        <Btn label="Remove channel" icon={Trash2} size={14} onClick={() => ask(!confirm)} />
      </div>
      {confirm && (
        <>
          <p>Remove this channel and its effects? Its tracks will stay in the arrangement.</p>
          <button
            className="cs-action"
            onClick={() => {
              s.edit(removeBus(s.current.current, b.id))
              s.targetMix('')
            }}
          >
            Confirm removal
          </button>
        </>
      )}
      <label className="cs-field">
        Name
        <input
          aria-label="Channel name"
          key={b.id}
          defaultValue={b.name}
          maxLength={90}
          onBlur={(e) => {
            const name = e.target.value.trim()
            if (name && name !== b.name) s.modBus(b, { name })
            if (!name) e.target.value = b.name
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </label>
      <div className="cs-colors">
        {span.map((color) => (
          <button
            key={color}
            title={color}
            aria-label={'Color ' + color}
            aria-pressed={color === b.color}
            style={{ backgroundColor: color }}
            onClick={() => s.modBus(b, { color })}
          />
        ))}
      </div>
      <div className="cs-inline">
        <button onClick={() => s.openPanel('EQ')}>Equalizer</button>
        <button onClick={() => s.openPanel('Effects')}>Effects</button>
      </div>
      <b>{group ? 'Group members' : 'Receives from'}</b>
      {tracks.map((t) => {
        const active = group ? b.id === t.output : !!t.sends?.some((a) => a.id === b.id && a.level > 0)
        return (
          <button
            key={t.id}
            className="cs-member"
            aria-pressed={active}
            aria-label={(active ? 'Remove ' : 'Add ') + t.name + (active ? ' from ' : ' to ') + b.name}
            onClick={() =>
              s.modTrack(
                t,
                group
                  ? { output: active ? undefined : b.id }
                  : { sends: sendLevel(t, b.id, active ? 0 : 0.24) },
              )
            }
          >
            <i style={{ background: t.color }} />
            <span>{t.name}</span>
            {active ? <Check size={15} /> : <Plus size={14} />}
          </button>
        )
      })}
    </>
  )
}
function Output({ s }: S) {
  const made = mastering(s.project)
  const clean = s.project.masterMode === 'clean'
  return (
    <>
      <b>Master processing</b>
      <div className="cs-inline">
        <button aria-pressed={!clean} onClick={() => s.patch({ masterMode: 'studio' })}>
          Studio
        </button>
        <button aria-pressed={clean} onClick={() => s.patch({ masterMode: 'clean' })}>
          Clean
        </button>
      </div>
      <p>
        {clean
          ? 'Master inserts, EQ and fader only. Check for clipping before export.'
          : 'Includes a 15 Hz low cut, gentle compression and a soft ceiling after master inserts.'}
      </p>
      <button className="cs-action" onClick={() => s.openPanel('EQ')}>
        <Activity size={14} />
        Spectrum and stereo scope
      </button>
      <button className="cs-action" onClick={() => s.openPanel('Effects')}>
        <Layers size={14} />
        Master inserts
      </button>
      <button className="cs-action" onClick={() => s.show('master')}>
        <Gem size={14} />
        {made ? 'Mastered · ' + styles[made.style].name : 'Master the song'}
      </button>
      <button className="cs-action" onClick={() => s.show('export')}>
        Export <ArrowUpRight size={14} />
      </button>
    </>
  )
}

export default function Console({ s }: S) {
  const [view, show] = useState<Intent | undefined>()
  const p = s.project,
    buses = p.buses || []
  const open = useCallback((intent: Intent = 'Routing') => show(intent), [])
  const track = !s.masterTarget && !s.mixBus
  const chosen = view ? (track ? (view === 'Channel' ? 'Routing' : view) : 'Channel') : undefined
  const grid = useRef<HTMLDivElement>(null)
  const add: Add = (kind, preset, assign = false) => {
    try {
      const b = createBus(p, kind, preset)
      const rows = new Set(s.selected.map((r) => r.track.id))
      const ids = rows.has(s.track.id) && kind === 'group' ? rows : new Set([s.track.id])
      const tracks = assign
        ? p.tracks.map((t) =>
            ids.has(t.id)
              ? kind === 'group'
                ? { ...t, output: b.id }
                : { ...t, sends: sendLevel(t, b.id, 0.24) }
              : t,
          )
        : p.tracks
      s.patch({ buses: [...buses, b], tracks })
      if (kind === 'aux' && assign) open('Routing')
      else {
        s.targetMix(busKey(b.id))
        open('Channel')
      }
      s.tell((kind === 'aux' ? 'Added effect return · ' : 'Added group · ') + b.name)
      requestAnimationFrame(() => {
        if (grid.current) grid.current.scrollLeft = grid.current.scrollWidth
      })
    } catch (e) {
      s.tell((e as Error).message)
    }
  }
  function toggle(view: Intent) {
    if (view !== 'Channel' && !track) s.targetMix('')
    show(chosen === view ? undefined : view)
  }
  return (
    <div className="mix-console">
      <div className="cs-tools">
        <Menu
          label="Add mixer channel"
          button={
            <>
              <Plus size={14} />
              Channel <ChevronDown size={12} />
            </>
          }
        >
          <button onClick={() => s.show('add')}>
            <AudioLines />
            New track
          </button>
          <button onClick={() => add('group')}>
            <Layers />
            New group
          </button>
          <button onClick={() => add('group', undefined, true)}>
            <GitMerge />
            Group selection
          </button>
          <hr />
          <label>Shared effect return</label>
          {sendKinds.map((preset) => (
            <button key={preset} onClick={() => add('aux', preset)}>
              {fxCatalog[preset].name}
            </button>
          ))}
        </Menu>
        <i />
        <button aria-pressed={chosen === 'Routing'} onClick={() => toggle('Routing')}>
          <Route size={14} />
          Routing
        </button>
        <button aria-pressed={chosen === 'Sidechain'} onClick={() => toggle('Sidechain')}>
          <ArrowDownUp size={14} />
          Sidechain
        </button>
        <button aria-label="Write automation pass" title="Write automation · Alt A" onClick={s.openRides}>
          <Waypoints size={14} />
          Automation
        </button>
        <button onClick={() => s.openPanel('EQ')}>
          <Activity size={14} />
          Analyzer
        </button>
        <div className="grow" />
        <button
          className="cs-quiet"
          onClick={() =>
            s.patch({
              tracks: p.tracks.map((t) => (t.solo ? { ...t, solo: false } : t)),
              buses: p.buses?.map((b) => (b.solo ? { ...b, solo: false } : b)),
            })
          }
          disabled={![...p.tracks, ...buses].some((t) => t.solo)}
        >
          Clear solos
        </button>
        <button
          onClick={() => {
            s.targetMix('@master')
            open('Channel')
          }}
          aria-pressed={chosen === 'Channel' && s.masterTarget}
        >
          <Headphones size={14} />
          Master
        </button>
      </div>
      <div className="cs-main">
        <div className="cs-grid" ref={grid}>
          {p.tracks.map((t) => (
            <Strip key={t.id} t={t} s={s} open={open} />
          ))}
          {buses.map((b) => (
            <Strip key={busKey(b.id)} b={b} s={s} open={open} />
          ))}
          <Strip s={s} open={open} />
        </div>
        {chosen && (
          <div className="cs-inspector">
            <div className="cs-head">
              <strong>{s.channelName}</strong>
              <Btn
                label="Close channel settings"
                icon={PanelRightClose}
                size={15}
                onClick={() => show(undefined)}
              />
            </div>
            <div className="cs-options" key={s.channelKey + chosen}>
              {s.masterTarget ? (
                <Output s={s} />
              ) : s.mixBus ? (
                <BusView b={s.mixBus} s={s} />
              ) : chosen === 'Sidechain' ? (
                <DuckView s={s} />
              ) : (
                <Routes s={s} add={add} />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
