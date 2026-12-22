// What differs between Claude generations. Settings are only sent to models
// known to accept them, so older and unlisted IDs keep the plain request.
const official = 'https://api.anthropic.com/v1'
export const defaultClaude = 'claude-opus-5-6'
export const thinks = (model: string) => /^claude-(opus|sonnet|haiku|fable|mythos)-5(-|$)/.test(model)
const fallsBack = (model: string) => /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/.test(model)

export function claudeOptions(model: string, base: string, max: number) {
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
// Read before the content: a stopped reply can hold half an edit.
export function stopped(result: any) {
  if (result?.stop_reason === 'refusal')
    return 'Claude declined this request. No changes applied. Try wording it another way.'
  if (result?.stop_reason === 'schema_enforcement_failed')
    return 'The reply came back incomplete. No changes applied. Try again.'
}
