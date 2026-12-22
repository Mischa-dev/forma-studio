// The larger networks are fetched the first time they are needed and then kept
// on this computer, so later uses start right away and work without a connection.
const files = {
  subject: 52311512,
  fill: 54511827,
  edges: 26909170,
} as const
export type Network = keyof typeof files
const store = 'forma-vision-v1'

export const network = (name: Network, progress: (done: number) => void) =>
  networkFile('/vision/' + name + '.onnx', files[name], progress)
/** Fetch a large file once and keep it on this computer. */
export async function networkFile(url: string, size: number, progress: (done: number) => void = () => {}) {
  const cache = await caches.open(store).catch(() => undefined)
  const kept = await (await cache?.match(url).catch(() => undefined))?.arrayBuffer()
  if (kept?.byteLength === size) return new Uint8Array(kept)
  const response = await fetch(url).catch(() => undefined)
  const missing = 'Forma couldn’t load what this needs. Check your connection, then try again.'
  if (!response?.ok || !response.body || response.headers.get('content-type')?.includes('text/html'))
    throw Error(missing)
  const bytes = new Uint8Array(size)
  const reader = response.body.getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw Error(missing)
    })
    if (done) break
    if (at + value.length > size) throw Error(missing)
    bytes.set(value, at)
    at += value.length
    progress(at / size)
  }
  if (at !== size) throw Error(missing)
  // A full disk only means that it is fetched again next time.
  await cache?.put(url, new Response(bytes)).catch(() => {})
  return bytes
}
