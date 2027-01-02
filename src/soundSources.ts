import { percussion } from './percussion'
import { demo } from './demo/flag'
export interface Sound {
  id: string
  name: string
  pack: string
  kind: 'loop' | 'sample'
  category: string
  tags: string[]
  bpm?: number
  key?: string
  url: string
  credit: string
  license: string
  source: string
}

interface Page {
  items: Sound[]
  more: boolean
}

let bundled: Promise<Sound[]> | undefined
export async function getSounds(): Promise<Sound[]> {
  bundled ??= loadSounds().catch((err) => {
    bundled = undefined
    throw err
  })
  return [...(await bundled)]
}
async function loadSounds(): Promise<Sound[]> {
  const res = await fetch('/sounds/catalog.json')
  if (!res.ok) throw new Error('The built-in sounds couldn’t be loaded. Check your connection, then try again.')
  return [...(await res.json()), ...percussion]
}

export async function onlineEnabled(): Promise<boolean> {
  if (demo) return false
  try {
    const res = await fetch('/api/freesound')
    return res.ok && (await res.json()).enabled === true
  } catch {
    return false
  }
}

export async function searchOnline(query: string, page = 1): Promise<Page> {
  const response = await fetch('/api/freesound/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, page }),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(result.error || 'Freesound is unavailable. Try the bundled sounds.')
  }
  return response.json()
}

export async function fetchSound(sound: Sound): Promise<Blob> {
  if (!/^\/(?:sounds\/[\w-]+\.(?:mp3|flac|ogg|wav)|api\/freesound\/previews\/\d+)$/.test(sound.url)) {
    throw new Error('Unknown sound source.')
  }
  const response = await fetch(sound.url, { redirect: 'error' })
  if (response.status === 410) throw new Error('Preview expired. Search again to refresh it.')
  if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) {
    throw new Error('Could not load this sound. Try another sample.')
  }
  return response.blob()
}
