/**
 * Start a worker in a small page of its own. The server marks that page as
 * isolated, so the worker can use several processor cores.
 */
export async function openRoom(worker: string, signal?: AbortSignal) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = '/models/room.html'
  const ready = new Promise<void>((resolve, reject) => {
    const done = (fn: () => void) => {
      clearTimeout(timer)
      window.removeEventListener('message', hear)
      signal?.removeEventListener('abort', stop)
      fn()
    }
    const hear = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data?.room) done(resolve)
    }
    const stop = () => done(() => reject(signal!.reason))
    const timer = setTimeout(
      () =>
        done(() =>
          reject(Error('Forma couldn’t load what it needs to recognize pictures. Reload and try again.')),
        ),
      20000,
    )
    window.addEventListener('message', hear)
    signal?.addEventListener('abort', stop)
  })
  document.body.append(frame)
  try {
    await ready
  } catch (e) {
    frame.remove()
    throw e
  }
  const { port1, port2 } = new MessageChannel()
  frame.contentWindow!.postMessage({ worker }, location.origin, [port2])
  // A worker that can't start never answers, so its page says so instead.
  const failed = (e: MessageEvent) => {
    if (e.source === frame.contentWindow && e.data?.failed)
      port1.dispatchEvent(new MessageEvent('message', { data: { id: 0, error: '' } }))
  }
  window.addEventListener('message', failed)
  const close = () => {
    window.removeEventListener('message', failed)
    port1.close()
    // Its worker ends with it.
    frame.remove()
  }
  return { port: port1, close }
}
