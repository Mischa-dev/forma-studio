import { lookup } from 'node:dns'
import { request as http, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as https } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

// Boards show the title and picture of a pasted link. A browser may not read
// another website, so the studio does it. The address comes from a person, so
// this must never reach the studio's own network.
const inside = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  inside.addSubnet(net, bits, 'ipv4')
const outside6 = new BlockList()
outside6.addSubnet('2000::', 3, 'ipv6')
// These carry an IPv4 address that could be a private one.
const carriers = new BlockList()
carriers.addSubnet('2001::', 23, 'ipv6')
carriers.addSubnet('2001:db8::', 32, 'ipv6')
carriers.addSubnet('2002::', 16, 'ipv6')
export function publicAddress(ip: string) {
  const v = isIP(ip)
  if (v === 4) return !inside.check(ip, 'ipv4')
  return v === 6 && outside6.check(ip, 'ipv6') && !carriers.check(ip, 'ipv6')
}
class Refused extends Error {}
const refuse = () => new Refused('That address can’t be previewed.')
export function publicURL(value: string, base?: string) {
  let url: URL
  try {
    url = new URL(value, base)
  } catch {
    throw refuse()
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (
    !/^https?:$/.test(url.protocol) ||
    url.port ||
    url.username ||
    url.password ||
    (isIP(host)
      ? !publicAddress(host)
      : !host.includes('.') || /\.(local|internal|localhost|home|lan)\.?$/i.test(host))
  )
    throw refuse()
  return url
}
// Check the address that is actually connected to. Looking the name up first
// and connecting afterwards would let its answer change in between.
const guarded: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, rows) => {
    if (error) return done(error, '', 0)
    if (!rows.length || rows.some((r) => !publicAddress(r.address))) return done(refuse(), '', 0)
    if (options.all) done(null, rows)
    else done(null, rows[0].address, rows[0].family)
  })

export type Page = { url: string; status: number; type: string; body: Buffer }
export type Get = (
  url: URL,
  limit: (type: string) => number,
  signal: AbortSignal,
) => Promise<Page & { next?: string }>
const get: Get = (url, limit, signal) =>
  new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http)(
      url,
      {
        lookup: guarded,
        signal,
        agent: false,
        headers: {
          Accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'en;q=0.9,*;q=0.5',
          'User-Agent': 'Mozilla/5.0 (compatible; Forma-Studio/1.0; link preview)',
        },
      },
      (res) => {
        const status = res.statusCode || 0,
          type = String(res.headers['content-type'] || '').toLowerCase()
        const finish = (body: Buffer, next?: string) => resolve({ url: url.href, status, type, body, next })
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy()
          return finish(Buffer.alloc(0), res.headers.location)
        }
        const max = limit(type)
        if (!max) {
          res.destroy()
          return finish(Buffer.alloc(0))
        }
        const coding = res.headers['content-encoding']
        const unpack =
          coding === 'gzip'
            ? createGunzip()
            : coding === 'br'
              ? createBrotliDecompress()
              : coding === 'deflate'
                ? createInflate()
                : undefined
        const stream = unpack ? res.pipe(unpack) : res
        const parts: Buffer[] = []
        let size = 0,
          ended = false
        const end = () => {
          if (ended) return
          ended = true
          finish(Buffer.concat(parts))
          res.destroy()
        }
        res.on('error', (e) => ended || reject(e))
        stream.on('error', (e) => ended || reject(e))
        stream.on('data', (part: Buffer) => {
          if (ended) return
          size += part.length
          parts.push(part)
          // One byte over tells the caller that a picture was cut short.
          if (size > max) end()
        })
        stream.on('end', end)
      },
    )
    req.on('error', reject)
    req.end()
  })

const named: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
}
export function plain(html: string, max: number) {
  return html
    .replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, code: string) => {
      if (code[0] !== '#') return named[code.toLowerCase()] ?? all
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''
    })
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\s]+/g, ' ')
    .trim()
    .slice(0, max)
}
export type LinkInfo = { title: string; text: string; site: string; picture?: string }
export function readPage(html: string): LinkInfo {
  const meta = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,4000}>/gi)) {
    const attrs = new Map<string, string>()
    for (const [, key, a, b, c] of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi))
      attrs.set(key.toLowerCase(), a ?? b ?? c ?? '')
    const key = (attrs.get('property') || attrs.get('name') || '').toLowerCase()
    const value = attrs.get('content')
    if (key && value && !meta.has(key)) meta.set(key, value)
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v?.trim()) || ''
  const title = first('og:title', 'twitter:title') || /<title[^>]*>([^<]{1,2000})/i.exec(html)?.[1] || ''
  return {
    title: plain(title, 160),
    text: plain(first('og:description', 'twitter:description', 'description'), 400),
    site: plain(first('og:site_name'), 80),
    picture:
      plain(
        first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'),
        2048,
      ) || undefined,
  }
}
function decode(page: Page) {
  const head = page.body.subarray(0, 2048).toString('latin1')
  const name =
    /charset=["']?([\w-]+)/i.exec(page.type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1]
  try {
    return new TextDecoder(name || 'utf-8').decode(page.body)
  } catch {
    return new TextDecoder().decode(page.body)
  }
}
const pictures = /^image\/(png|jpeg|webp|gif|avif)\b/
const pageLimit = 768 * 1024,
  pictureLimit = 12 * 1024 * 1024
export type Preview = Omit<LinkInfo, 'picture'> & {
  url: string
  /** The link is itself a picture, not a page about one. */
  direct?: boolean
  image?: { mime: string; data: string }
}
export async function previewLink(
  link: string,
  read: Get = get,
  signal = AbortSignal.timeout(12000),
): Promise<Preview> {
  const follow = async (start: URL, limit: (type: string) => number) => {
    let url = start
    for (let hop = 0; hop < 6; hop++) {
      const page = await read(url, limit, signal)
      if (page.next === undefined) return page
      url = publicURL(page.next, url.href)
    }
    throw Error('Too many redirects')
  }
  const picture = (page: Page) => {
    const mime = pictures.exec(page.type)?.[0]
    if (!mime || page.status !== 200 || !page.body.length || page.body.length > pictureLimit) return
    return { mime, data: page.body.toString('base64') }
  }
  const start = publicURL(link)
  const page = await follow(start, (type) =>
    pictures.test(type) ? pictureLimit : /^(text\/html|application\/xhtml)/.test(type) ? pageLimit : 0,
  )
  const image = picture(page)
  if (image) {
    const name = start.pathname.split('/').at(-1) || ''
    let title = name
    try {
      title = decodeURIComponent(name)
    } catch {}
    return { url: page.url, title: plain(title, 160), text: '', site: '', direct: true, image }
  }
  if (page.status !== 200 || !page.body.length) return { url: page.url, title: '', text: '', site: '' }
  const { picture: address, ...info } = readPage(decode(page))
  let found
  if (address)
    try {
      found = picture(
        await follow(publicURL(address, page.url), (type) => (pictures.test(type) ? pictureLimit : 0)),
      )
    } catch {
      // The title is still useful without its picture.
    }
  return { ...info, url: page.url, image: found }
}

export function linkPreviews(read?: Get) {
  let recent: number[] = [],
    running = 0
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'private, no-store')
    const reply = (status: number, value: object) => {
      if (res.destroyed) return
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    // The header keeps other websites from using a studio on this computer.
    if (req.method !== 'POST' || req.headers['x-forma'] !== 'studio') return reply(405, {})
    const now = Date.now()
    recent = recent.filter((t) => t > now - 60000)
    if (recent.length >= 90 || running >= 8)
      return reply(429, { error: 'Too many links at once. Try again in a minute.' })
    recent.push(now)
    running++
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) if ((body += part).length > 8000) return reply(413, {})
      let link: unknown
      try {
        link = JSON.parse(body)?.url
      } catch {}
      if (typeof link !== 'string' || link.length > 2048)
        return reply(400, { error: 'Paste a complete web address.' })
      reply(200, await previewLink(link, read))
    } catch (e) {
      reply(e instanceof Refused ? 400 : 502, {
        error: e instanceof Refused ? e.message : 'That website didn’t answer. The link still works.',
      })
    } finally {
      running--
    }
  }
}
