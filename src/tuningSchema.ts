import { z } from 'zod'

const override = z
  .object({
    start: z.number().min(0).max(86400),
    end: z.number().positive().max(86400),
    pitch: z.int().min(0).max(127),
  })
  .refine((note) => note.end > note.start)

export const tuningSchema = z.object({
  enabled: z.boolean(),
  root: z.int().min(0).max(11),
  scale: z.enum(['major', 'minor', 'chromatic']),
  strength: z.number().min(0).max(1),
  speed: z.number().min(0).max(250),
  overrides: z.array(override).max(4096).optional(),
})

export type Tuning = z.infer<typeof tuningSchema>
