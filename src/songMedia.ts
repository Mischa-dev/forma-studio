import { nano } from './suite/model'
import type { Project } from './model'

// On this device, a song and its recordings are separate rows. The song row
// holds "media:<id>" where the editor holds embedded audio, so an ordinary
// edit rewrites only the small part. Nothing outside device storage ever sees
// these references: exports, sessions and the editor use the original audio.
export type StoredMedia = { head: string; data: Blob } | { text: string }
export type StoredSong = { song: Project }
const reference = 'media:'
const embedded = /^data:[^,]*,/i
export const mediaKey = (owner: string, id: string) => owner + ':media:' + id
const mediaRange = (owner: string) => IDBKeyRange.bound(mediaKey(owner, ''), mediaKey(owner, '\uffff'))

function swapAudio(value: unknown, swap: (audio: string) => string): unknown {
  if (Array.isArray(value))
    return value.some((v) => v && typeof v === 'object') ? value.map((v) => swapAudio(v, swap)) : value
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      key === 'audio' && typeof v === 'string' ? swap(v) : swapAudio(v, swap),
    ]),
  )
}

// An id always means the same audio, in every song and version on the device.
// Forgetting one is safe: that audio is stored again under a new id.
const known = new Map<string, string>()
const placeholders = new Map<string, string>()
const knownLimit = 384 * 1024 * 1024
let knownSize = 0
function remember(audio: string, id: string) {
  if (known.delete(audio)) knownSize -= audio.length
  known.set(audio, id)
  knownSize += audio.length
}
// Release audio from songs opened earlier, never from the one in hand.
function forgetOthers(current: { has: (audio: string) => boolean }) {
  for (const audio of known.keys()) {
    if (knownSize <= knownLimit) break
    if (current.has(audio)) continue
    known.delete(audio)
    knownSize -= audio.length
  }
}

/** The ids of a stored song's recordings. */
export function mediaIn(song: Project) {
  const ids = new Set<string>()
  swapAudio(song, (audio) => {
    if (audio.startsWith(reference)) ids.add(audio.slice(reference.length))
    return audio
  })
  return [...ids]
}

export function detach(project: Project) {
  const media = new Map<string, string>()
  const ids = new Map<string, string>()
  const song = swapAudio(project, (audio) => {
    if (!embedded.test(audio)) return audio
    let id = ids.get(audio)
    if (!id) {
      id = placeholders.get(audio) ?? known.get(audio) ?? nano()
      ids.set(audio, id)
      media.set(id, audio)
      if (!placeholders.has(audio)) remember(audio, id)
    }
    return reference + id
  }) as Project
  forgetOthers(ids)
  return { song, media }
}

export async function pack(audio: string): Promise<StoredMedia> {
  const head = embedded.exec(audio)![0]
  const encoded = audio.length - head.length
  const padding = audio.endsWith('==') ? 2 : audio.endsWith('=') ? 1 : 0
  try {
    if (!/;base64,$/i.test(head)) return { text: audio }
    const data = await (await fetch(audio)).blob()
    // Anything that would not come back exactly is kept as it was.
    return data.size === (encoded / 4) * 3 - padding ? { head, data } : { text: audio }
  } catch {
    return { text: audio }
  }
}

function base64(data: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const url = reader.result as string
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(data)
  })
}

// A short silent recording, unique to one id. It stands in for audio the
// browser cannot return, and saves back as the original reference, so the
// stored row is neither overwritten nor cleaned up.
function silence(id: string) {
  const note = id.padEnd(32).slice(0, 32)
  const bytes = new Uint8Array(44 + 882 + 8 + 32)
  const view = new DataView(bytes.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 44100, true)
  view.setUint32(28, 88200, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, 882, true)
  text(926, 'junk')
  view.setUint32(930, 32, true)
  text(934, note)
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes))
}

// Read the recordings in the transaction that read the song, so another tab
// can't replace them in between.
export function readMedia(store: IDBObjectStore, owner: string, song: Project) {
  const rows = new Map<string, StoredMedia | undefined>()
  swapAudio(song, (audio) => {
    const id = audio.startsWith(reference) ? audio.slice(reference.length) : ''
    if (id && !rows.has(id)) {
      rows.set(id, undefined)
      const request = store.get(mediaKey(owner, id))
      request.onsuccess = () => rows.set(id, request.result)
      request.onerror = (e) => {
        // One damaged recording must not make the rest of the song unreadable.
        e.preventDefault()
        e.stopPropagation()
      }
    }
    return audio
  })
  return rows
}

export async function attach(song: Project, rows: Map<string, StoredMedia | undefined>): Promise<Project> {
  const audio = new Map<string, string>()
  await Promise.all(
    [...rows].map(async ([id, row]) => {
      try {
        if (!row) throw Error('A recording is missing from this song. Look in Version history for a copy that still has it.')
        const value = 'text' in row ? row.text : row.head + (await base64(row.data))
        remember(value, id)
        audio.set(id, value)
      } catch {
        const value = silence(id)
        placeholders.set(value, id)
        audio.set(id, value)
      }
    }),
  )
  forgetOthers(new Set(audio.values()))
  return swapAudio(song, (v) => audio.get(v.slice(reference.length)) ?? v) as Project
}

export function unreadable(project: Project) {
  const lost = new Set<string>()
  if (placeholders.size)
    swapAudio(project, (audio) => {
      if (placeholders.has(audio)) lost.add(audio)
      return audio
    })
  return lost.size
}
// Write a song with its recordings. The transaction decides the owner, then
// calls `store` to commit both together. Most saves find every recording in
// place and finish in one pass. New audio is converted between passes because
// a transaction can't stay open while that happens.
export type StoreMedia = (
  media: IDBObjectStore,
  owner: string,
  // Ids to keep besides this song's. Omit `keep` to leave other rows alone.
  keep: Set<string> | undefined,
  commit: () => void,
) => void
export async function writeSong<T>(
  project: Project,
  run: (song: Project, ids: string[], store: StoreMedia) => Promise<T>,
) {
  const { song, media } = detach(project)
  const ready = new Map<string, StoredMedia>()
  for (;;) {
    const missing: string[] = []
    const result = await run(song, [...media.keys()], (files, owner, keep, commit) => {
      const request = files.getAllKeys(mediaRange(owner))
      request.onsuccess = () => {
        const present = new Set(request.result as string[])
        for (const id of media.keys())
          if (!present.has(mediaKey(owner, id)) && !ready.has(id)) missing.push(id)
        if (missing.length) return
        for (const [id, row] of ready)
          if (!present.has(mediaKey(owner, id))) files.put(row, mediaKey(owner, id))
        if (keep)
          for (const key of present) {
            const id = key.slice(mediaKey(owner, '').length)
            if (!media.has(id) && !keep.has(id)) files.delete(key)
          }
        commit()
      }
    })
    if (!missing.length) return result
    await Promise.all(missing.map(async (id) => ready.set(id, await pack(media.get(id)!))))
  }
}
