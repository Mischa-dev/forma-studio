import { useState } from 'react'
import {
  Camera,
  Clapperboard,
  Copy,
  Scissors,
  Space,
  Scan,
  LocateFixed,
  SplitSquareVertical,
  PanelsTopLeft,
} from 'lucide-react'
import { Help, Modal, Tabs, Slider, type Command } from '../suite/widgets'
import { timecode, clamp } from '../suite/model'
import { end, frame, active, unlocked } from './timeline'
import type { Desk } from './Desk'
import type { RangeEdit } from './edits'

const descriptions: Record<RangeEdit, string> = {
  Lift: 'Remove the section and leave the empty space.',
  Extract: 'Cut this section and close the gap. Markers follow.',
  Repeat: 'Insert a second copy with its markers after this section.',
  Keep: 'Trim everything outside this section and start it at zero.',
}
export function editCommands(desk: Desk): Command[] {
  const { player: p } = desk
  return [
    {
      name: 'Edit range…',
      keys: 'Shift R',
      icon: Scan,
      disabled: !p.duration,
      run: () => {
        p.pause()
        desk.set({ sheet: 'range' })
      },
    },
    {
      name: 'Transcript cut',
      icon: Scissors,
      run: () => {
        p.pause()
        desk.set({ sheet: 'Transcript cut' })
      },
    },
    {
      name: 'Multicam',
      icon: Camera,
      run: () => {
        p.pause()
        desk.set({ sheet: 'Multicam' })
      },
    },
    {
      name: 'Nested sequences',
      icon: Clapperboard,
      run: () => {
        p.pause()
        desk.set({ sheet: 'Nested sequences' })
      },
    },
    {
      name: 'Mark selected clips',
      keys: 'X',
      icon: LocateFixed,
      run: desk.markSelected,
      disabled: !desk.w.selected.length,
    },
    { name: 'Set in', keys: 'I', run: p.markIn },
    { name: 'Set out', keys: 'O', run: p.markOut },
    { name: 'Clear in and out', keys: 'Alt X', run: p.clear },
    { name: 'Lift range', run: () => desk.rangeEdit('Lift'), icon: Space },
    { name: 'Extract range', run: () => desk.rangeEdit('Extract'), icon: Scissors },
    { name: 'Repeat range', run: () => desk.rangeEdit('Repeat'), icon: Copy },
    { name: 'Split all at playhead', run: () => desk.razor([]), keys: 'Shift S', icon: SplitSquareVertical },
    {
      name: 'Freeze frame…',
      keys: 'F',
      icon: Camera,
      run: () => {
        p.pause()
        const i = desk.i
        if (!i || i.type !== 'video' || !unlocked(desk.d, i) || !active(i, desk.time))
          return desk.s.tell('Select an unlocked video clip at the playhead.')
        desk.set({ sheet: 'freeze' })
      },
    },
    {
      name: 'Cut to beat…',
      icon: Clapperboard,
      run: () => {
        p.pause()
        desk.set({ sheet: 'beat' })
      },
    },
    { name: 'New adjustment clip', icon: PanelsTopLeft, run: () => desk.addAdjustment() },
    { name: 'Detach audio', run: desk.detach, disabled: desk.i?.type !== 'video' },
  ]
}
export function RangePanel({ desk }: { desk: Desk }) {
  const { player: p, d } = desk,
    fps = d.fps,
    total = p.duration,
    min = 1 / fps
  const [a, setA] = useState(p.range[0]),
    [b, setB] = useState(p.range[1])
  const close = () => desk.set({ sheet: undefined })
  const place = (a: number, b: number) => {
    setA(a)
    setB(b)
  }
  const apply = (op?: RangeEdit) => {
    p.set({ from: a, to: b })
    close()
    if (op) desk.rangeEdit(op)
    else p.seek(a, true)
  }
  const locked = d.lanes.filter((l) => l.locked)
  return (
    <Modal title="Edit range" subtitle="Sequence" close={close} width={496}>
      <div className="ve-time">
        {timecode(a, fps)}
        <i /> {timecode(b, fps)} <span>{timecode(b - a, fps)}</span>
      </div>
      <div className="ve-range">
        <div style={{ left: (100 * a) / total + '%', width: (100 * (b - a)) / total + '%' }} />
        {d.markers.map((m) => (
          <i key={m.id} style={{ left: (m.at / total) * 100 + '%', background: m.color }} />
        ))}
      </div>
      <div className="s-grid2">
        <Slider
          label="In"
          max={Math.max(0, b - min)}
          unit="s"
          value={a}
          step={0.001}
          set={(n) => setA(clamp(frame(n, fps), 0, b - min))}
        />
        <Slider
          label="Out"
          min={Math.min(total, a + min)}
          max={total}
          reset={total}
          unit="s"
          step={0.001}
          value={b}
          set={(n) => setB(clamp(frame(n, fps), a + min, total))}
        />
        <button
          className="s-chip"
          disabled={!desk.w.selected.length}
          onClick={() =>
            place(Math.min(...desk.w.selected.map((i) => i.start)), Math.max(...desk.w.selected.map(end)))
          }
        >
          Use selected clips
        </button>
        <button className="s-chip" onClick={() => place(0, total)}>
          Full sequence
        </button>
      </div>
      <button className="s-action" onClick={() => apply()}>
        Set in and out
      </button>
      <Help>
        Edits affect every unlocked track.{' '}
        {locked.length
          ? 'These tracks stay fixed — ' + locked.map((l) => l.name).join(', ') + '.'
          : 'Lock a track to keep its timing.'}
      </Help>
      <div className="s-grid2">
        {(['Lift', 'Extract', 'Repeat', 'Keep'] as const).map((op) => (
          <button key={op} aria-label={op + ' selection'} className="ve-edit" onClick={() => apply(op)}>
            <b>{op}</b>
            <span>{descriptions[op]}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
export function FreezePanel({ desk }: { desk: Desk }) {
  const close = () => desk.set({ sheet: undefined })
  const i = desk.i
  const [mode, set] = useState('Replace'),
    [seconds, duration] = useState(2)
  if (!i)
    return (
      <Modal title="Freeze frame" close={close}>
        <Help>This clip is no longer selected.</Help>
      </Modal>
    )
  const insert = mode === 'Insert',
    min = 1 / desk.d.fps
  const max = insert ? 300 : Math.max(min, end(i) - desk.time)
  const n = clamp(seconds, min, max)
  return (
    <Modal title="Freeze frame" subtitle={timecode(desk.time, desk.d.fps)} close={close} width={400}>
      <Tabs value={mode} set={set} options={['Replace', 'Insert']} />
      <Slider
        label="Hold length"
        value={n}
        set={duration}
        step={0.01}
        min={min}
        max={max}
        reset={Math.min(2, max)}
        unit="s"
      />
      <Help>
        {insert
          ? 'Push all unlocked tracks and markers later. The original clip continues after the freeze.'
          : 'Replace the next part of this clip with a still. Detach its audio first if you want continuous sound.'}
      </Help>
      <Help>
        The full-resolution still is also added to the media bin. You can adjust its color and framing.
      </Help>
      <button
        className="s-action"
        onClick={() => {
          close()
          void desk.hold(n, insert)
        }}
      >
        <Camera size={15} /> Freeze frame
      </button>
    </Modal>
  )
}
