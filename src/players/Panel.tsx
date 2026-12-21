import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Dices, Drum, Guitar, Hand, Music2, Pencil, Piano, Undo2, Waves, type LucideIcon } from 'lucide-react'
import { clamp, uid, type Clip } from '../model'
import { chordName } from '../chords'
import { passLength } from '../regionLoops'
import { meter } from '../conductor'
import { css, type S } from '../ui'
import { editAt, isKept, setEdit, type Player, type Role } from './model'
import { changeStyle, roleNames, styleOf, styles } from './styles'
import { soundChange } from './band'
import { Song } from './song'
import './players.css'

export const roleIcons: Record<Role, LucideIcon> = {
  drums: Drum,
  bass: Waves,
  keys: Piano,
  guitar: Guitar,
}

/** One dot for the two things that matter most: how loud, and how busy. */
function Pad({ player, set }: { player: Player; set: (v: Partial<Player>, group: string) => void }) {
  const pad = useRef<HTMLDivElement>(null)
  const group = useRef('')
  function move(e: PointerEvent) {
    const r = pad.current!.getBoundingClientRect()
    set(
      {
        busy: clamp((e.clientX - r.x) / r.width, 0, 1),
        energy: clamp(1 - (e.clientY - r.y) / r.height, 0, 1),
      },
      group.current,
    )
  }
  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.01 : 0.05
    const x = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
    const y = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0
    if (!x && !y) return
    e.preventDefault()
    e.stopPropagation()
    set(
      {
        busy: clamp(player.busy + x, 0, 1),
        energy: clamp(player.energy + y, 0, 1),
      },
      'player-pad',
    )
  }
  const percent = (n: number) => Math.round(n * 100) + '%'
  return (
    <div className="pl-pad-wrap">
      <span className="pl-top">Louder</span>
      <span className="pl-left">Simpler</span>
      <div
        ref={pad}
        className="pl-pad"
        role="slider"
        tabIndex={0}
        aria-label="Loudness and complexity"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(player.energy * 100)}
        aria-valuetext={'Loudness ' + percent(player.energy) + ', complexity ' + percent(player.busy)}
        onKeyDown={key}
        onPointerDown={(e) => {
          if (e.button) return
          group.current = uid()
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        <b
          style={{
            left: player.busy * 100 + '%',
            top: (1 - player.energy) * 100 + '%',
          }}
        />
      </div>
      <span className="pl-right">Busier</span>
      <span className="pl-bottom">Softer</span>
    </div>
  )
}
type Dial = [field: 'fills' | 'swing' | 'feel' | 'human' | 'color', label: string, low: string, high: string]
const middle: Record<Dial[0], string> = {
  fills: 'Some',
  swing: 'A little',
  feel: 'On the beat',
  human: 'Natural',
  color: 'Sevenths',
}
const dials: Record<Role, Dial[]> = {
  drums: [
    ['fills', 'Fills', 'None', 'Lots'],
    ['swing', 'Swing', 'Straight', 'Swung'],
    ['feel', 'Feel', 'Laid back', 'Pushing'],
    ['human', 'Human', 'Exact', 'Loose'],
  ],
  bass: [
    ['swing', 'Swing', 'Straight', 'Swung'],
    ['feel', 'Feel', 'Laid back', 'Pushing'],
    ['human', 'Human', 'Exact', 'Loose'],
  ],
  keys: [
    ['color', 'Chords', 'Plain', 'Rich'],
    ['fills', 'Fills', 'None', 'Lots'],
    ['swing', 'Swing', 'Straight', 'Swung'],
    ['feel', 'Feel', 'Laid back', 'Pushing'],
    ['human', 'Human', 'Exact', 'Loose'],
  ],
  guitar: [
    ['color', 'Chords', 'Plain', 'Rich'],
    ['swing', 'Swing', 'Straight', 'Swung'],
    ['feel', 'Feel', 'Laid back', 'Pushing'],
    ['human', 'Human', 'Exact', 'Loose'],
  ],
}

export default function PlayerPanel({ s }: S) {
  const clip = s.clip,
    player = clip?.player
  const [chosen, choose] = useState<number[]>([])
  const [whole, setWhole] = useState(false)
  const song = useMemo(() => new Song(s.project), [s.project])
  if (!clip || !player) return <div className="empty">Select a session player’s region.</div>
  const { role } = player
  const Icon = roleIcons[role]
  const track = s.track,
    style = styleOf(player)
  const others = track.clips.filter((c) => c.player && c.id !== clip.id).length

  /** Change one thing here, or that same thing in every region this player has. */
  function change(update: (p: Player) => Player, group?: string, sound?: Partial<typeof track>) {
    const live = s.current.current.tracks.find((t) => t.id === track.id)
    if (!live) return
    const clips = live.clips.map((c): Clip => {
      if (!c.player || (c.id !== clip!.id && !whole)) return c
      const next = update(c.player)
      const titled = c.name.startsWith(styleOf(c.player).name)
      return {
        ...c,
        player: next,
        name: titled ? c.name.replace(styleOf(c.player).name, styleOf(next).name) : c.name,
      }
    })
    s.modTrack(live, { clips, ...sound }, group)
  }
  const set = (v: Partial<Player>, group?: string) => change((p) => ({ ...p, ...v }), group)

  const grid = meter(s.project)
  const first = grid.bar(clip.start + 1e-6)
  // A looped region shows the pass that repeats.
  const last = clip.start + passLength(clip)
  const bars = Array.from(
    {
      length: Math.min(512, Math.max(1, Math.ceil(grid.barsAt(last) - 1e-6) - first)),
    },
    (_, i) => {
      const start = Math.max(clip.start, grid.start(first + i)),
        end = Math.min(last, grid.start(first + i + 1))
      const section = song.section(first + i)
      return {
        number: first + i + 1,
        at: start - clip.start,
        length: end - start,
        chord: song
          .changes(start, end)
          .map((c) => chordName(c.chord, s.project.key))
          .join(' '),
        kept: isKept(editAt(player, start - clip.start)),
        section: section.start === first + i || !i ? section.name : '',
      }
    },
  )
  const marked = chosen.filter((i) => bars[i])
  const label = marked.length === 1 ? 'bar ' + bars[marked[0]].number : marked.length + ' bars'
  function editBars(edit: (bar: (typeof bars)[number]) => { take?: number } | undefined) {
    const next = marked.reduce((p, i) => setEdit(p, bars[i].at, bars[i].length, edit(bars[i])), player!)
    s.modClip(track, clip!, { player: next })
  }
  const leader = player.listen && role !== 'drums' ? song.drummer(clip.start) : undefined
  const hears =
    role === 'bass'
      ? 'Lock to the kick drum'
      : role === 'drums'
        ? ''
        : 'Leave room for the singer and the band'

  return (
    <div className="players" style={css({ '--tone': track.color })}>
      <div className="pl-styles">
        <div className="pl-who">
          <Icon size={18} />
          <strong>{roleNames[role]}</strong>
        </div>
        <div className="pl-list" role="listbox" aria-label="Playing style">
          {Object.entries(styles[role]).map(([id, item]) => (
            <button
              key={id}
              role="option"
              aria-selected={item === style}
              onClick={() => {
                if (item === style) return
                change(
                  (p) => changeStyle(p, id),
                  undefined,
                  soundChange(track, player, { ...player, style: id }),
                )
              }}
            >
              <b>{item.name}</b>
              <small>{item.info}</small>
            </button>
          ))}
        </div>
      </div>
      <Pad player={player} set={set} />
      <div className="pl-controls">
        <div className="pl-grooves" role="group" aria-label="Groove">
          {style.grooves.map((name, i) => (
            <button key={name} aria-pressed={player.groove === i} onClick={() => set({ groove: i })}>
              {name}
            </button>
          ))}
        </div>
        <div className="pl-dials">
          {dials[role].map(([field, name, low, high]) => {
            const min = field === 'feel' ? -1 : 0
            const locked = field === 'swing' && !!leader
            const value = locked ? leader!.swing : player[field]
            const part = (value - min) / (1 - min)
            return (
              <label key={field} title={locked ? 'Following the drummer’s swing' : low + ' to ' + high}>
                <span>
                  {name}
                  <small>
                    {locked ? 'With the drummer' : part < 0.34 ? low : part > 0.66 ? high : middle[field]}
                  </small>
                </span>
                <input
                  type="range"
                  aria-label={name}
                  min={min}
                  max={1}
                  step={0.01}
                  disabled={locked}
                  value={value}
                  style={css({
                    '--value': part * 100 + '%',
                  })}
                  onChange={(e) => set({ [field]: Number(e.target.value) }, 'player-' + field)}
                />
              </label>
            )
          })}
        </div>
        <div className="pl-follow">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={player.sections}
              onChange={(e) => set({ sections: e.target.checked })}
            />
            Follow verse and chorus markers
          </label>
          {hears && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={player.listen}
                onChange={(e) => set({ listen: e.target.checked })}
              />
              {hears}
            </label>
          )}
          {others > 0 && (
            <label className="checkbox">
              <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
              Change all {others + 1} regions together
            </label>
          )}
        </div>
      </div>
      <div className="pl-foot">
        <div className="pl-bars" role="group" aria-label="Bars">
          {bars.map((bar, i) => (
            <button
              key={i}
              aria-pressed={chosen.includes(i)}
              aria-label={'Bar ' + bar.number + (bar.kept ? ', your notes' : '')}
              title={
                bar.kept
                  ? 'Your notes. The player leaves this bar alone.'
                  : 'Select this bar. Shift-click for several.'
              }
              data-kept={bar.kept}
              onClick={(e) => {
                if (e.shiftKey && marked.length) {
                  const a = Math.min(marked[0], i),
                    b = Math.max(marked[0], i)
                  choose([
                    marked[0],
                    ...Array.from({ length: b - a + 1 }, (_, k) => a + k).filter((k) => k !== marked[0]),
                  ])
                } else choose(chosen.length === 1 && chosen[0] === i ? [] : [i])
              }}
            >
              <small>
                {bar.number}
                {bar.kept && <Hand size={10} />}
                {bar.section && <em>{bar.section}</em>}
              </small>
              <b>{bar.chord}</b>
            </button>
          ))}
        </div>
        <div className="pl-actions">
          {marked.length ? (
            <>
              <button
                className="secondary"
                onClick={() => editBars(() => ({ take: Math.floor(Math.random() * 1e6) }))}
              >
                <Dices size={15} /> Redo {label}
              </button>
              {marked.some((i) => bars[i].kept) ? (
                <button className="secondary" onClick={() => editBars(() => undefined)}>
                  <Undo2 size={15} /> Give back to player
                </button>
              ) : (
                <button
                  className="secondary"
                  onClick={() => editBars(() => ({}))}
                  title="The player will leave these notes alone"
                >
                  <Hand size={15} /> Keep as is
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className="secondary"
                title="Same style, played again. Bars you edited stay as they are."
                onClick={() => set({ seed: Math.floor(Math.random() * 1e6) })}
              >
                <Dices size={15} /> New take
              </button>
              <button className="secondary" onClick={() => s.openPanel('Piano Roll')}>
                <Pencil size={15} /> Edit notes
              </button>
              <button
                className="secondary"
                title="Stop following the song and keep these exact notes"
                onClick={() => {
                  if (!s.modClip(track, clip, { player: undefined })) return
                  s.openPanel('Piano Roll')
                  s.tell('This is now an ordinary region · Undo to bring the player back')
                }}
              >
                <Music2 size={15} /> Turn into notes
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
