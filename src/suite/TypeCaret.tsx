import { useMemo } from 'react'
import { type Item } from './model'
import { type View } from './geometry'
import { caretAt, marked, rows, typesInPlace } from './typing'

export type Typing = { id: string; from: number; to: number; back?: boolean }
/** The caret and the picked letters, drawn over the picture while the text field has the keyboard. */
export function TypeCaret({ i, at, view }: { i: Item; at: Typing; view: View }) {
  const shown = typesInPlace(i)
  const list = useMemo(() => (shown ? rows(i) : []), [i, shown])
  const caret = caretAt(list, at.back ? at.from : at.to)
  if (!caret) return null
  const flip = (on?: boolean) => i.scale * view.zoom * (on ? -1 : 1)
  return (
    <div
      aria-hidden
      className="s-typing"
      style={{
        width: i.w,
        height: i.h,
        transform: `translate(${view.x + i.x * view.zoom}px,${view.y + i.y * view.zoom}px) rotate(${i.rotation}deg) scale(${flip(i.flipX)},${flip(i.flipY)}) translate(-50%,-50%)`,
      }}
    >
      {marked(list, at.from, at.to).map((b, k) => (
        <span key={k} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
      ))}
      {at.from === at.to && (
        // A new key starts the blink again, so the caret is always visible while typing.
        <i key={at.to + ':' + i.text} style={{ left: caret.x, top: caret.y, height: caret.h, width: 2 / (i.scale * view.zoom) }} />
      )}
    </div>
  )
}
