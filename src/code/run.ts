// Runs code that a person or an AI wrote, in its own small JavaScript engine.
// It has no page, network, files or clock: it can only hand back plain data.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import { qualities } from '../chords'
import { playerSchema } from '../players/schema'
import type { Workspace } from '../suite/model'
import { prelude } from './prelude'

export type KnobValue = number | string | boolean
export type Knobs = Record<string, KnobValue>
export type Knob =
  | { name: string; type: 'number'; value: number; initial: number; min: number; max: number; step: number }
  | { name: string; type: 'choice'; value: string; initial: string; options: string[] }
  | { name: string; type: 'toggle'; value: boolean; initial: boolean }
  | { name: string; type: 'color'; value: string; initial: string }
export type Tree = Record<string, unknown>
export type Output = { tree: Tree; blobs: Uint8Array[]; logs: string[]; knobs: Knob[] }
export type Input = { kind: Workspace; source: string; knobs?: Knobs; seed?: string }

/** What went wrong in the code, and on which line. */
export class CodeError extends Error {
  constructor(
    message: string,
    readonly line?: number,
    readonly column?: number,
  ) {
    super(message)
  }
}
export const sourceLimit = 400_000
const seconds = 12
const memory = 512 * 1024 * 1024
const outputLimit = 48_000_000
const blobLimit = 128_000_000

let engine: Promise<QuickJSWASMModule> | undefined
const file = 'code.js'
const chordTable = JSON.stringify(qualities)
const playerFields = JSON.stringify(Object.keys(playerSchema.shape))

function explain(raw: unknown): CodeError {
  const e = (raw && typeof raw === 'object' ? raw : { message: String(raw) }) as {
    name?: string
    message?: string
    stack?: string
  }
  const at = new RegExp(file.replace('.', '\\.') + ':(\\d+)(?::(\\d+))?').exec(e.stack || '')
  const line = at ? Number(at[1]) : undefined
  let message = e.message || 'The code stopped.'
  if (message === 'interrupted') message = 'This ran for more than ' + seconds + ' seconds, so it was stopped. Look for a loop that never ends, or draw fewer pixels or samples.'
  else if (/out of memory/i.test(message)) message = 'This needed too much memory. Make fewer or smaller things.'
  else if (/stack overflow|Maximum call stack/i.test(message)) message = 'A function keeps calling itself without stopping.'
  else if (e.name === 'SyntaxError') message = 'This isn’t valid JavaScript: ' + message
  return new CodeError(message, line, at?.[2] ? Number(at[2]) : undefined)
}

export async function run({ kind, source, knobs = {}, seed = 'forma' }: Input): Promise<Output> {
  if (source.length > sourceLimit) throw new CodeError('Keep the code under 400,000 characters.')
  engine ??= newQuickJSWASMModuleFromVariant(variant)
  const runtime = (await engine).newRuntime()
  const context = runtime.newContext()
  const blobs: Uint8Array[] = []
  let bytes = 0
  try {
    runtime.setMemoryLimit(memory)
    runtime.setMaxStackSize(1024 * 1024)
    const stop = Date.now() + seconds * 1000
    runtime.setInterruptHandler(() => Date.now() > stop)
    context
      .newFunction('keep', (buffer) => {
        const data = context.getArrayBuffer(buffer)
        try {
          bytes += data.value.byteLength
          if (bytes > blobLimit) throw Error('This makes too much sound or picture data.')
          return context.newNumber(blobs.push(data.value.slice()) - 1)
        } finally {
          data.dispose()
        }
      })
      .consume((fn) => context.setProp(context.global, '__keep', fn))
    const evaluate = (code: string, name: string) => {
      const result = context.evalCode(code, name)
      if (result.error) {
        const raw = context.dump(result.error)
        result.error.dispose()
        throw explain(raw)
      }
      const value = context.dump(result.value)
      result.value.dispose()
      return value
    }
    // Functions keep the placeholders from being read as replacement patterns.
    evaluate(
      prelude
        .replace('CHORDS', () => chordTable)
        .replace('PLAYER', () => playerFields)
        .replace(/KIND, SAVED, SEED/, () => [kind, knobs, seed].map((v) => JSON.stringify(v)).join(', ')),
      'forma.js',
    )
    // Tucked away under a symbol, so that no name in the person's code can replace it.
    evaluate('"use strict";{const f=__finish;delete globalThis.__finish;globalThis[Symbol.for("forma")]=f}', 'forma.js')
    evaluate(source, file)
    const text = evaluate('globalThis[Symbol.for("forma")]()', 'forma.js')
    if (typeof text !== 'string' || text.length > outputLimit)
      throw new CodeError('This makes too much for one project. Make fewer things.')
    return { ...JSON.parse(text), blobs }
  } finally {
    // An engine that ran out of memory can refuse to close. The next run starts a fresh one.
    try {
      context.dispose()
      runtime.dispose()
    } catch {
      engine = undefined
    }
  }
}
