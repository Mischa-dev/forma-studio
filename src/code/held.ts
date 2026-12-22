// Recordings, brush strokes and other long data stay out of the code. The code
// says held('name-1a2b3c') and gets back exactly what the project has.
import { digest } from './ids'
import { isObject } from './merge'
import type { Problem } from './schema'

/** Enough of a long text to tell it from every other one in a project. */
function sample(text: string) {
  if (text.length < 20000) return text
  let out = text.length + ':'
  const step = Math.floor(text.length / 256)
  for (let i = 0; i < 256; i++) out += text.slice(i * step, i * step + 48)
  return out + text.slice(-256)
}
export class Held {
  readonly values = new Map<string, unknown>()
  /** Keep a value aside, and get the token that stands for it. */
  hold(value: unknown, name: string) {
    const o = value as { audio?: unknown }
    const text =
      typeof value === 'string'
        ? value
        : isObject(value) && typeof o.audio === 'string'
          ? sample(o.audio) + JSON.stringify({ ...o, audio: 0 })
          : JSON.stringify(value)
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'data'
    const token = slug + '-' + digest(sample(text)).slice(0, 8)
    this.values.set(token, value)
    return { held: token }
  }
}
export const isHeld = (v: unknown): v is { held: string } =>
  isObject(v) && typeof v.held === 'string' && Object.keys(v).length === 1

/** Put the project's own data back where the code points to it. */
export function release(tree: unknown, held: Held, problems: Problem[]): unknown {
  if (isHeld(tree)) {
    if (held.values.has(tree.held)) return held.values.get(tree.held)
    problems.push({
      where: 'held(' + JSON.stringify(tree.held) + ')',
      message: 'is not in this project any more. Use only held names that this project’s own code shows.',
    })
    return undefined
  }
  if (Array.isArray(tree)) return typeof tree[0] === 'number' ? tree : tree.map((v) => release(v, held, problems))
  if (!isObject(tree)) return tree
  const out: Record<string, unknown> = {}
  for (const k in tree) out[k] = release(tree[k], held, problems)
  return out
}
