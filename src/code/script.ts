import { z } from 'zod'

/** Code that made part of a project, kept with it so that it can be changed and run again. */
export const scriptSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: z.string().min(1).max(120),
  source: z.string().max(200_000),
  /** Where the sliders that the code asked for were left. */
  knobs: z.record(z.string().max(120), z.union([z.number(), z.string().max(400), z.boolean()])).optional(),
  /** Rows that kept an older id than the one this code gives them, because they were renamed. */
  ids: z.record(z.string().max(128), z.string().max(128)).optional(),
})
export type Script = z.infer<typeof scriptSchema>
export const maxScripts = 12
export const scripts = z
  .array(scriptSchema)
  .max(maxScripts)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length)
