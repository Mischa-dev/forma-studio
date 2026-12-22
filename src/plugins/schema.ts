import { z } from 'zod'
import type { Track } from '../model'

// A plugin installed on someone's computer. The song keeps which one it is and
// its settings, never the plugin or a path to it. On a computer without it the
// track stays silent and keeps its settings.
export const settingsLimit = 6 * 1024 * 1024
export const pluginSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(120),
  maker: z.string().max(120),
  format: z.string().max(40),
  settings: z
    .string()
    .max(settingsLimit)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/)
    .optional(),
})
export type Plugin = z.infer<typeof pluginSchema>

export const hosted = (t: Track) =>
  t.plugin &&
  t.instrument !== 'audio' &&
  t.instrument !== 'drums' &&
  !t.sampler &&
  !t.orbit &&
  !t.monk &&
  t.program === undefined
    ? t.plugin
    : undefined

export function pluginPatch(t: Track, { id, name, maker, format }: Plugin): Partial<Track> {
  return {
    instrument: ['bass', 'lead', 'pad', 'pluck'].includes(t.instrument) ? t.instrument : 'lead',
    plugin: { id, name: name.trim().slice(0, 120) || 'Plugin', maker: maker.slice(0, 120), format },
    // Let the plugin through untouched, as imported recordings are.
    cutoff: 24000,
    resonance: 0,
    detune: 0,
    drive: 0,
    orbit: undefined,
    monk: undefined,
    macroX: undefined,
    macroY: undefined,
    program: undefined,
    sampler: undefined,
    zones: undefined,
    articulation: undefined,
    mapping: undefined,
    pads: undefined,
    kitName: undefined,
  }
}
