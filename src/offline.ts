import { demo } from './demo/flag'
// Public built-ins only, on a local copy of Studio. The cache contains no
// home responses, authentication, project data or media imports.
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
export const available =
  import.meta.env.PROD &&
  !demo &&
  local &&
  isSecureContext &&
  'serviceWorker' in navigator &&
  'caches' in window &&
  'locks' in navigator
const namespace = 'forma-installed-v1'
const marker = '/forma-current'
const enabled = 'forma:offline:v1'
const worker = '/forma-offline.js'
const cacheName = /^forma-static-[a-f0-9-]{36}$/
const asset =
  /^\/(?:index\.html|manifest\.json|logo\.svg|credits\.txt|(?:assets|art|instruments|loops|models|sounds)\/[\w./-]+)$/
type Pack = { version: string; bytes: number; files: [string, number, string][] }
const exclusive = <T>(run: () => Promise<T>) => navigator.locks.request('forma-install-v1', run)

export async function current() {
  if (!available || localStorage.getItem(enabled) !== 'yes') return
  const state = await caches.open(namespace)
  const value = await state.match(marker)
  const name = await value?.text()
  if (!name || !cacheName.test(name) || !(await caches.has(name))) return
  return {
    name,
    bytes: Number(value?.headers.get('X-Pack-Size') || 0),
    version: value?.headers.get('X-Pack-Version'),
  }
}

export function hostedOnline() {
  // A server on the same port may have changed to account mode. Never
  // silently substitute a device workspace for a hosted sign-in.
  if (local)
    try {
      localStorage.removeItem(enabled)
    } catch {}
}

export async function offlineHome(error: unknown) {
  if (
    !(error instanceof TypeError) ||
    !available ||
    !navigator.serviceWorker.controller ||
    new URL(navigator.serviceWorker.controller.scriptURL).pathname !== worker ||
    new URLSearchParams(location.hash.slice(1)).has('room') ||
    new URLSearchParams(location.hash.slice(1)).has('folder') ||
    new URLSearchParams(location.search).has('fromHome') ||
    !(await current())
  )
    throw error
  document.documentElement.dataset.formaOffline = 'true'
  return { hosted: false }
}

export async function plan(): Promise<Pack> {
  const response = await fetch('/forma-pack.json', {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  })
  if (!response.ok) throw Error('Open the built local studio, then try again.')
  const pack = (await response.json()) as Pack
  if (
    !/^[a-f0-9]{64}$/.test(pack.version) ||
    !Array.isArray(pack.files) ||
    !pack.files.length ||
    !pack.files.every(
      ([url, size, digest]) =>
        asset.test(url) &&
        !url.includes('..') &&
        Number.isSafeInteger(size) &&
        size > 0 &&
        /^sha256-[a-zA-Z0-9+/]{43}=$/.test(digest),
    ) ||
    pack.files.reduce((a, f) => a + f[1], 0) !== pack.bytes ||
    !pack.files.some((x) => x[0] === '/index.html')
  )
    throw Error('Invalid offline pack. Rebuild the local studio.')
  return pack
}

async function localOnly(signal: AbortSignal) {
  const status = await fetch('/api/home', {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal,
  })
  if (!status.ok || (await status.json()).hosted !== false)
    throw Error('Offline packs require local Studio without hosted accounts.')
}

async function clearPacks(keep?: string) {
  const names = await caches.keys()
  await Promise.all(names.filter((n) => cacheName.test(n) && n !== keep).map((n) => caches.delete(n)))
}

// A tab may close without reaching prepare()'s catch. Reclaim only
// orphan staging packs, under the same cross-tab lock as install/remove.
// A valid active pointer remains authoritative even if account mode changed.
async function reclaim() {
  if (!(await caches.keys()).some((n) => cacheName.test(n))) return
  const state = await caches.open(namespace)
  const active = await (await state.match(marker))?.text()
  if (active && !cacheName.test(active)) throw Error('Offline pack metadata is unavailable.')
  await clearPacks(active)
}
export const inspectInstallation = () =>
  exclusive(async () => {
    await reclaim()
    return current()
  })

export const prepare = (pack: Pack, signal: AbortSignal, progress: (done: number) => void) =>
  exclusive(async () => {
    await localOnly(signal)
    await reclaim()
    signal.throwIfAborted()
    const space = await navigator.storage?.estimate()
    if (space?.quota && space.quota - (space.usage ?? 0) < pack.bytes)
      throw Error('Not enough storage for another copy. Your current pack is unchanged.')
    const prior = await navigator.serviceWorker.getRegistration('/')
    if (
      prior &&
      [prior.active, prior.waiting, prior.installing].some(
        (w) => w && new URL(w.scriptURL).pathname !== worker,
      )
    )
      throw Error('A different app manages this address. Use an unused port for Studio.')
    const name = 'forma-static-' + crypto.randomUUID()
    const state = await caches.open(namespace)
    const cache = await caches.open(name)
    let done = 0
    try {
      // Each request is pinned to the release digest. Mixed builds, failed
      // downloads and cancellations never replace a complete installed pack.
      for (let start = 0; start < pack.files.length; start += 16) {
        signal.throwIfAborted()
        const batch = pack.files.slice(start, start + 16)
        await cache.addAll(
          batch.map(
            ([url, , integrity]) =>
              new Request(url, {
                integrity,
                credentials: 'omit',
                cache: 'no-store',
                redirect: 'error',
                signal,
              }),
          ),
        )
        done += batch.reduce((sum, [, size]) => sum + size, 0)
        progress(done)
      }
      await localOnly(signal)
      const registration = await navigator.serviceWorker.register(worker, {
        scope: '/',
        updateViaCache: 'none',
      })
      const ready = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => {
          const timeout = setTimeout(
            () =>
              reject(Error('Offline worker activation timed out. Close other Studio tabs and try again.')),
            15000,
          )
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timeout)
              reject(signal.reason)
            },
            { once: true },
          )
        }),
      ])
      if (
        ready.scope !== registration.scope ||
        !ready.active ||
        new URL(ready.active.scriptURL).pathname !== worker
      )
        throw Error('Could not activate the offline studio.')
      signal.throwIfAborted()
      localStorage.setItem(enabled, 'yes')
      await state.put(
        marker,
        new Response(name, {
          headers: { 'X-Pack-Version': pack.version, 'X-Pack-Size': String(pack.bytes) },
        }),
      )
    } catch (error) {
      await caches.delete(name)
      throw error
    }
    await clearPacks(name).catch(() => {})
  })

export const removePack = () =>
  exclusive(async () => {
    localStorage.removeItem(enabled)
    const state = await caches.open(namespace)
    await state.delete(marker)
    await clearPacks()
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (registration?.active && new URL(registration.active.scriptURL).pathname === worker)
      await registration.unregister()
  })
