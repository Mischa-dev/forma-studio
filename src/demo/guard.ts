import { notInDemo } from './flag'

/**
 * Whether the demo may ask for this address. It reads its own files and things
 * made in this page, and never sends anything: no uploads, no server, no other site.
 */
export function allowed(address: string, method: string, page: string) {
  const url = new URL(address, page)
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true
  return (
    url.origin === new URL(page).origin &&
    /^(GET|HEAD)$/i.test(method) &&
    !url.search &&
    !/^\/(api|auth)(\/|$)/.test(url.pathname)
  )
}

/** Refuse every other request before it leaves. The page's security policy is the second lock. */
export function guardNetwork() {
  const fetchFile = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined
    const address = request ? request.url : String(input)
    if (!allowed(address, init?.method ?? request?.method ?? 'GET', location.href)) throw Error(notInDemo)
    return fetchFile(input, init)
  }
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: [string, string | URL]) {
    if (!allowed(String(args[1]), args[0], location.href)) throw Error(notInDemo)
    return Reflect.apply(open, this, args)
  }
  navigator.sendBeacon = () => false
  window.WebSocket = class {
    constructor() {
      throw Error(notInDemo)
    }
  } as unknown as typeof WebSocket
}
