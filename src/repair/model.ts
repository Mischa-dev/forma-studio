import { z } from 'zod'
export const processes = [
  'Gain',
  'Denoise',
  'Heal',
  'De-click',
  'De-hum',
  'De-ess',
  'Rumble',
  'Normalize',
  'DC offset',
  'Fade in',
  'Fade out',
  'Invert',
  'Tonal',
  'Transients',
] as const
export const channels = ['Stereo', 'Left', 'Right', 'Mid', 'Side'] as const
export type Channel = (typeof channels)[number]
export type Process = (typeof processes)[number]
export type Region = { from: number; to: number; low: number; high: number }
export type Repair = Region & {
  id: string
  kind: Process
  channel: Channel
  amount: number
  sensitivity: number
  edge: number
  disabled?: boolean
  profile?: [number, number]
}
const seconds = z.number().min(0).max(86400)
const hz = z.number().min(0).max(192000)
export const stepSchema = z
  .object({
    id: z.string().min(1).max(64),
    kind: z.enum(processes),
    channel: z.enum(channels),
    from: seconds,
    to: seconds,
    low: hz,
    high: hz,
    amount: z.number().min(-96).max(100),
    sensitivity: z.number().min(-120).max(120),
    edge: z.number().min(0).max(1000),
    disabled: z.boolean().optional(),
    profile: z.tuple([seconds, seconds]).optional(),
  })
  .refine((r) => r.to > r.from && r.high > r.low && (!r.profile || r.profile[1] > r.profile[0]))
export const repairs = z
  .array(stepSchema)
  .max(32)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length)
export const isBand = (kind: Process) => ['Gain', 'Denoise', 'Heal', 'De-ess'].includes(kind)
export const activeRepairs = (spec?: Repair[]) => spec?.some((s) => !s.disabled) ?? false
export function keyOf(spec?: Repair[]) {
  if (!activeRepairs(spec)) return ''
  return JSON.stringify(
    spec!
      .filter((r) => !r.disabled)
      .map(({ id, disabled, ...rest }) => [
        rest.kind,
        rest.channel,
        rest.from,
        rest.to,
        rest.low,
        rest.high,
        rest.amount,
        rest.sensitivity,
        rest.edge,
        rest.profile,
      ]),
  )
}
