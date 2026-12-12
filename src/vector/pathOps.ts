import type { Kit } from 'pathkit-wasm'
import type { Item } from '../suite/model'
import { pathD } from './curves'
import { globalCurves } from './shapes'
import { parseD } from './svgPaths'

export const operations = {
  Union: 'UNION',
  Subtract: 'DIFFERENCE',
  Intersect: 'INTERSECT',
  Exclude: 'XOR',
} as const
export type PathOp = keyof typeof operations | 'Outline' | 'Simplify'
export type PathTask = { op: PathOp; rows: Item[] }

export function operate(kit: Kit, { op, rows }: PathTask) {
  const read = (i: Item) => {
    const path = kit.FromSVGString(pathD(globalCurves(i)))
    if (!path) throw Error('Could not convert ' + i.name + ' to a path.')
    path.setFillType(i.rule === 'evenodd' ? kit.FillType.EVENODD : kit.FillType.WINDING)
    return path
  }
  const i = rows[0],
    shape = read(i)
  try {
    if (op === 'Outline') {
      if (i.dash?.some((n) => n > 0)) {
        if (i.dash.length > 2) throw Error('Outlining supports a single dash and gap.')
        if (
          !shape.dash(i.dash[0] * i.scale, (i.dash[1] ?? i.dash[0]) * i.scale, (i.dashOffset || 0) * i.scale)
        )
          throw Error('Choose a longer dash.')
      }
      if (
        !shape.stroke({
          width: (i.outline || 3) * i.scale,
          cap: kit.StrokeCap[(i.cap || 'round').toUpperCase()],
          join: kit.StrokeJoin[(i.join || 'round').toUpperCase()],
          miter_limit: 4,
        })
      )
        throw Error('Unable to outline this line.')
    } else if (op === 'Simplify') {
      if (!shape.simplify()) throw Error('Unable to simplify this path.')
    } else
      for (const other of rows.slice(1)) {
        const path = read(other)
        try {
          if (!shape.op(path, kit.PathOp[operations[op]]))
            throw Error('Try a different combination of shapes.')
        } finally {
          path.delete()
        }
      }
    const text = shape.toSVGString()
    if (!text) throw Error('The shapes have no filled area after this operation.')
    return { contours: parseD(text), rule: shape.getFillTypeString() }
  } finally {
    shape.delete()
  }
}
