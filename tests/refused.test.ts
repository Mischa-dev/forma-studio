import test from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { generate } from '../server/models'
import { code } from '../server/coder'
import { plainReason, readRefusal } from '../server/refused'
import { remaining, usageTables, type Usage } from '../server/usage'

const key = 'sk-ant-api03-not-a-real-key'
// The shape Anthropic documents for errors, with the sentences it sends.
const refusal = (status: number, type: string, message: string, details?: object) =>
  Response.json(
    { type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_test' },
    { status },
  )
const credit = () =>
  refusal(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.')
const reply = () =>
  Response.json({
    content: [{ type: 'text', text: '{"answer":"Done","actions":[]}' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 5, output_tokens: 5 },
  })
const streamed = () =>
  new Response(
    [
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    ]
      .map((e) => 'data: ' + JSON.stringify(e) + '\n\n')
      .join(''),
  )

function setup(t: any, answers: (() => Response | Promise<Response>)[]) {
  const values: Record<string, string | undefined> = { ANTHROPIC_API_KEY: key, FORMA_DAILY_LIMIT: '5', ANTHROPIC_MODELS: undefined, ANTHROPIC_BASE_URL: undefined }
  const old = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]))
  const put = (v: typeof values) => {
    for (const k in v) v[k] === undefined ? delete process.env[k] : (process.env[k] = v[k])
  }
  put(values)
  t.after(() => put(old))
  const logs: string[] = []
  t.mock.method(console, 'warn', (line: string) => logs.push(line))
  const sent: { headers: Record<string, string>; body: any }[] = []
  t.mock.method(globalThis, 'fetch', async (_: unknown, req: RequestInit) => {
    sent.push({ headers: req.headers as Record<string, string>, body: JSON.parse(String(req.body)) })
    return answers[sent.length - 1]()
  })
  const db = new DatabaseSync(':memory:')
  usageTables(db)
  const model = 'Anthropic / claude-opus-5-6'
  const meters: Usage[] = []
  return {
    sent,
    logs,
    meters,
    left: () => remaining('me', db).remaining,
    ask: (extra = {}) => generate('me', { model, prompt: 'Louder', song: {}, ...extra }, { db, meter: (m) => meters.push(m) }) as Promise<any>,
    quiet: () => generate('me', { model, prompt: 'Louder', song: {} }, { db }),
    async code() {
      const res = Object.assign(new PassThrough(), { writeHead() {} })
      let out = ''
      res.on('data', (d) => (out += d))
      await code('me', { model, kind: 'studio', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }] }, res as any, db)
      return out.trim().split('\n').map((l) => JSON.parse(l))
    },
  }
}

test('A refused request says why, does not count, and never shows the key', async (t) => {
  const s = setup(t, [credit, credit, credit])
  for (const extra of [{}, { toolHistory: [] }]) {
    const r = await s.ask(extra)
    assert.match(r.error, /out of credit.*platform\.claude\.com\/settings\/billing/)
    assert.equal(r.free, true)
    assert.equal(s.left(), 5)
    assert.equal(s.meters.at(-1)!.remaining, 5)
  }
  const rows = await s.code()
  assert.match(rows.at(-1).error, /out of credit/)
  assert.equal(rows.at(-1).usage.remaining, 5)
  assert.equal(s.left(), 5)
  // A refusal about the account is not a reason to ask again.
  assert.equal(s.sent.length, 3)
  assert.equal(s.logs.length, 3)
  assert.match(s.logs[0], /400 · invalid_request_error · req_test/)
  assert.ok(!JSON.stringify([rows, s.logs]).includes(key))
})
test('Each known reason gets its own plain words, and an unknown one is quoted', async () => {
  const say = async (r: Response) => plainReason(await readRefusal(r, [key]), 'Anthropic', 'claude-opus-5-6')
  const invalid = (m: string) => say(refusal(400, 'invalid_request_error', m))
  assert.match(await say(refusal(402, 'billing_error', 'x')), /credit or has a billing problem/)
  assert.match(await invalid('You have reached your specified API usage limits. You will regain access on 2027-02-01.'), /spending limit.*2027-02-01/)
  assert.match(await say(refusal(429, 'rate_limit_error', 'x', { error_code: 'enforced_spend_limit_reached' })), /spending limit/)
  assert.match(await invalid('In order to access this model, your organization or workspace must have data retention enabled.'), /claude-opus-5-6 only works.*30-day data retention/)
  assert.match(await say(refusal(429, 'rate_limit_error', 'x')), /too many requests/)
  assert.match(await say(refusal(529, 'overloaded_error', 'x')), /busy/)
  assert.match(await say(refusal(404, 'not_found_error', 'model: claude-opus-5-6')), /can’t use claude-opus-5-6/)
  assert.match(await say(refusal(401, 'authentication_error', 'invalid x-api-key')), /didn’t accept this server’s key/)
  assert.equal(await invalid('max_tokens: Field required'), 'Claude turned this request down (error 400). It said: “max_tokens: Field required”')
  for (const secret of [key, 'sk-ant-other-123456', 'Bearer abc.def.ghi'])
    assert.ok(!(await invalid('Bad header ' + secret + '\n\u0000now')).includes(secret))
  assert.match(
    await invalid('No access for org-abcdef123 at http://10.0.0.4:8080/v1 or 10.0.0.5 or https://claude.com.evil.example/x, see https://platform.claude.com/docs.'),
    /for \[account\] at \[address\] or \[address\] or \[address\] see https:\/\/platform\.claude\.com\/docs\./,
  )
  assert.match(await invalid('Organization 0b0c0d0e-1111-2222-3333-444455556666 is off'), /Organization \[account\] is off/)
  assert.equal((await readRefusal(refusal(400, 'a\nb', 'x'))).type, 'a b')
  assert.ok((await invalid('a'.repeat(5000))).length < 400)
  assert.match(await say(new Response('<html>Bad gateway</html>', { status: 400 })), /It gave no reason/)
  assert.match(await say(new Response('x'.repeat(200000), { status: 400 })), /It gave no reason/)
  assert.equal(
    plainReason(await readRefusal(Response.json({ error: { code: 'insufficient_quota', message: 'x' } }, { status: 429 })), 'OpenAI', 'gpt'),
    'The OpenAI account for this server is out of credit or has a billing problem. Its owner can check the billing page.',
  )
})
test('A refused request goes back even when nobody reads the meter', async (t) => {
  const s = setup(t, [credit])
  await s.quiet()
  assert.equal(s.left(), 5)
})
test('A huge refusal is still read at once, and a 520 still counts', { timeout: 5000 }, async (t) => {
  const huge = () =>
    new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < 20; i++) c.enqueue(new TextEncoder().encode('x'.repeat(16384)))
          c.close()
        },
      }),
      { status: 400 },
    )
  const s = setup(t, [huge, () => new Response('', { status: 520 })])
  assert.match((await s.ask()).error, /gave no reason/)
  assert.equal(s.left(), 5)
  assert.equal((await s.ask()).free, undefined)
  assert.equal(s.left(), 4)
})
test('A reply that may have been paid for still counts', async (t) => {
  const s = setup(t, [
    () => refusal(504, 'timeout_error', 'x'),
    () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })),
    () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })),
    () => refusal(529, 'overloaded_error', 'x'),
  ])
  assert.equal((await s.ask()).free, undefined)
  assert.equal(s.left(), 4)
  await assert.rejects(s.ask())
  assert.equal(s.left(), 3)
  assert.match((await s.ask()).error, /couldn’t reach Anthropic/)
  assert.equal(s.left(), 3)
  assert.equal((await s.ask()).free, true)
  assert.equal(s.left(), 3)
})
test('If an account lacks an optional Claude beta, the request goes again once without it', async (t) => {
  const beta = () => refusal(400, 'invalid_request_error', 'Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header.')
  const s = setup(t, [beta, reply, beta, streamed, beta, beta])
  assert.deepEqual(await s.ask(), { answer: 'Done', actions: [] })
  assert.equal(s.sent[0].body.fallbacks, 'default')
  assert.ok(!('fallbacks' in s.sent[1].body) && !('anthropic-beta' in s.sent[1].headers))
  assert.deepEqual(s.sent[1].body.output_config, { effort: 'medium' })
  assert.equal(s.sent[1].headers['x-api-key'], key)
  assert.equal(s.left(), 4)
  const rows = await s.code()
  assert.equal(rows.at(-1).done.content[0].text, 'Done')
  assert.deepEqual(s.sent[2].body.thinking, { type: 'adaptive', display: 'updates' })
  assert.deepEqual(s.sent[3].body.thinking, { type: 'adaptive' })
  assert.ok(!('fallbacks' in s.sent[3].body) && !('anthropic-beta' in s.sent[3].headers))
  assert.equal(s.left(), 3)
  assert.match((await s.ask()).error, /turned this request down.*anthropic-beta/)
  assert.equal(s.sent.length, 6)
  assert.equal(s.left(), 3)
})
