// Shows a finished demo on this computer only. A public host serves the same files.
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(process.env.DEMO_ROOT || 'dist-demo')
const port = Number(process.env.PORT || 3100)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}
// The same file a host would read, so a mistake in it shows up here first.
const rules = readFileSync(join(root, '_headers'), 'utf8')
  .trim()
  .split(/\n\n+/)
  .map((block) => {
    const [path, ...list] = block.split('\n')
    return { path, list: list.map((line) => line.trim().split(/: (.*)/s).slice(0, 2)) }
  })

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  const file = resolve(join(root, path === '/' ? 'index.html' : path))
  const info = file.startsWith(root + sep) && statSync(file, { throwIfNoEntry: false })
  if (!/^(GET|HEAD)$/.test(req.method)) return void res.writeHead(405).end()
  if (!info || !info.isFile()) return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
  for (const { path: where, list } of rules)
    if (where === '/*' || where === path) for (const [name, value] of list) res.setHeader(name, value)
  res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
  res.setHeader('Accept-Ranges', 'bytes')
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
  const start = range ? Number(range[1]) : 0
  const end = range && range[2] ? Math.min(info.size - 1, Number(range[2])) : info.size - 1
  if (range) {
    if (start > end) return void res.writeHead(416).end()
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + info.size)
  }
  res.setHeader('Content-Length', info.size ? end - start + 1 : 0)
  res.writeHead(range ? 206 : 200)
  if (req.method === 'HEAD' || !info.size) return void res.end()
  createReadStream(file, { start, end }).pipe(res)
}).listen(port, '127.0.0.1', () => console.log('Forma demo is at http://127.0.0.1:' + port))
