import { useRef, useLayoutEffect } from 'react'
import { Check, Scissors, X } from 'lucide-react'
import { type Box, type View, area } from '../suite/geometry'
import { type Doc, clamp, type Point } from '../suite/model'
import { type StagePoint, type Gesture } from '../suite/Stage'
import { type Ctx } from '../suite/render'
import { IconButton, Select } from '../suite/widgets'

export const ratios = {
  Free: 0,
  '1:1': 1,
  '4:5': 0.8,
  '3:2': 1.5,
  '2:3': 2 / 3,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '4:3': 4 / 3,
}
export type Ratio = keyof typeof ratios
export function startCrop(doc: Doc, ratio: Ratio = 'Free') {
  const factor = ratios[ratio] || doc.width / doc.height
  const w = Math.min(doc.width, doc.height * factor),
    h = w / factor
  return { x: (doc.width - w) / 2, y: (doc.height - h) / 2, w, h }
}
function grips(b: Box) {
  return [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ].map(([u, v]) => ({ x: b.x + u * b.w, y: b.y + v * b.h, u, v }))
}
export function cropOverlay(c: Ctx, v: View, b: Box, d: Doc) {
  const z = v.zoom
  c.save()
  c.fillStyle = '#0009'
  c.beginPath()
  c.rect(0, 0, d.width, d.height)
  c.rect(b.x, b.y, b.w, b.h)
  c.fill('evenodd')
  c.strokeStyle = 'white'
  c.lineWidth = 1.25 / z
  c.strokeRect(b.x, b.y, b.w, b.h)
  c.beginPath()
  c.strokeStyle = '#fff8'
  c.lineWidth = 1 / z
  for (const t of [1 / 3, 2 / 3]) {
    c.moveTo(b.x + b.w * t, b.y)
    c.lineTo(b.x + b.w * t, b.y + b.h)
    c.moveTo(b.x, b.y + b.h * t)
    c.lineTo(b.x + b.w, b.y + b.h * t)
  }
  c.stroke()
  for (const p of grips(b)) {
    c.fillStyle = '#fff'
    c.shadowColor = '#0009'
    c.shadowBlur = 3 / z
    c.fillRect(p.x - 4 / z, p.y - 4 / z, 8 / z, 8 / z)
  }
  c.restore()
}
export function changeCrop(p: StagePoint, d: Doc, b: Box, update: (v: Box) => void, ratio: Ratio): Gesture {
  const handle = grips(b).find((a) => Math.hypot(a.x - p.x, a.y - p.y) * p.z < 14)
  const inside = p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h
  const pin = (q: Point) => ({ x: clamp(q.x, 0, d.width), y: clamp(q.y, 0, d.height) })
  const origin = handle ? { x: b.x + b.w * (1 - handle.u), y: b.y + b.h * (1 - handle.v) } : pin(p)
  return {
    move: (q) => {
      if (inside && !handle) {
        update({
          ...b,
          x: clamp(b.x + q.x - p.x, 0, d.width - b.w),
          y: clamp(b.y + q.y - p.y, 0, d.height - b.h),
        })
        return
      }
      const xy = pin(q)
      const k = ratios[ratio] || (q.event.shiftKey ? 1 : 0)
      const next = area(origin, xy)
      if (handle?.u === 0.5) {
        next.w = b.w
        next.x = b.x
      }
      if (handle?.v === 0.5) {
        next.h = b.h
        next.y = b.y
      }
      if (k) {
        const w = Math.min(handle?.u === 0.5 ? next.h * k : next.w, d.width, d.height * k)
        next.w = w
        next.h = w / k
        next.x = clamp(origin.x - (handle?.u === 0.5 ? w / 2 : xy.x < origin.x ? w : 0), 0, d.width - w)
        next.y = clamp(
          origin.y - (handle?.v === 0.5 ? w / 2 / k : xy.y < origin.y ? w / k : 0),
          0,
          d.height - w / k,
        )
      }
      if (next.w >= 1 && next.h >= 1) update(next)
    },
  }
}
export function CropOptions({
  value,
  set,
  box,
  trim,
  preview,
  apply,
  exit,
}: {
  value: Ratio
  set: (k: Ratio) => void
  box: Box
  trim: () => void
  preview: boolean
  apply: () => void
  exit: () => void
}) {
  const confirm = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (preview) confirm.current?.focus()
  }, [preview])
  return (
    <>
      <IconButton cls="s-trim" label="Trim transparent edges" icon={Scissors} run={trim}>
        Trim
      </IconButton>
      <small>
        {Math.round(box.w)} × {Math.round(box.h)}
      </small>
      <IconButton label="Cancel crop" icon={X} run={exit} />
      <button ref={confirm} className="s-action" onClick={apply}>
        <Check size={15} /> Crop
      </button>
      <Select label="Ratio" value={value} values={Object.keys(ratios) as Ratio[]} set={set} />
    </>
  )
}
