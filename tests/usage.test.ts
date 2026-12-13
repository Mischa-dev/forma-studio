import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { remaining, reserve, receipt, usageTables } from '../server/usage'
import { generate } from '../server/models'

test('Request limits survive restart, roll over by UTC day and never share account usage', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'forma-ledger-')), 'test.db')
  const previous = process.env.FORMA_DAILY_LIMIT
  process.env.FORMA_DAILY_LIMIT = '2'
  try {
    let db = new DatabaseSync(file)
    usageTables(db)
    assert.equal(reserve('red', db, '2026-01-03')?.remaining, 1)
    db.close()
    db = new DatabaseSync(file)
    usageTables(db)
    assert.equal(remaining('red', db, '2026-01-03').remaining, 1)
    assert.equal(reserve('red', db, '2026-01-03')?.remaining, 0)
    assert.equal(reserve('red', db, '2026-01-03'), undefined)
    assert.equal(remaining('blue', db, '2026-01-03').remaining, 2)
    assert.equal(reserve('red', db, '2026-01-04')?.remaining, 1)
    process.env.FORMA_DAILY_LIMIT = '0'
    assert.equal(reserve('red', db, '2026-01-05'), undefined)
    db.close()
  } finally {
    if (previous === undefined) delete process.env.FORMA_DAILY_LIMIT
    else process.env.FORMA_DAILY_LIMIT = previous
  }
})
test('Estimates only use explicit text rates and reported counts, not unknown or media prices', () => {
  const previous = process.env.FORMA_TEXT_RATES
  process.env.FORMA_TEXT_RATES = '{"Mock":[2,8]}'
  try {
    const budget = { day: '2026-01-03', limit: 10, remaining: 9 }
    const usage = { prompt_tokens: 1000, completion_tokens: 500 }
    assert.equal(receipt(budget, 'Mock', usage, false).estimateUSD, 0.006)
    assert.equal(receipt(budget, 'Other', usage, false).estimateUSD, undefined)
    assert.equal(receipt(budget, 'Mock', usage, true).estimateUSD, undefined)
    assert.equal(
      receipt(budget, 'Mock', { ...usage, cache_read_input_tokens: 20 }, false).estimateUSD,
      undefined,
    )
    assert.deepEqual(receipt(budget, 'Mock', { input_tokens: 20, output_tokens: 7 }, true), {
      ...budget,
      input: 20,
      output: 7,
    })
    assert.deepEqual(receipt(budget, 'Mock', { output_tokens: 10 }, false), budget)
  } finally {
    if (previous === undefined) delete process.env.FORMA_TEXT_RATES
    else process.env.FORMA_TEXT_RATES = previous
  }
})
test('Canceled provider work stops upstream; no automatic retries or local proposal', async (t) => {
  const env: Record<string, string | undefined> = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_MODELS: process.env.OPENAI_MODELS,
  }
  process.env.OPENAI_API_KEY = 'mock-only'
  process.env.OPENAI_MODELS = 'test-no-network'
  const signal = new AbortController()
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    calls++
    assert.equal(JSON.parse(String(init.body)).max_completion_tokens, 1024)
    return new Promise<Response>((_, reject) =>
      init.signal!.addEventListener('abort', () => reject(new Error('Interrupted'))),
    )
  })
  const body = { model: 'OpenAI / test-no-network', prompt: 'Test', maxTokens: 1024 }
  try {
    const pending = generate('mix', body, { signal: signal.signal })
    assert.equal(calls, 1)
    signal.abort()
    await assert.rejects(pending, /Interrupted/)
    await assert.rejects(generate('mix', body, { signal: signal.signal }))
    assert.equal(calls, 1)
    assert.equal(remaining('mix').remaining, remaining('mix').limit - 1)
    await assert.rejects(generate('mix', { ...body, maxTokens: 32768 }))
    assert.equal(calls, 1)
  } finally {
    for (const name of ['OPENAI_API_KEY', 'OPENAI_MODELS']) {
      if (env[name] === undefined) delete process.env[name]
      else process.env[name] = env[name]
    }
  }
})
