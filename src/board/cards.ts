import { type Item } from '../suite/model'
import { rgb } from '../suite/media'

/** Readable text color for a card. */
export function contrast(c: string) {
  const [r, g, b] = rgb(c)
  return 0.299 * r + 0.587 * g + 0.114 * b > 148 ? '#212027' : '#eef1f8'
}
export function webURL(v: string) {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : undefined
  } catch {
    return
  }
}
export const domainOf = (i: Item) => webURL(i.url || '')?.hostname.replace(/^www\./, '') || ''
