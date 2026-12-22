import { type Fx } from './fx'
import { fxSchema } from './fxSchema'

/** An effect chain saved on this device. */
export type Chain = { id: string; name: string; list: Fx[] }
export const chainKey = 'forma:insert-presets'
export function savedChains() {
  try {
    const data = JSON.parse(localStorage.getItem(chainKey) || '[]') as Chain[]
    return data.filter(
      (d) =>
        typeof d.name === 'string' &&
        typeof d.id === 'string' &&
        Array.isArray(d.list) &&
        d.list.length > 0 &&
        d.list.length <= 16 &&
        d.list.every((f) => fxSchema.safeParse(f).success),
    )
  } catch {
    return []
  }
}
