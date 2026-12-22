import { pipeline } from 'node:stream/promises'
import { rangeFor } from './stream'
import { api, identity } from './home'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { open, statfs } from 'node:fs/promises'
import { homedir, networkInterfaces } from 'node:os'
import { attachRooms } from './rooms'
import { handleAssistant } from './ollama'
import { soundService } from './freesound'
import { linkPreviews } from './linkPreview'

const dist = resolve('dist')
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
}

function sameComputer(req: IncomingMessage) {
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '')
  const proxied = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip'].some(
    (key) => req.headers[key] !== undefined,
  )
  return loopback && localHost && !proxied && req.headers['sec-fetch-site'] !== 'cross-site'
}

// Chrome no longer tells a page how full the disk is. A studio running on the
// same computer as the browser can, so Forma can warn before a save fails.
async function freeSpace(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  if (process.env.FORMA_DATA || !sameComputer(req)) return res.writeHead(403).end('{}')
  if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end('{}')
  try {
    const disk = await statfs(homedir())
    res.end(JSON.stringify({ free: disk.bavail * disk.bsize }))
  } catch {
    res.end('{}')
  }
}

function lanHosts(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  if (!sameComputer(req)) {
    return res.writeHead(403).end('{"hosts":[]}')
  }
  if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end('{"hosts":[]}')
  const hosts = new Set<string>()
  const address = server.address()
  if (address && typeof address === 'object' && ['0.0.0.0', '::'].includes(address.address)) {
    for (const items of Object.values(networkInterfaces())) {
      for (const item of items ?? []) {
        if (item.internal || item.family !== 'IPv4') continue
        if (/^(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(item.address)) {
          hosts.add(item.address + ':' + address.port)
        }
      }
    }
  }
  res.end(JSON.stringify({ hosts: [...hosts] }))
}

async function serve(req: IncomingMessage, res: ServerResponse, path: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
  const type = types[extname(file)]
  if (!type || !file.startsWith(dist + sep)) return res.writeHead(404).end()
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    const range = /^(audio|video)\//.test(type) ? req.headers.range : undefined
    const bytes = rangeFor(res, size, range)
    if (!bytes || res.destroyed) return
    res.writeHead(range ? 206 : 200, {
      'Content-Type': type,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (req.method === 'HEAD') return res.end()
    // Scrubbing or closing a tab may abandon a range response before the
    // file opens. Await the stream and release the handle on every path.
    await pipeline(handle.createReadStream(range ? bytes : undefined), res)
  } finally {
    await handle.close()
  }
}

const server = createServer()
const handleSounds = soundService()
const handleLinks = linkPreviews()
const dev = process.argv.includes('--dev')
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      server: {
        middlewareMode: true,
        allowedHosts: ['.preview.chatgpt.site'],
        ws: { server },
      },
    })
  : null

server.on('request', (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  let path: string
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
  } catch {
    res.writeHead(400).end()
    return
  }
  if (
    path.startsWith('/api/covers/') ||
    path.startsWith('/api/files/') ||
    [
      '/api/docs',
      '/api/shelf',
      '/api/song',
      '/auth/oidc/start',
      '/auth/oidc/callback',
      '/api/library',
      '/api/reports',
      '/api/notes',
      '/api/review',
      '/api/home',
      '/api/login',
      '/api/signup',
      '/api/logout',
      '/api/projects',
      '/api/grants',
      '/api/compose',
    ].includes(path)
  )
    return void api(req, res, path)
  if (path.startsWith('/api/') && !identity(req)) return void res.writeHead(401).end()
  if (path === '/api/assistant') return void handleAssistant(req, res)
  if (path === '/api/freesound' || path.startsWith('/api/freesound/'))
    return void handleSounds(req, res, path)
  // Recognizing objects may use every processor core only in a page kept apart from others.
  if (path === '/models/room.html') res.setHeader('Document-Isolation-Policy', 'isolate-and-credentialless')
  if (path === '/api/link') return void handleLinks(req, res)
  // Splitting a song may use every processor core only in a page kept apart from others.
  if (path === '/models/split.html') res.setHeader('Document-Isolation-Policy', 'isolate-and-credentialless')
  if (path === '/api/lan') return void lanHosts(req, res)
  if (path === '/api/space') return void freeSpace(req, res)
  if (vite) return vite.middlewares(req, res)
  void serve(req, res, path).catch(() => {
    if (res.headersSent) res.destroy()
    else res.writeHead(404).end('Not found')
  })
})

attachRooms(server)
const port = Number(process.env.PORT ?? 3000)
server.listen(port, process.env.HOST ?? '0.0.0.0', () => {
  console.log('Forma Studio is listening on port ' + port)
  if (!process.env.FORMA_DATA)
    console.log(
      'Open http://localhost:' + port + ' in Chrome or Edge. Leave this window open. To stop, press Ctrl+C.',
    )
})
