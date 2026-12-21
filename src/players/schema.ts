import { z } from 'zod'
import { maxBarEdits, roles } from './model'

const unit = z.number().min(0).max(1)
export const playerSchema = z.object({
  role: z.enum(roles),
  style: z.string().max(32),
  groove: z.int().min(0).max(3),
  energy: unit,
  busy: unit,
  fills: unit,
  swing: unit,
  feel: z.number().min(-1).max(1),
  human: unit,
  color: unit,
  sections: z.boolean(),
  listen: z.boolean(),
  seed: z.int().min(0).max(1e9),
  edits: z
    .array(
      z.object({
        at: z.number().min(-32768).max(32768),
        length: z.number().positive().max(32768),
        take: z.int().min(0).max(1e6).optional(),
      }),
    )
    .max(maxBarEdits)
    .optional(),
})
