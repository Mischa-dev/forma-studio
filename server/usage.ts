import type { DatabaseSync } from 'node:sqlite'
export type Usage = {
  day: string
  limit: number
  remaining: number
  input?: number
  output?: number
  estimateUSD?: number
}
const fallback = new Map<string, { day: string; count: number }>()
const today = () => new Date().toISOString().slice(0, 10)
function limit() {
  const n = Number(process.env.FORMA_DAILY_LIMIT || 30)
  return Number.isSafeInteger(n) && n >= 0 ? n : 0
}
export function usageTables(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS assistant_usage(owner TEXT PRIMARY KEY,day TEXT NOT NULL,used INTEGER NOT NULL)',
  )
}
export function remaining(user: string, db?: DatabaseSync, day = today()): Usage {
  const max = limit()
  const r = fallback.get(user)
  const used = db
    ? Number(db.prepare('SELECT used FROM assistant_usage WHERE owner=? AND day=?').get(user, day)?.used || 0)
    : r?.day === day
      ? r.count
      : 0
  return { day, limit: max, remaining: Math.max(0, max - used) }
}
// Reserve at send time, before the upstream fetch. A cancellation, timeout
// or invalid model response may still incur charges, so it counts once.
// A request the provider turns down costs nothing: release gives it back.
export function reserve(user: string, db?: DatabaseSync, day = today()): Usage | undefined {
  const max = limit()
  if (!max) return
  if (db) {
    const row = db
      .prepare(
        `INSERT INTO assistant_usage(owner,day,used) VALUES(?,?,1)
 ON CONFLICT(owner) DO UPDATE SET day=excluded.day,used=CASE WHEN day=excluded.day THEN used+1 ELSE 1 END
 WHERE day!=excluded.day OR used<? RETURNING used`,
      )
      .get(user, day, max)
    if (!row) return
    return { day, limit: max, remaining: max - Number(row.used) }
  }
  const result = remaining(user, undefined, day)
  if (!result.remaining) return
  fallback.set(user, { day, count: max - result.remaining + 1 })
  return { ...result, remaining: result.remaining - 1 }
}
// Give a request back when the provider turned it down without doing any work.
export function release(user: string, budget: Usage, db?: DatabaseSync): Usage {
  const { day } = budget
  if (db)
    db.prepare('UPDATE assistant_usage SET used=used-1 WHERE owner=? AND day=? AND used>0').run(user, day)
  else {
    const r = fallback.get(user)
    if (r?.day === day && r.count > 0) fallback.set(user, { day, count: r.count - 1 })
  }
  return remaining(user, db, day)
}
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
export function receipt(budget: Usage, model: string, usage: unknown, media: boolean): Usage {
  const r = usage && typeof usage === 'object' ? (usage as Record<string, unknown>) : {}
  const input = r.input_tokens ?? r.prompt_tokens,
    output = r.output_tokens ?? r.completion_tokens
  if (!valid(input) || !valid(output)) return budget
  const result = { ...budget, input, output }
  // Optional host-entered text rates in USD / million tokens. Never treat
  // absent metering, cached tokens or multimodal traffic as a zero charge.
  if (
    media ||
    // Another model answered after a declined attempt, at its own rate.
    (Array.isArray(r.iterations) && r.iterations.some((v) => v?.type === 'fallback_message')) ||
    r.cache_read_input_tokens ||
    r.cache_creation_input_tokens ||
    (r.prompt_tokens_details as { cached_tokens?: unknown })?.cached_tokens
  )
    return result
  try {
    const rates = JSON.parse(process.env.FORMA_TEXT_RATES || '{}')?.[model]
    if (
      !Array.isArray(rates) ||
      rates.length !== 2 ||
      !rates.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)
    )
      return result
    const estimateUSD = (input * rates[0] + output * rates[1]) / 1000000
    return Number.isFinite(estimateUSD) ? { ...result, estimateUSD } : result
  } catch {
    return result
  }
}
