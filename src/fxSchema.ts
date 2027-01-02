import { z } from 'zod'
import { fxCatalog, fxTypes } from './fx'

// Require a complete parameter set for every insert. A changed, missing or
// unknown parameter should never become NaN in an AudioParam schedule.
export const fxSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
    type: z.enum(fxTypes),
    bypass: z.boolean(),
    mix: z.number().min(0).max(1),
    params: z.record(z.string(), z.number()),
    exact: z.literal(true).optional(),
  })
  .refine((fx) => {
    const definitions = fxCatalog[fx.type].params
    return (
      Object.keys(fx.params).length === Object.keys(definitions).length &&
      Object.entries(definitions).every(([key, def]) => {
        const value = fx.params[key]
        return value >= def.min && value <= def.max && (!def.integer || Number.isInteger(value))
      })
    )
  }, 'Invalid effect parameter')
