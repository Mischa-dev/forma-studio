import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, mediaModels, models } from '../server/models'
import { receipt } from '../server/usage'

function setup(t: any, settings: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries({
    ANTHROPIC_API_KEY: 'mock-only',
    FORMA_DAILY_LIMIT: '50',
    ...settings,
  })) {
    const old = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
    t.after(() => {
      if (old === undefined) delete process.env[k]
      else process.env[k] = old
    })
  }
}
function answering(t: any, reply: object) {
  const sent: { url: string; headers: Record<string, string>; body: any }[] = []
  t.mock.method(globalThis, 'fetch', async (url: unknown, req: RequestInit) => {
    sent.push({
      url: String(url),
      headers: req.headers as Record<string, string>,
      body: JSON.parse(String(req.body)),
    })
    return Response.json(reply)
  })
  return sent
}
const text = (value: string, extra = {}) => ({
  content: [
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: value },
  ],
  stop_reason: 'end_turn',
  ...extra,
})
const plan = '{"answer":"Louder drums","actions":[{"track":1,"mix":{"volume":0.9}}]}'
const ask = (model: string, extra = {}) =>
  generate('claude-user', { model: 'Anthropic / ' + model, prompt: 'Lift the drums', song: {}, ...extra })

test('Current Claude models get room to think and a second model if a safety check declines', async (t) => {
  setup(t, { ANTHROPIC_MODELS: undefined, ANTHROPIC_BASE_URL: undefined })
  assert.ok(models().includes('Anthropic / claude-opus-5-6'))
  const sent = answering(t, text(plan))
  assert.deepEqual(await ask('claude-opus-5-6'), JSON.parse(plan))
  const { url, headers, body } = sent[0]
  assert.equal(url, 'https://api.anthropic.com/v1/messages')
  assert.equal(body.max_tokens, 8192)
  assert.deepEqual(body.output_config, { effort: 'medium' })
  assert.equal(body.fallbacks, 'default')
  assert.equal(headers['anthropic-beta'], 'server-side-fallback-2026-07-01')
  for (const rejected of ['thinking', 'temperature', 'tool_choice']) assert.ok(!(rejected in body))
  await ask('claude-opus-5-6', { maxTokens: 1024 })
  assert.equal(sent[1].body.max_tokens, 1024)
  assert.deepEqual(sent[1].body.output_config, { effort: 'low' })
})
test('Older, unlisted and proxied models are not sent settings they may reject', async (t) => {
  setup(t, {
    ANTHROPIC_MODELS: 'claude-sonnet-4-6,claude-haiku-5-5,claude-fable-5-2',
    ANTHROPIC_BASE_URL: undefined,
  })
  const sent = answering(t, text(plan))
  await ask('claude-sonnet-4-6')
  assert.equal(sent[0].body.max_tokens, 4096)
  await ask('claude-haiku-5-5')
  assert.ok(sent[1].body.output_config)
  for (const { body, headers } of sent) assert.ok(!('fallbacks' in body) && !('anthropic-beta' in headers))
  assert.ok(!('output_config' in sent[0].body))
  assert.equal(mediaModels()['Anthropic / claude-fable-5-2'].image, true)
})
test('Stopped, wrapped and plain replies never become half an edit', async (t) => {
  setup(t, { ANTHROPIC_MODELS: undefined, ANTHROPIC_BASE_URL: undefined })
  const outcome = async (reply: object, extra = {}) => {
    t.mock.restoreAll()
    answering(t, reply)
    return (await ask('claude-opus-5-6', extra)) as any
  }
  assert.match((await outcome({ content: [], stop_reason: 'refusal' })).error, /declined/)
  assert.match((await outcome(text(plan, { stop_reason: 'refusal' }))).error, /declined/)
  assert.match((await outcome(text(plan, { stop_reason: 'schema_enforcement_failed' }))).error, /incomplete/)
  assert.match((await outcome(text(plan, { stop_reason: 'max_tokens' }))).error, /output cap/)
  assert.match((await outcome({ content: [], stop_reason: 'end_turn' })).error, /empty/)
  assert.deepEqual(await outcome(text('Here it is:\n```json\n' + plan + '\n```\n')), JSON.parse(plan))
  assert.deepEqual(await outcome(text('Try a slower tempo.')), { answer: 'Try a slower tempo.', actions: [] })
  assert.deepEqual(await outcome(text('Try a slower tempo.'), { toolHistory: [] }), {
    answer: 'Try a slower tempo.',
    actions: [],
    terminal: 'studio_answer',
  })
})
test('Project tools ask for a tool without forcing one, which current models reject', async (t) => {
  setup(t, { ANTHROPIC_MODELS: undefined, ANTHROPIC_BASE_URL: undefined })
  const call = { type: 'tool_use', id: 'a', name: 'studio_inspect', input: {} }
  const sent = answering(t, { content: [{ type: 'thinking', thinking: '' }, call], stop_reason: 'tool_use' })
  const { type: _, ...tool } = call
  assert.deepEqual(await ask('claude-opus-5-6', { toolHistory: [] }), { tool })
  assert.deepEqual(sent[0].body.tool_choice, { type: 'auto', disable_parallel_tool_use: true })
  assert.match(sent[0].body.system, /calling exactly one tool/)
  assert.equal(sent[0].body.fallbacks, 'default')
})
test('A reply from the second Claude model is not priced at the first model’s rate', (t) => {
  const id = 'Anthropic / claude-opus-5-6'
  setup(t, { FORMA_TEXT_RATES: JSON.stringify({ [id]: [4, 20] }) })
  const budget = { day: '2026-12-22', limit: 30, remaining: 29 }
  const usage = { input_tokens: 1000, output_tokens: 1000 }
  assert.equal(receipt(budget, id, { ...usage, iterations: [{ type: 'message' }] }, false).estimateUSD, 0.024)
  const other = receipt(budget, id, { ...usage, iterations: [{ type: 'fallback_message' }] }, false)
  assert.equal(other.output, 1000)
  assert.ok(!('estimateUSD' in other))
})
