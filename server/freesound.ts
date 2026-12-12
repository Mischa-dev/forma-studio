import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { Sound } from '../src/soundSources'

const searchInput = z
  .object({
    query: z.string().trim().min(1).max(96),
    page: z.int().min(1).max(10000),
  })
  .strict()

const recording = z.object({
  id: z.int().positive(),
  username: z.string().min(1).max(96),
  name: z.string().min(1),
  tags: z.array(z.string()),
  license: z
    .string()
    .regex(/^(?:Creative Commons 0|https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?)$/i),
  is_explicit: z.literal(false),
  duration: z.number().min(0.03).max(30),
  previews: z.object({ 'preview-hq-mp3': z.string() }),
  bpm: z.number().nullish(),
})

const page = z.object({ results: z.array(z.unknown()).max(32), next: z.string().nullish() })
const api = 'https://freesound.org/apiv2/search/'
const userAgent = 'Forma-Studio/1.0 (self-hosted music workstation)'

function category(text: string) {
  for (const [regex, group] of [
    [/kick|bass[- _]?drum/i, 'Kick'],
    [/snare|rimshot/i, 'Snare'],
    [/hi[- _]?hat/i, 'Hi-hat'],
    [/clap|finger[- _]?snap/i, 'Clap'],
    [/cymbal|crash|ride/i, 'Cymbal'],
    [/drums?|beats?/i, 'Drums'],
    [/bass|808/i, 'Bass'],
    [/guitar/i, 'Guitar'],
    [/piano|keys|organ/i, 'Keys'],
    [/strings|violin|cello/i, 'Strings'],
    [/voca[lx]|vox|voice/i, 'Vocals'],
    [/synth|pad|chord/i, 'Synth'],
    [/foley|field[- _]?recording/i, 'Foley'],
    [/percussion|shaker|conga/i, 'Percussion'],
  ] as const)
    if (regex.test(text)) return group
  return 'FX'
}

// Only provider-hosted high quality MP3 previews for the exact search result
// may be requested. Original uploads require a separate OAuth grant.
function describe(input: unknown) {
  const row = recording.safeParse(input)
  if (!row.success) return
  const { id, name, username, tags, previews, bpm } = row.data
  const preview = previews['preview-hq-mp3']
  const match =
    /^https:\/\/(?:cdn\.freesound\.org|(?:www\.)?freesound\.org)\/(?:data\/)?previews\/\d+\/(\d+)_\d+-hq\.mp3$/.exec(
      preview,
    )
  if (!match || match[1] !== String(id)) return
  const label = name.replace(/\.(wav|flac|aiff?|mp3|ogg|m4a)$/i, '').slice(0, 96)
  const terms = [label, ...tags].join(' ')
  const loop = /\bloops?\b|\d\s*bpm/i.test(terms)
  const tempo = Number(/(\d{2,3})\s*[-_]?\s*bpm/i.exec(terms)?.[1]) || bpm
  const result: Sound = {
    id: 'fs-' + id,
    name: label || 'Freesound ' + id,
    pack: 'Freesound',
    kind: loop ? 'loop' : 'sample',
    category: category(terms),
    tags: tags.slice(0, 20).map((tag) => tag.slice(0, 48)),
    url: '/api/freesound/previews/' + id,
    credit: username + ' / Freesound',
    license: 'CC0 1.0',
    source: 'https://freesound.org/s/' + id + '/',
    ...(loop && tempo && tempo >= 20 && tempo <= 400 ? { bpm: tempo } : {}),
  }
  return { result, preview }
}

async function limited(stream: AsyncIterable<Uint8Array>, limit: number) {
  let length = 0
  const parts: Uint8Array[] = []
  for await (const part of stream) {
    length += part.length
    if (length > limit) throw new Error('Response too large')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

// Search terms are used for a single request. Only approved preview locations
// stay in memory for a short time, so the browser never supplies remote URLs.
export function soundService(token = process.env.FORMA_FREESOUND_TOKEN?.trim(), request = globalThis.fetch) {
  const previews = new Map<string, { url: string; until: number }>()
  const searches: number[] = []
  const listens: number[] = []
  let retryAfter = 0

  function permit(requests: number[], perMinute: number, perDay: number) {
    const now = Date.now()
    while (requests.length && requests[0] < now - 86400000) requests.shift()
    if (
      requests.length >= perDay ||
      (requests.length >= perMinute && requests[requests.length - perMinute] > now - 60000)
    )
      return false
    requests.push(now)
    return true
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    res.setHeader('Cache-Control', 'private, no-store')
    const json = (status: number, value: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    const error = (status: number, message: string) => json(status, { error: message })
    if (path === '/api/freesound' && req.method === 'GET') return json(200, { enabled: !!token })
    if (!token) return error(503, 'Online search is disabled on this host.')
    if (req.headers['sec-fetch-site'] === 'cross-site') return error(403, 'Open the studio to search.')
    const retry = 'Freesound is busy. Wait before searching again.'
    try {
      if (path === '/api/freesound/search' && req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json'))
          return error(415, 'Expected a JSON search.')
        const input = await limited(req, 2048)
          .then((body) => searchInput.safeParse(JSON.parse(body.toString())))
          .catch(() => null)
        if (!input?.success) return error(400, 'Enter a search from 1 to 96 characters.')
        if (Date.now() < retryAfter || !permit(searches, 45, 1800)) return error(429, retry)
        const url = new URL(api)
        url.search = new URLSearchParams({
          query: input.data.query,
          page: String(input.data.page),
          page_size: '32',
          filter: 'license:"Creative Commons 0" is_explicit:false duration:[0.03 TO 30]',
          fields: 'id,name,username,tags,license,is_explicit,duration,previews,bpm',
        }).toString()
        const response = await request(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
          headers: { Authorization: 'Token ' + token, Accept: 'application/json', 'User-Agent': userAgent },
        })
        if (!response.ok || !response.body) {
          await response.body?.cancel()
          if (response.status === 401 || response.status === 403)
            return error(503, 'The host needs a valid Freesound API key.')
          if (response.status === 429) {
            retryAfter = Date.now() + 1000 * Math.max(60, Number(response.headers.get('Retry-After')) || 0)
            return error(429, retry)
          }
          return error(502, 'Freesound could not complete the search.')
        }
        const data = page.parse(JSON.parse((await limited(response.body, 1024 * 1024)).toString()))
        const items: Sound[] = []
        for (const raw of data.results) {
          const parsed = describe(raw)
          if (!parsed) continue
          const { result, preview } = parsed
          items.push(result)
          previews.delete(result.url)
          previews.set(result.url, { url: preview, until: Date.now() + 20 * 60 * 1000 })
          if (previews.size > 1024) previews.delete(previews.keys().next().value!)
        }
        return json(200, { items, more: !!data.next })
      }
      if (/^\/api\/freesound\/previews\/\d+$/.test(path) && req.method === 'GET') {
        const saved = previews.get(path)
        if (!saved || saved.until <= Date.now()) return error(410, 'Search again to refresh this preview.')
        if (!permit(listens, 60, 2000)) return error(429, retry)
        const audio = await request(saved.url, {
          headers: { 'User-Agent': userAgent },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        })
        if (
          !audio.ok ||
          !audio.body ||
          !/^audio\/(mpeg|mp3)(;|$)/i.test(audio.headers.get('Content-Type') ?? '')
        ) {
          await audio.body?.cancel()
          return error(502, 'This preview is unavailable.')
        }
        const bytes = await limited(audio.body, 2 * 1024 * 1024)
        if (
          bytes.length < 4 ||
          !(bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
        )
          return error(502, 'This preview is unavailable.')
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': bytes.length })
        res.end(bytes)
        return
      }
      return error(404, 'Unknown Freesound request.')
    } catch {
      return error(502, 'Freesound is unavailable. Try the bundled sounds.')
    }
  }
}
