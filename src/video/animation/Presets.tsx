import type { Channel, Keyframe } from '../../suite/model'
import { curveOf } from './curves'
import { preset, presets, type Preset } from './keys'

const left: Keyframe = { id: 'a', values: { x: 0 }, at: 0, ease: 'linear' }
const right: Keyframe = { id: 'b', values: { x: 1 }, at: 1, ease: 'linear' }
function icon(s: Preset) {
  const q = preset('x', left, right, s)
  const line =
    q.mode === 'hold'
      ? 'M3 24H49V4'
      : q.mode === 'linear'
        ? 'M3 24L49 4'
        : q.mode === 'in'
          ? 'M3 24 Q26 24 49 4'
          : q.mode === 'out'
            ? 'M3 24Q26 4 49 4'
            : q.mode === 'bezier'
              ? 'M3 24 C' +
                (3 + 46 * q.a[0]) +
                ' ' +
                (24 - 20 * q.a[1]) +
                ' ' +
                (3 + 46 * q.b[0]) +
                ' ' +
                (4 - 20 * q.b[1]) +
                ' 49 4'
              : 'M3 24C18 24 34 4 49 4'
  return (
    <svg width={48} height={28} viewBox="0 -2 52 32" aria-hidden="true">
      <path d="M3 4V24H49" fill="none" stroke="currentColor" opacity=".2" />
      <path d={line} fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={1.75} />
    </svg>
  )
}
export function Presets({
  a,
  b,
  ch,
  set,
  all,
}: {
  a?: Keyframe
  b?: Keyframe
  ch: Channel
  set: (name: Preset) => void
  all: boolean
}) {
  const q = a && curveOf(a, ch)
  return (
    <div className="mg-presets">
      {presets.map((name) => (
        <button
          key={name}
          aria-label={name + ' easing'}
          title={all ? 'Set every ' + ch + ' segment to ' + name : 'Set selected segment to ' + name}
          aria-pressed={!all && !!a && !!b && JSON.stringify(q) === JSON.stringify(preset(ch, a, b, name))}
          disabled={!a || !b}
          onClick={() => set(name)}
        >
          {icon(name)}
          {name}
        </button>
      ))}
    </div>
  )
}
