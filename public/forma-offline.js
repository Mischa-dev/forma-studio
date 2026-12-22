// An explicit, local-only installation. This worker never captures a
// network response, query string, account request, project or attachment.
const isLocal = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
const paths =
  /^\/(?:index\.html|manifest\.json|logo\.svg|credits\.txt|(?:assets|art|instruments|loops|models|sounds)\/[\w./-]+)$/
async function installed(path) {
  const status = await caches.open('forma-installed-v1')
  const pointer = await status.match('/forma-current')
  if (!pointer) return
  const name = await pointer.text()
  if (!/^forma-static-[a-f0-9-]{36}$/.test(name)) return
  return (await caches.open(name)).match(path)
}
async function play(response, range) {
  if (!range) return response
  const m = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!m || !(m[1] || m[2])) return response
  const blob = await response.blob()
  const first = m[1] ? Number(m[1]) : Math.max(0, blob.size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(blob.size, Number(m[2]) + 1) : blob.size
  if (first >= end)
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + blob.size } })
  return new Response(blob.slice(first, end), {
    status: 206,
    headers: {
      'Content-Type': blob.type,
      'Content-Range': 'bytes ' + first + '-' + (end - 1) + '/' + blob.size,
      'Content-Length': String(end - first),
      'Accept-Ranges': 'bytes',
    },
  })
}
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const r = event.request
  if (!isLocal || r.method !== 'GET' || r.headers.has('authorization')) return
  const url = new URL(r.url)
  if (url.origin !== location.origin) return
  const navigation = r.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')
  if (!navigation && (url.search || !paths.test(url.pathname))) return
  // Prefer the running server. A non-OK response still means that server
  // answered: do not silently replace it with the installed package.
  event.respondWith(
    fetch(r).catch(async (error) => {
      const copy = await installed(navigation ? '/index.html' : url.pathname)
      if (!copy) throw error
      return play(copy, r.headers.get('range'))
    }),
  )
})
