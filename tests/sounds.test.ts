import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { soundService } from '../server/freesound'
import { fetchSound, type Sound } from '../src/soundSources'

test('bundled sounds have unique files, CC0 credits and offline audio', async () => {
  const sounds: Sound[] = JSON.parse(readFileSync('public/sounds/catalog.json', 'utf8'))
  assert(sounds.length >= 2000)
  assert(sounds.filter((sound) => sound.kind === 'loop').length >= 50)
  const hash = new Set<string>()
  const ids = new Set<string>()
  for (const sound of sounds) {
    assert(!ids.has(sound.id))
    ids.add(sound.id)
    assert.match(sound.source, /^https:\/\/(github.com|kenney.nl|opengameart.org)\//)
    assert.equal(sound.license, 'CC0 1.0')
    assert(sound.credit && sound.name && sound.pack && sound.category && sound.tags.length)
    if (sound.bpm) assert(sound.bpm >= 20 && sound.bpm <= 400)
    assert.match(sound.url, /^\/sounds\/[a-z0-9-]+\.(ogg|mp3)$/)
    const bytes = readFileSync('public' + sound.url)
    assert(bytes.length > 150)
    assert.match(bytes.toString('ascii', 0, 4), /^(ID3|OggS)/)
    hash.add(createHash('sha256').update(bytes).digest('hex'))
  }
  assert.equal(hash.size, sounds.length)
  await assert.rejects(fetchSound({ ...sounds[0], url: 'https://example.com/unlisted.mp3' }), /Unknown sound/)
})

async function service(t: TestContext, key: string, request: typeof fetch) {
  const handle = soundService(key, request)
  const server = createServer((req, res) => void handle(req, res, req.url!))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  return {
    read: (path = '/api/freesound') => fetch(url + path),
    search: (query = 'house groove', page = 1) =>
      fetch(url + '/api/freesound/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, page }),
      }),
  }
}

test('Freesound is optional, private by default and uses no upstream requests until a search', async (t) => {
  let calls = 0
  const mock: typeof fetch = async () => {
    calls++
    return new Response('{}')
  }
  const off = await service(t, '', mock)
  assert.deepEqual(await (await off.read()).json(), { enabled: false })
  assert.equal((await off.search()).status, 503)
  const on = await service(t, 'test-only', mock)
  assert.deepEqual(await (await on.read()).json(), { enabled: true })
  assert.equal((await on.search('')).status, 400)
  assert.equal((await on.search('sample', -1)).status, 400)
  assert.equal((await on.read('/api/freesound/previews/123')).status, 410)
  assert.equal(calls, 0)
})

test('online results require explicit CC0 metadata and a matching preview hosted by Freesound', async (t) => {
  const preview = 'https://cdn.freesound.org/previews/1/1234_556-hq.mp3'
  const valid = {
    id: 1234,
    name: 'House groove 122bpm.wav',
    username: 'Musician',
    duration: 2,
    tags: ['loop', 'drums'],
    is_explicit: false,
    license: 'https://creativecommons.org/publicdomain/zero/1.0/',
    previews: { 'preview-hq-mp3': preview },
  }
  const calls: { url: string; init?: RequestInit }[] = []
  const host = await service(t, 'test-only', async (target, init) => {
    calls.push({ url: String(target), init })
    if (String(target) === preview)
      return new Response('ID3test', { headers: { 'Content-Type': 'audio/mpeg' } })
    return Response.json({
      next: 'https://freesound.org/apiv2/search/?page=2',
      results: [
        valid,
        { ...valid, is_explicit: true },
        { ...valid, license: 'Attribution' },
        { ...valid, license: 'Unknown' },
        { ...valid, previews: { 'preview-hq-mp3': 'https://example.org/previews/1/1234_556-hq.mp3' } },
        { ...valid, id: 2345 },
        { ...valid, duration: 60 },
      ],
    })
  })
  const data = await (await host.search()).json()
  assert.equal(data.items.length, 1)
  assert(data.more)
  const hit = data.items[0]
  assert.equal(hit.kind, 'loop')
  assert.equal(hit.bpm, 122)
  assert.match(hit.credit, /Musician/)
  assert.equal(hit.source, 'https://freesound.org/s/1234/')
  assert.equal(hit.url, '/api/freesound/previews/1234')
  assert(!JSON.stringify(data).includes('test-only'))
  const search = new URL(calls[0].url)
  assert.equal(search.origin, 'https://freesound.org')
  assert(!search.searchParams.has('token'))
  assert.match(search.searchParams.get('filter')!, /license:"Creative Commons 0" is_explicit:false/)
  assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), 'Token test-only')
  assert.equal((await host.read('/api/freesound/previews/2345')).status, 410)
  const audio = await host.read(hit.url)
  assert.equal(await audio.text(), 'ID3test')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, preview)
  assert.equal(calls[1].init?.redirect, 'error')
  assert(!new Headers(calls[1].init?.headers).has('Authorization'))
})

test('Freesound rate limits suppress retries and provider error text stays private', async (t) => {
  let calls = 0
  const client = await service(t, 'test-only', async () => {
    calls++
    return new Response('provider error detail', { status: 429, headers: { 'Retry-After': '120' } })
  })
  for (let i = 0; i < 2; i++) {
    const response = await client.search()
    assert.equal(response.status, 429)
    assert(!(await response.text()).includes('provider error detail'))
  }
  assert.equal(calls, 1)
})
