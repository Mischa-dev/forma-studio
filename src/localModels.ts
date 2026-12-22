// Models that run on this device. Each is downloaded once, checked against the
// exact file that Forma was tested with, and kept by the browser.
export type Asset<K extends string = string> = {
  name: K
  sha: string
  bytes: number
  /** Where the file is published. */
  url: string
  /** Where a copy on this server would be. */
  path: string
}
export type Status = (message: string, progress: number) => void
export async function verified(buffer: ArrayBuffer, asset: { sha: string; bytes: number }) {
  if (buffer.byteLength !== asset.bytes) return false
  const sha = await crypto.subtle.digest('SHA-256', buffer)
  const hash = Array.from(new Uint8Array(sha), (n) => n.toString(16).padStart(2, '0')).join('')
  return hash === asset.sha
}
async function store(name: string) {
  if (typeof caches !== 'undefined')
    try {
      return await caches.open(name)
    } catch {}
}
export async function kept(name: string, files: Asset[]) {
  const cache = await store(name)
  return !!cache && (await Promise.all(files.map((a) => cache.match(a.path)))).every(Boolean)
}
/** Get every file, from this device, this server or its public home, and check each one. */
export async function download<K extends string>(
  name: string,
  files: Asset<K>[],
  signal: AbortSignal,
  status: Status,
  localOnly = false,
) {
  if (!crypto.subtle) throw Error('Use HTTPS or localhost for model verification.')
  const total = files.reduce((n, s) => n + s.bytes, 0)
  const cache = await store(name)
  const result = {} as Record<K, ArrayBuffer>
  let loaded = 0
  for (const asset of files) {
    signal.throwIfAborted()
    let content = await (await cache?.match(asset.path))?.arrayBuffer()
    if (!content || !(await verified(content, asset))) {
      const opts: RequestInit = {
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      }
      let response = await fetch(asset.path, opts)
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
        if (localOnly)
          throw Error(
            'Model files unavailable on this server. Choose the model download or ask the host to install them.',
          )
        response = await fetch(asset.url, opts)
      }
      if (!response.ok || !response.body)
        throw Error('Could not load the model files. Check the connection and try again.')
      const reader = response.body.getReader()
      const bytes = new Uint8Array(asset.bytes)
      let n = 0,
        last = 0
      while (true) {
        const data = await reader.read()
        if (data.done) break
        if (data.value.length + n > bytes.length) {
          await reader.cancel()
          throw Error('Unexpected model file size.')
        }
        bytes.set(data.value, n)
        n += data.value.length
        if (performance.now() - last > 90) {
          status('Loading model…', (loaded + n) / total)
          last = performance.now()
        }
      }
      if (n !== bytes.length || !(await verified(bytes.buffer, asset)))
        throw Error('The model did not match the expected download. Try again.')
      content = bytes.buffer
      if (cache) await cache.put(asset.path, new Response(content)).catch(() => {})
    }
    result[asset.name] = content
    loaded += content.byteLength
    status('Verifying model…', loaded / total)
  }
  return result
}
