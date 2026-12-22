import type { Item } from '../suite/model'
import { openLink } from '../suite/LinksPanel'
import { projectOf } from './live'
import { webURL } from './cards'

/** Open what a card stands for: a Forma project or a website. */
export function openCard(i: Item) {
  const row = projectOf(i)
  if (row) return void openLink(row)
  const url = webURL(i.url || '')
  if (url) window.open(url.href, '_blank', 'noopener,noreferrer')
}
