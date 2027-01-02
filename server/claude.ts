// What differs between Claude generations. Settings are only sent to models
// known to accept them, so older and unlisted IDs keep the plain request.
import { readRefusal } from './refused'
const official = 'https://api.anthropic.com/v1'
export const defaultClaude = 'claude-opus-5-6'
export const thinks = (model: string) => /^claude-(opus|sonnet|haiku|fable|mythos)-5(-|$)/.test(model)
const fallsBack = (model: string) => /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/.test(model)

export function claudeOptions(model: string, base: string, max: number): { body: Record<string, any>; headers: Record<string, string> } {
  if (!thinks(model)) return { body: {}, headers: {} }
  // Thinking counts toward the output cap, so a tight cap gets less of it.
  const body = { output_config: { effort: max < 4096 ? 'low' : 'medium' } }
  // When a safety check declines a request by mistake, let Anthropic answer
  // it with another Claude model. Proxies may not know this setting.
  if (base.replace(/\/$/, '') !== official || !fallsBack(model)) return { body, headers: {} }
  return {
    body: { ...body, fallbacks: 'default' },
    headers: { 'anthropic-beta': 'server-side-fallback-2026-07-01' },
  }
}
/**
 * Send to Claude. The extra settings are betas that an account may not have, and
 * they only improve a reply, so if they are what was refused, ask again without them.
 * A refused request is free, and this happens once.
 */
export async function askClaude(
  send: (body: object, headers: Record<string, string>) => Promise<Response>,
  extra: { body: Record<string, any>; headers: Record<string, string> },
) {
  const first = await send(extra.body, extra.headers)
  if (first.status !== 400 || !extra.headers['anthropic-beta']) return first
  const { message } = await readRefusal(first.clone())
  if (!/anthropic-beta|fallbacks|thinking\.(?:adaptive\.)?display/i.test(message)) return first
  await first.body?.cancel()
  const { fallbacks: _, thinking, ...body } = extra.body
  const { 'anthropic-beta': __, ...headers } = extra.headers
  return send({ ...body, ...(thinking ? { thinking: { type: thinking.type } } : {}) }, headers)
}
// Read before the content: a stopped reply can hold half an edit.
export function stopped(result: any) {
  if (result?.stop_reason === 'refusal')
    return 'Claude declined this request. No changes applied. Try wording it another way.'
  if (result?.stop_reason === 'schema_enforcement_failed')
    return 'The reply came back incomplete. No changes applied. Try again.'
}

/** Models that can say between steps what they are doing. */
const notes = (model: string) => /^claude-(fable-5|mythos-5|opus-5-[56]|sonnet-5-[56])/.test(model)
/** Settings for writing code over many turns, with short notes on what Claude is doing. */
export function coderOptions(model: string, base: string, effort: 'low' | 'medium' | 'high') {
  const { body, headers } = claudeOptions(model, base, 64000)
  if (!thinks(model)) return { body, headers }
  const own = base.replace(/\/$/, '') === official
  const betas = [headers['anthropic-beta'], own && notes(model) && 'thinking-display-updates-2026-08-18'].filter(Boolean)
  return {
    body: {
      ...body,
      output_config: { effort },
      thinking: { type: 'adaptive', ...(own && notes(model) ? { display: 'updates' } : {}) },
    },
    headers: (betas.length ? { 'anthropic-beta': betas.join(',') } : {}) as Record<string, string>,
  }
}
