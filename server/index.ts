import { api, identity } from './home'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { open } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { attachRooms } from './rooms'
import { handleAssistant } from './ollama'
import { soundService } from './freesound'

const dist = resolve('dist')
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
}

function lanHosts(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '')
  const proxied = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip'].some(
    (key) => req.headers[key] !== undefined,
  )
  if (!loopback || !localHost || proxied || req.headers['sec-fetch-site'] === 'cross-site') {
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
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': size,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (req.method === 'HEAD') return res.end()
    const stream = handle.createReadStream()
    stream.on('error', () => res.destroy())
    res.once('close', () => stream.destroy())
    stream.pipe(res)
  } finally {
    if (req.method === 'HEAD' || !res.headersSent) await handle.close()
  }
}

const server = createServer()
const handleSounds = soundService()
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
    [
      '/auth/oidc/start',
      '/auth/oidc/callback',
      '/api/library',
      '/api/notes',
      '/api/home',
      '/api/login',
      '/api/signup',
      '/api/logout',
      '/api/projects',
      '/api/compose',
    ].includes(path)
  )
    return void api(req, res, path)
  if (path.startsWith('/api/') && !identity(req)) return void res.writeHead(401).end()
  if (path === '/api/assistant') return void handleAssistant(req, res)
  if (path === '/api/freesound' || path.startsWith('/api/freesound/'))
    return void handleSounds(req, res, path)
  if (path === '/api/lan') return void lanHosts(req, res)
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
})
