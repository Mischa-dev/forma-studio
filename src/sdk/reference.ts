import { z } from 'zod'
import { scoreAction, scoreOperations } from './score'
import { action } from '../suite/assist/protocol'

const entries = new Map<string, z.ZodType>([['score', scoreAction]])
for (const op of action.options) entries.set(op.shape.op.value, op)
for (const { name, schema: op } of scoreOperations) {
  if (!name || entries.has('score.' + name)) throw Error('Ambiguous score operation.')
  entries.set('score.' + name, op)
}
export function reference(operation?: string, query = '') {
  if (!operation) {
    const terms = query.toLowerCase().split(/\s+/)
    return {
      operations: [...entries.keys()].filter((name) =>
        terms.every((term) => name.toLowerCase().includes(term)),
      ),
    }
  }
  const schema = entries.get(operation)
  if (!schema) throw Error('Unknown draft operation. List operations first.')
  return z.toJSONSchema(schema, { io: 'input', reused: 'ref' })
}
