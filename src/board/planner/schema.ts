import { z } from 'zod'

export const stages = ['To do', 'In progress', 'Review', 'Done'] as const
export type Stage = (typeof stages)[number]
export const priorities = ['Normal', 'High', 'Low'] as const
export const priority = z.enum(priorities)
export const due = z.iso.date().refine((v) => v >= '1900-01-01' && v <= '9998-12-31')
export const jobSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  name: z
    .string()
    .max(32000)
    .refine((s) => !s.includes('\n')),
  stage: z.enum(stages),
  priority: priority.optional(),
  due: due.optional(),
  owner: z.string().max(100).optional(),
  notes: z.string().max(4000).optional(),
})
export type Job = z.infer<typeof jobSchema>
export const jobList = z
  .array(jobSchema)
  .max(1000)
  .refine(
    (a) =>
      a.reduce((n, j) => n + j.name.length + 1, -1) <= 32000 && a.length === new Set(a.map((j) => j.id)).size,
  )
