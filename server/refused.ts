// What to tell a person when a model provider turns a request down. The reason
// comes from the provider, so it is cleaned first, and never holds a key.
export type Refusal = { status: number; type: string; code: string; message: string; requestId: string }
const most = 65536

const ours = (link: string) => {
  try {
    return /(^|\.)(anthropic|claude|openai)\.com$/.test(new URL(link).hostname)
  } catch {
    return false
  }
}
const hide = (text: string, secrets: (string | undefined)[]) => {
  for (const s of secrets) if (s && s.length > 5) text = text.replaceAll(s, '[key]')
  return text
    .replace(/\b(?:sk|pk)-[\w*.-]{6,}/gi, '[key]')
    .replace(/\bBearer\s+\S+/gi, '[key]')
    // Anyone signed in can read the reason, so leave out account IDs and the server's own addresses.
    .replace(/\borg[-_]\w{6,}|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, '[account]')
    .replace(/\bhttps?:\/\/[^\s"'”)]+/gi, (link) => (ours(link) ? link : '[address]'))
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b|\blocalhost(?::\d+)?\b/gi, '[address]')
}
/** Read a failed response. A broken, huge or missing body only loses the reason. */
export async function readRefusal(response: Response, secrets: (string | undefined)[] = []): Promise<Refusal> {
  let text = ''
  try {
    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    while (reader && text.length < most) {
      const part = await reader.read()
      if (part.done) break
      text += decoder.decode(part.value, { stream: true })
    }
    // Not awaited: on a cloned body this waits for the other half to be read.
    void reader?.cancel().catch(() => {})
  } catch {
    /* The status still says something. */
  }
  let body: any
  try {
    body = JSON.parse(text)
  } catch {
    /* A proxy's own error page is no use to anyone here. */
  }
  const e = body?.error
  const clean = (v: string) => hide(v, secrets).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  const word = (v: unknown) => (typeof v === 'string' ? clean(v).slice(0, 100) : '')
  const message = typeof e?.message === 'string' ? e.message : typeof e === 'string' ? e : ''
  return {
    status: response.status,
    type: word(e?.type),
    code: word(e?.details?.error_code ?? e?.code),
    message: clean(message).slice(0, 300),
    requestId: word(body?.request_id ?? response.headers.get('request-id')),
  }
}

/**
 * Whether the provider certainly did no work, so the request shouldn't count
 * toward the day's limit. A gateway that gave up waiting can hide a paid reply.
 */
export const unused = (status: number) => status >= 400 && ![408, 502, 504, 520, 522, 524].includes(status)
/** The request never left this server. */
export function neverSent(error: unknown) {
  const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code
  return ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(String(cause))
}

/** The reason in plain words, with the next step when there is a known one. */
export function plainReason(r: Refusal, provider: string, model: string) {
  const claude = provider === 'Anthropic'
  const who = claude ? 'Claude' : provider === 'OpenAI' ? 'OpenAI' : 'The model server'
  const account = claude ? 'Anthropic' : provider === 'OpenAI' ? 'OpenAI' : 'model'
  const { status, type, code, message } = r
  const quote = message ? ' It said: “' + message + '”' : ''
  // Anthropic gives an empty balance, a limit you set and a retention setting
  // the same status and type, so only the words tell them apart. If they ever
  // change, the last line still shows them.
  if (status === 402 || type === 'billing_error' || code === 'insufficient_quota' || /credit balance/i.test(message))
    return (
      'The ' + account + ' account for this server is out of credit or has a billing problem.' +
      (claude ? ' Its owner can check it at platform.claude.com/settings/billing.' : ' Its owner can check the billing page.')
    )
  if (code === 'enforced_spend_limit_reached' || /usage limits/i.test(message))
    return 'The ' + account + ' account for this server has reached its spending limit. Its owner can raise it, or wait until it starts again.' + quote
  if (claude && /data retention/i.test(message))
    return model + ' only works when the Anthropic account has 30-day data retention turned on. Its owner can turn it on, or set another model on the server.' + quote
  if (status === 401) return who + ' didn’t accept this server’s key. Its owner needs to check it in the server’s settings.'
  if (status === 403) return 'This server’s key isn’t allowed to use ' + model + '.' + quote
  if (status === 404) return 'The ' + account + ' account for this server can’t use ' + model + '. Its owner can set another model on the server.'
  if (status === 413) return 'That was too much to send at once. Select less, or ask about a smaller part.'
  if (status === 429) return who + ' is getting too many requests right now. Wait a minute, then try again.'
  if (status === 529 || status === 503) return who + ' is busy right now. Try again in a minute.'
  if (status >= 500) return who + ' had a problem on its side (error ' + status + '). Try again in a minute.'
  return who + ' turned this request down (error ' + status + ').' + (quote || ' It gave no reason.')
}
/** One line for whoever runs the server, with the ID Anthropic's support asks for. The reason can quote a request, so it stays out. */
export function logRefusal(r: Refusal, id: string) {
  console.warn('[assistant] ' + id + ' refused: ' + [r.status, r.type, r.code, r.requestId].filter(Boolean).join(' · '))
}
