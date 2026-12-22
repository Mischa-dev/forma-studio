import { mixFolders } from './folderMix'
import { passLength } from './regionLoops'
import { useState, useMemo, memo, lazy, Suspense, type DragEvent } from 'react'
import {
  Play,
  Square,
  Plus,
  Ellipsis,
  Infinity as InfinityIcon,
  FastForward,
  ArrowRight,
  History,
  ChevronFirst,
  Repeat2,
} from 'lucide-react'
import { type S, Btn, css } from './ui'
import { useBeat } from './studio'
import { TrackHeader, Pattern, Waveform } from './Arrangement'
import { type Track, type Scene, type Clip, type Slot } from './model'
import {
  sceneList,
  emptyScene,
  withSlot,
  liveAt,
  fromMix,
  quantums,
  maxScenes,
  laneList,
  nextIn,
  type Quantum,
} from './scenes'
import { meter } from './conductor'
const SetEditor = lazy(() => import('./SceneTools'))
const TakeEditor = lazy(() => import('./KeepSet'))
const dragMime = 'application/x-forma-cell'
const sceneMime = 'application/x-forma-scene'
function TakeButton({ s, run }: S & { run: () => void }) {
  const beat = useBeat()
  const n = Math.min(64, Math.ceil(meter(s.project).barsAt(s.playing ? beat : s.played)))
  return (
    <button
      aria-label="Keep take"
      title="Turn the last performance into editable regions"
      className="btn take-button"
      disabled={!s.setList.length || !n}
      onClick={run}
    >
      <History size={14} /> Keep take{n > 0 && <b>{n}</b>}
    </button>
  )
}
export function SceneControls({ s }: S) {
  const [bars, set] = useState(4),
    [review, open] = useState(false)
  return (
    <div className="tools scene-tools">
      <TakeButton
        s={s}
        run={() => {
          s.stop()
          open(true)
        }}
      />
      <select
        aria-label="Launch timing"
        value={s.quantum}
        onChange={(e) => s.setQuantum(e.target.value as Quantum)}
      >
        {quantums.map((q) => (
          <option key={q} value={q}>
            {q === 'Free' ? 'Free' : q === 'Beat' || q === 'Bar' ? 'Next ' + q.toLowerCase() : q}
          </option>
        ))}
      </select>
      <Btn
        label="Clear cells"
        icon={Square}
        size={12}
        onClick={() => {
          s.stop(true)
          s.launch({})
        }}
      >
        Clear
      </Btn>
      <div className="grow" />
      <select aria-label="Scene length" value={bars} onChange={(e) => set(+e.target.value)}>
        {[1, 2, 4, 8, 16, 32].map((n) => (
          <option value={n} key={n}>
            {n} {n === 1 ? 'bar' : 'bars'}
          </option>
        ))}
      </select>
      <Btn icon={Plus} size={14} label="Append scene" onClick={() => s.capture(bars)}>
        Append scene
      </Btn>
      {review && (
        <Suspense>
          <TakeEditor s={s} close={() => open(false)} />
        </Suspense>
      )}
    </div>
  )
}
const Mini = memo(({ c }: { c: Clip }) =>
  c.audio ? (
    <Waveform peaks={c.peaks || []} reverse={c.reverse} />
  ) : (
    <Pattern notes={c.notes} duration={passLength(c)} />
  ),
)
type Edit = (scene: Scene, track?: Track) => void
function pick(e: DragEvent, type: string) {
  return e.dataTransfer.types.includes(type)
}
function receive(e: DragEvent, type: string) {
  if (!pick(e, type)) return
  e.preventDefault()
  e.currentTarget.classList.add('accept-slot')
  e.dataTransfer.dropEffect = type === sceneMime || e.shiftKey ? 'move' : 'copy'
}
function leave(e: DragEvent) {
  e.currentTarget.classList.remove('accept-slot')
}
function SceneBar({ s, list, edit }: S & { list: Scene[]; edit: Edit }) {
  const beat = useBeat()
  const cues = s.setList.filter((c) => c.title)
  const idx = nextIn(cues, beat)
  const current = cues[idx - 1],
    next = cues[idx]
  return (
    <div className="scene-row">
      {list.map((sc, i) => {
        const active = sc.id === current?.title?.id
        const queued = s.playing && sc.id === next?.title?.id && !next?.auto
        const Launch = active && s.playing ? Repeat2 : Play
        const Move =
          sc.follow === 'first'
            ? ChevronFirst
            : sc.follow === 'stop'
              ? Square
              : sc.follow === 'jump'
                ? FastForward
                : ArrowRight
        return (
          <div
            key={sc.id}
            data-column={sc.id}
            style={css({ '--tone': sc.color })}
            className={'scene-header' + (active ? ' active' : '') + (queued ? ' pending' : '')}
            onDragOver={(e) => receive(e, sceneMime)}
            onDragLeave={leave}
            onDrop={(e) => {
              leave(e)
              if (!pick(e, sceneMime)) return
              e.preventDefault()
              const a = list.findIndex((q) => q.id === e.dataTransfer.getData(sceneMime))
              if (a !== -1 && a !== i) {
                const scenes = list.slice()
                scenes.splice(i, 0, ...scenes.splice(a, 1))
                s.patch({ scenes })
              }
            }}
          >
            <button
              draggable={true}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData(sceneMime, sc.id)
              }}
              className="scene-start"
              aria-pressed={active}
              aria-label={sc.name}
              disabled={!sc.slots.length && !sc.follow}
              title={sc.name + ' · ' + (i < 9 ? 'Shift + ' + (i + 1) + ' · ' : '') + 'Drag to reorder'}
              onClick={() => s.launchScene(i)}
              onContextMenu={(e) => {
                e.preventDefault()
                edit(sc)
              }}
            >
              <Launch fill={Launch === Play ? 'currentColor' : 'none'} size={12} />
              <b>{sc.name}</b>
              {sc.follow && (
                <small>
                  {sc.bars}
                  <Move size={11} />
                </small>
              )}
              {active && s.playing && next && (
                <i style={{ width: ((beat - current.at) / (next.at - current.at)) * 100 + '%' }} />
              )}
            </button>
            <button title="Edit scene" aria-label={'Edit ' + sc.name} onClick={() => edit(sc)}>
              <Ellipsis size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
function Slots({
  s,
  t,
  list,
  slots,
  edit,
}: S & { t: Track; list: Scene[]; slots: Map<string, Slot>[]; edit: Edit }) {
  const beat = useBeat()
  const lanes = laneList(s.setList).get(t.id) || []
  const index = nextIn(lanes, beat)
  const active = lanes[index - 1],
    pending = lanes[index]
  const waiting = pending && !s.setList.find((c) => c.at === pending.at)?.auto
  const clips = useMemo(() => new Map(t.clips.map((c) => [c.id, c])), [t.clips])
  function drop(e: DragEvent, to: Scene) {
    leave(e)
    if (!pick(e, dragMime)) return
    e.preventDefault()
    const [source, id] = e.dataTransfer.getData(dragMime).split(':')
    if (id !== t.id) {
      s.tell('Drop a region on its own track.')
      return
    }
    const from = list.find((q) => q.id === source)
    const slot = from?.slots.find((l) => l.id === id)
    if (!from || !slot || from === to) return
    s.patch({
      scenes: list.map((sc) =>
        sc === to ? withSlot(sc, slot) : e.shiftKey && sc === from ? withSlot(sc, { id }) : sc,
      ),
    })
  }
  return (
    <div className="scene-row">
      {list.map((sc, i) => {
        const slot = slots[i].get(t.id)
        const c = slot?.clip ? clips.get(slot.clip) : undefined
        const live =
          active?.clip &&
          c &&
          active.clip === c.id &&
          (!active.origin || active.origin === sc.id) &&
          (!active.once || beat < active.at + c.duration)
        const will = waiting ? pending.clip && c && pending.clip === c.id && pending.origin === sc.id : live
        const phase =
          live && s.playing && c
            ? ((beat - active.at) %
                (c.duration < 0.5 && !active.once ? meter(s.project).at(active.at).size : c.duration)) /
              c.duration
            : 0
        const Icon = will && s.playing ? Square : Play
        return (
          <div
            className="set-slot"
            key={sc.id}
            onDragOver={(e) => receive(e, dragMime)}
            onDragLeave={leave}
            onDrop={(e) => drop(e, sc)}
          >
            {c ? (
              <>
                <button
                  className={'perform-cell' + (waiting && will ? ' pending' : live ? ' live' : '')}
                  title={c.name + ' · Launch or stop · Drag to copy · Right-click to edit'}
                  aria-label={'Launch ' + c.name}
                  aria-pressed={!!will}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copyMove'
                    e.dataTransfer.setData(dragMime, sc.id + ':' + t.id)
                  }}
                  onClick={() => {
                    s.choose(t, c)
                    const id = will && s.playing ? '' : c.id
                    s.launch(
                      { [t.id]: { clip: id, at: 0, origin: sc.id, once: slot?.mode === 'once' } },
                      false,
                    )
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    s.choose(t, c)
                    s.openPanel(c.audio ? 'Audio' : 'Piano Roll')
                  }}
                >
                  <i style={{ width: Math.min(100, phase * 100) + '%' }} />
                  <Icon size={11} fill="currentColor" />
                  <b>{c.name}</b>
                  {slot?.mode === 'once' && <small>1×</small>}
                  <Mini c={c} />
                </button>
                <button
                  className="slot-options"
                  title="Assign region or set playback"
                  aria-label={'Assign ' + t.name + ' in ' + sc.name}
                  onClick={() => edit(sc, t)}
                >
                  <Ellipsis size={14} />
                </button>
              </>
            ) : (
              <button
                className="scene-add"
                aria-label={'Assign ' + t.name + ' in ' + sc.name}
                onClick={() => edit(sc, t)}
              >
                {slot?.mode === 'hold' ? (
                  <>
                    <InfinityIcon size={16} /> Keep playing
                  </>
                ) : (
                  <Plus size={14} />
                )}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
export function LiveGrid({ s }: S) {
  const p = s.project,
    list = sceneList(p)
  const slots = useMemo(() => list.map((sc) => new Map(sc.slots.map((x) => [x.id, x]))), [list])
  const [editing, open] = useState<{ scene: Scene; t?: Track; create?: boolean }>()
  const edit: Edit = (scene, t) => open({ scene, t })
  const heard = mixFolders(p).tracks
  const solo = heard.some((t) => t.solo)
  return (
    <div className="arrange-scroll">
      <div
        className="lines scenes"
        style={css({
          '--length': Math.max(6, p.tracks.length),
          '--cols': list.length,
          minWidth: 'calc(var(--side) + ' + list.length * 158 + 'px)',
        })}
      >
        <div className="ruler-row">
          <div className="ruler-label">
            <button
              aria-label="Add scene"
              title="Save the playing combination as a scene"
              disabled={list.length >= maxScenes}
              onClick={() => {
                const cells = liveAt(p, s.setList, s.beat(), true)
                open({ scene: { ...emptyScene(list.length), slots: fromMix(cells) }, create: true })
              }}
            >
              <Plus size={14} /> New scene
            </button>
          </div>
          <SceneBar s={s} list={list} edit={edit} />
        </div>
        {p.tracks.map((t, i) => (
          <div
            key={t.id}
            style={css({ '--color': t.color })}
            className={
              'track ' + (s.track === t ? 'current ' : '') + (heard[i].mute || (solo && !heard[i].solo) ? 'quiet' : '')
            }
          >
            <TrackHeader s={s} t={t} i={i} />
            <Slots s={s} t={t} slots={slots} list={list} edit={edit} />
          </div>
        ))}
      </div>
      {editing && (
        <Suspense>
          <SetEditor s={s} {...editing} close={() => open(undefined)} />
        </Suspense>
      )}
    </div>
  )
}
