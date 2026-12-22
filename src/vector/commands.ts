import { type Item, type Contour, itemSchema } from '../suite/model'
import type { Workbench } from '../suite/workbench'
import { editable, isVector, globalCurves, makeVector, gradient, curvesOf, splitPaths } from './shapes'
import type { PathOp, PathTask } from './pathOps'
export type Operation = PathOp | 'Compound' | 'Separate'
type Result = { contours: Contour[]; rule: 'evenodd' | 'nonzero' }
function compute(task: PathTask) {
  return new Promise<Result>((resolve, reject) => {
    const worker = new Worker(new URL('./ops.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => fail('This combination is too complex. Simplify the shapes first.'), 45000)
    function stop() {
      clearTimeout(timer)
      worker.terminate()
    }
    function fail(message: string) {
      stop()
      reject(Error(message))
    }
    worker.onmessage = ({ data }) => {
      stop()
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror = () => fail('Could not load the path engine.')
    worker.postMessage(task)
  })
}
const canUse = (i: Item) => isVector(i) && editable(i) && !i.warp && !i.maskSource && !i.strokes?.length
export function canCombine(rows: Item[]) {
  return rows.length > 1 && rows.every((i) => canUse(i) && curvesOf(i).every((c) => c.closed))
}
export const canOutline = (i?: Item) =>
  !!i && canUse(i) && !!(i.outline || i.shape === 'line' || i.shape === 'arrow')
export const canSeparate = (i?: Item) => !!i && canUse(i) && curvesOf(i).length > 1
export async function combine(w: Workbench, op: Operation) {
  const { s } = w,
    rows = w.selected,
    first = rows[0]
  if (!first || !rows.every(canUse)) throw Error('Select unlocked shapes or paths without masks or warps.')
  const single = ['Outline', 'Separate', 'Simplify'].includes(op)
  if (!single && !canCombine(rows)) throw Error('Select multiple closed shapes or paths.')
  if (single && rows.length !== 1) throw Error('Select one shape or path.')
  if (
    rows.length > 96 ||
    rows.reduce((v, i) => v + curvesOf(i).reduce((n, c) => n + c.nodes.length, 0), 0) > 12000
  )
    throw Error('Select up to 96 shapes and 12,000 anchors.')
  const result: Item[] = []
  if (op === 'Separate') result.push(...splitPaths(first))
  else {
    const paths =
      op === 'Compound'
        ? { contours: rows.flatMap(globalCurves), rule: 'evenodd' as const }
        : await compute({ rows, op })
    const common: Partial<Item> = {
      id: first.id,
      rule: paths.rule,
      fill: true,
      group: first.group,
      groupName: first.groupName,
      nest: first.nest,
      blend: first.blend,
      opacity: first.opacity,
      grade: first.grade,
      shadow: first.shadow,
      shadowColor: first.shadowColor,
      shadowOpacity: first.shadowOpacity,
      shadowX: first.shadowX,
      shadowY: first.shadowY,
      effects: first.effects,
    }
    const style: Partial<Item> =
      op === 'Outline'
        ? { ink: first.strokeInk, color: first.strokeColor || first.color, fillAlpha: first.strokeAlpha }
        : {
            color: first.color,
            ink: first.ink || (first.shape === 'gradient' ? gradient(first) : undefined),
            fillAlpha: first.fillAlpha,
            outline: (first.outline || 0) * first.scale,
            strokeColor: first.strokeColor,
            strokeInk: first.strokeInk,
            strokeAlpha: first.strokeAlpha,
            join: first.join,
            cap: first.cap,
            dash: first.dash,
          }
    result.push(makeVector(paths.contours, op + ' · ' + first.name.slice(0, 224), { ...common, ...style }))
  }
  if (w.d.items.length - rows.length + result.length > 3000) throw Error('This would exceed 3,000 layers.')
  if (!result.length || !result.every((i) => itemSchema.safeParse(i).success))
    throw Error('This result exceeds the path editor limits. Try a simpler shape.')
  const ids = new Set(rows.map((i) => i.id))
  const live = w.d.items.filter((i) => ids.has(i.id))
  if (JSON.stringify(live) !== JSON.stringify(rows))
    throw Error('The shapes changed. Please try the operation again.')
  s.update(
    { items: w.d.items.flatMap((i) => (i.id === first.id ? result : ids.has(i.id) ? [] : [i])) },
    op + ' paths',
  )
  s.select(result.map((i) => i.id))
}
