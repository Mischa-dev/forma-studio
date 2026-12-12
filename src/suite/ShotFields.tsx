import { priorities, due } from '../board/planner/schema'
import { framings, movements, shotStatus, type Shot } from './model'
import type { InspectorProps } from './Inspector'
import { Select, Group, Num } from './widgets'

export function ShotFields({ i, set, board = false }: { board?: boolean } & InspectorProps) {
  const data = i.shot || {}
  function patch<K extends keyof Shot>(key: K, value: Shot[K]) {
    set({ shot: { ...data, [key]: value } }, 'Edit shot notes', 'shot-' + key)
  }
  return (
    <>
      {board && (
        <Num
          label="Shot duration"
          unit="s"
          min={0.04}
          max={3600}
          step={0.1}
          value={i.duration}
          set={(duration) => set({ duration }, 'Shot duration', 'duration')}
        />
      )}
      <Select
        label="Shot status"
        value={data.status || 'Planned'}
        values={shotStatus}
        set={(v) => patch('status', v)}
      />
      <Select
        label="Framing"
        value={data.framing || 'Unspecified'}
        values={framings}
        set={(v) => patch('framing', v)}
      />
      <Select
        label="Camera move"
        value={data.movement || 'Static'}
        values={movements}
        set={(v) => patch('movement', v)}
      />
      <label className="s-shot-field">
        Direction
        <textarea
          aria-label="Shot direction"
          rows={3}
          placeholder="Action and mood…"
          maxLength={4000}
          value={data.direction || ''}
          onChange={(e) => patch('direction', e.target.value)}
        />
      </label>
      <label className="s-shot-field">
        Dialogue
        <textarea
          aria-label="Shot dialogue"
          rows={2}
          placeholder="A line or lyric…"
          maxLength={2000}
          value={data.dialogue || ''}
          onChange={(e) => patch('dialogue', e.target.value)}
        />
      </label>
    </>
  )
}
export function ShotLog({ i, set }: InspectorProps) {
  return (
    <Group title="Production notes" initial={false}>
      <label className="s-shot-field">
        Due date
        <input
          type="date"
          min="1900-01-01"
          max="9998-12-31"
          aria-label="Shot due date"
          value={i.shot?.due || ''}
          onChange={(e) => {
            const d = e.target.value
            if (!d || due.safeParse(d).success)
              set({ shot: { ...i.shot, due: d || undefined } }, 'Schedule shot', 'shot-date')
          }}
        />
      </label>
      <Select
        label="Priority"
        value={i.shot?.priority || 'Normal'}
        values={priorities}
        set={(priority) => set({ shot: { ...i.shot, priority } }, 'Shot priority')}
      />
      {(
        [
          ['location', 'Location', 120],
          ['owner', 'Assigned to', 100],
          ['lens', 'Lens', 60],
          ['take', 'Chosen take', 140],
        ] as const
      ).map(([k, label, length]) => (
        <label className="s-shot-field" key={k}>
          {label}
          <input
            aria-label={label}
            value={i.shot?.[k] || ''}
            onChange={(e) =>
              set({ shot: { ...i.shot, [k]: e.target.value } }, 'Production notes', 'shot-' + k)
            }
            maxLength={length}
          />
        </label>
      ))}
    </Group>
  )
}
