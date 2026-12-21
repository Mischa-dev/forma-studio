import { home } from '../home'
import { names, kinds, type Workspace } from '../suite/model'
import { soundDetails } from './sound'
import { onFault } from '../explain'

export type PartKind = 'voice' | 'sound' | 'picture'
export type Parts = Partial<Record<PartKind, Blob>>
export type Details = Record<string, string>
export const messageLimit = 5000

/** Open the report panel from any menu, header or command list. */
export const openReport = () => window.dispatchEvent(new Event('forma:report'))

// Only the messages of recent errors, in memory, so a report made after a
// failure can say what failed.
const errors: string[] = []
export function watchErrors() {
  const add = (value: unknown) => {
    const text = (value instanceof Error ? value.name + ': ' + value.message : String(value)).slice(0, 300)
    errors.push(new Date().toLocaleTimeString() + ' ' + text)
    if (errors.length > 5) errors.shift()
  }
  onFault(add)
  window.addEventListener('error', (e) => add(e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => add(e.reason))
}

let project: (() => Details) | undefined
/** The open workspace describes its project. Returns a cleanup. */
export function describeProject(describe: () => Details) {
  project = describe
  return () => {
    if (project === describe) project = undefined
  }
}

function place() {
  const query = new URLSearchParams(location.search),
    hash = new URLSearchParams(location.hash.slice(1))
  const kind = kinds.find((k) => query.has(k) || hash.has(k))
  const app: Workspace | undefined = kind ?? (query.has('studio') || hash.has('room') ? 'studio' : undefined)
  return app ? names[app] : 'Studio home'
}
export function collectDetails(): Details {
  const build = document
    .querySelector<HTMLScriptElement>('script[type=module][src*="/assets/"]')
    ?.src.split('/')
    .at(-1)
  const details: Details = {
    Where: place(),
    ...project?.(),
    ...soundDetails(),
    Version: 'Forma 4.0' + (build ? ' (' + build + ')' : ''),
    Browser: navigator.userAgent,
    Window: innerWidth + ' × ' + innerHeight + ' at ' + devicePixelRatio + 'x',
    'Processor cores': String(navigator.hardwareConcurrency || 'Unknown'),
    ...(errors.length ? { 'Recent errors': errors.join('\n') } : {}),
  }
  return Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.slice(0, 2000)]))
}

export function reportText(message: string, details: Details, from = '', when = Date.now()) {
  return [
    'Forma problem report',
    new Date(when).toLocaleString() + (from ? ' from ' + from : ''),
    '',
    message || 'No written description. See the attached recording or picture.',
    '',
    ...Object.entries(details).map(([key, value]) => key + ': ' + value),
    '',
  ].join('\n')
}

const extensions: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const titles: Record<PartKind, string> = { voice: 'voice-note', sound: 'forma-sound', picture: 'picture' }
const plain = (blob: Blob) => blob.type.split(';')[0]
export function reportFiles(text: string, parts: Parts) {
  return [
    new File([text], 'report.txt', { type: 'text/plain' }),
    ...Object.entries(parts).map(
      ([kind, blob]) =>
        new File([blob], titles[kind as PartKind] + '.' + (extensions[plain(blob)] || 'bin'), {
          type: plain(blob),
        }),
    ),
  ]
}
export async function packReport(text: string, parts: Parts) {
  const { zipSync } = await import('fflate')
  const files: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (const file of reportFiles(text, parts))
    files[file.name] = [new Uint8Array(await file.arrayBuffer()), { level: 0 }]
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

export const canSend = () => !!home.reportProject
/** The id stays the same across retries, so a report never becomes two tasks. */
export async function sendReport(id: string, message: string, details: Details, parts: Parts) {
  const form = new FormData()
  form.set('id', id)
  form.set('message', message)
  form.set('details', JSON.stringify(details))
  for (const [kind, blob] of Object.entries(parts)) form.set(kind, new Blob([blob], { type: plain(blob) }), kind)
  const res = await fetch('/api/reports', { method: 'POST', headers: { 'X-Forma': 'studio' }, body: form })
  if (res.status === 401) throw Error('You were signed out.')
  const value = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(value.error || 'The report could not be sent.')
}
