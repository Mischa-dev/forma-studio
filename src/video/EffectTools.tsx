import { X } from 'lucide-react'
import { type ClipEffect, type Item, clipEffects } from '../suite/model'
import { Group, Help, IconButton, Slider } from '../suite/widgets'
import type { DeskProps } from './TimelineView'
import { effectNames } from './effects'

export function EffectTools({ desk, i }: { i: Item } & DeskProps) {
  const list = i.effects || []
  const set = (effects: Item['effects'], label = 'Effects', key = '') =>
    desk.s.patch(i.id, { effects: effects?.length ? effects : undefined }, label, key && i.id + key)
  const toggle = (type: ClipEffect) =>
    list.some((e) => e.type === type)
      ? set(
          list.filter((e) => e.type !== type),
          'Remove effect',
        )
      : set([...list, { type, amount: 0.5 }], 'Effect · ' + effectNames[type][0])
  return (
    <Group title="Effects" initial={list.length > 0}>
      <div className="vx-effects">
        {clipEffects.map((type) => (
          <button
            key={type}
            className="s-chip"
            title={effectNames[type][1]}
            aria-pressed={list.some((e) => e.type === type)}
            onClick={() => toggle(type)}
          >
            {effectNames[type][0]}
          </button>
        ))}
      </div>
      {list.map((e) => (
        <div key={e.type} className="vx-effect">
          <Slider
            label={effectNames[e.type][0] + ' amount'}
            unit="%"
            min={0}
            max={100}
            reset={50}
            value={e.amount * 100}
            set={(n) =>
              set(
                list.map((q) => (q === e ? { ...e, amount: n / 100 } : q)),
                'Effect amount',
                e.type,
              )
            }
          />
          <IconButton
            icon={X}
            size={13}
            label={'Remove ' + effectNames[e.type][0]}
            run={() => toggle(e.type)}
          />
        </div>
      ))}
      <Help>
        {i.type === 'adjust'
          ? 'These change every clip under this adjustment.'
          : 'Add an adjustment clip to use effects on everything below it.'}
      </Help>
    </Group>
  )
}
