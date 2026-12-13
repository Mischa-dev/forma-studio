import { z } from 'zod'
export type Channels = { image?: boolean; audio?: boolean }
export const mediaSchema = z
  .array(
    z.strictObject({
      kind: z.enum(['image', 'audio']),
      label: z.string().max(120),
      data: z
        .string()
        .min(8)
        .max(2400000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
  )
  .max(4)
export type Attachment = z.infer<typeof mediaSchema>[number]
