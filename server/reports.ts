import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { validID } from '../src/suite/model'

// Problem reports become Bug tasks in one Agent Workspace project. The token
// stays on this server: the browser only learns the name of the project.
const requestLimit = 12 * 1024 * 1024
const hourlyLimit = 20
const audio: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
}
const accepted: [field: string, name: string, types: Record<string, string>][] = [
  ['voice', 'voice-note', audio],
  ['sound', 'forma-sound', audio],
  ['picture', 'picture', { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }],
]

function settings() {
  const token = process.env.FORMA_WORKSPACE_TOKEN?.trim()
  const address = process.env.FORMA_WORKSPACE_URL?.trim()
  if (!token || !address) return
  const url = new URL(address)
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1')
    throw Error('FORMA_WORKSPACE_URL must start with https://')
  return { token, url, project: process.env.FORMA_WORKSPACE_PROJECT?.trim() || 'FORMA' }
}
// Read once, so a wrong address stops the server at startup, not a report.
const workspace = settings()
export const reportProject = workspace?.project

class Refused extends Error {}
async function call<T>(operation: string, args: object): Promise<T> {
  const { token, url } = workspace!
  let res: Response
  try {
    res = await fetch(new URL('/api/public/v1/' + operation, url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(30000),
    })
  } catch {
    throw new Refused('Agent Workspace could not be reached.')
  }
  const data = (await res.json().catch(() => ({}))) as { outcome?: string; value?: T }
  if (res.ok && data.outcome === 'ok' && data.value) return data.value
  // The owner reads the reason in the server log. It never holds the token.
  console.error('Problem report: ' + operation + ' answered ' + res.status, JSON.stringify(data).slice(0, 400))
  throw new Refused(
    res.status === 401 || res.status === 403
      ? 'Agent Workspace did not accept this studio’s access token.'
      : 'Agent Workspace could not take the report.',
  )
}
async function attach(taskId: string, name: string, type: string, data: Buffer) {
  const link = await call<{ uploadId: string; url: string; headers?: Record<string, string> }>(
    'file_upload_start',
    {
      taskId,
      name,
      contentType: type,
      size: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    },
  )
  const sent = await fetch(new URL(link.url, workspace!.url), {
    method: 'PUT',
    headers: link.headers,
    body: new Uint8Array(data),
    signal: AbortSignal.timeout(60000),
  }).catch(() => undefined)
  await sent?.body?.cancel()
  if (!sent?.ok) throw new Refused('A recording or picture did not reach Agent Workspace.')
  await call('file_upload_finish', { uploadId: link.uploadId })
}

function parseDetails(value: unknown): [string, string][] | undefined {
  if (typeof value !== 'string' || value.length > 40000) return
  try {
    const data: unknown = JSON.parse(value)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return
    const rows = Object.entries(data)
    if (rows.length > 40 || rows.some(([k, v]) => k.length > 60 || typeof v !== 'string' || v.length > 2000))
      return
    return rows
  } catch {}
}
export function describeReport(message: string, rows: [string, string][], from: string, extras: string[]) {
  const line = message.split('\n')[0].trim()
  const where = rows.find(([key]) => key === 'Where')?.[1] || 'Forma'
  const title =
    where + ': ' + (line ? (line.length > 110 ? line.slice(0, 109) + '…' : line) : 'problem report, see attachments')
  // The details are quoted as code so that nothing in them turns into markup.
  const details = rows.map(([key, value]) => key + ': ' + value).join('\n')
  const fence = '`'.repeat(Math.max(3, ...(details.match(/`+/g) ?? []).map((run) => run.length + 1)))
  return {
    title,
    description: [
      message || 'No written description. Listen to the recording or open the picture attached to this task.',
      'Reported from Forma' + (from ? ' by ' + from : '') + (extras.length ? ' with ' + extras.join(', ') : '') + '.',
      fence + '\n' + details + '\n' + fence,
    ].join('\n\n'),
  }
}

// What already arrived for a report, so a retry only sends the rest.
type Progress = { taskId: string; done: Set<string>; busy: boolean; at: number }
const progress = new Map<string, Progress>()
const recent = new Map<string, number[]>()

export async function reports(
  req: IncomingMessage,
  user: string,
  reply: (data: unknown, status?: number) => void,
) {
  if (!workspace) return reply({ error: 'This studio saves reports as files.' }, 404)
  if (req.method !== 'POST') return reply({}, 405)
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    // Read a little past the limit without storing it, so the answer arrives.
    if (length <= requestLimit) chunks.push(chunk)
    else if (length > requestLimit * 3) return void req.destroy()
  }
  if (length > requestLimit)
    return reply({ error: 'This report is too large to send. Shorten a recording and try again.' }, 413)
  const form = await new Response(Buffer.concat(chunks), {
    headers: { 'Content-Type': String(req.headers['content-type']) },
  }).formData()
  const id = form.get('id'),
    text = form.get('message')
  const message = typeof text === 'string' ? text.trim() : ''
  const rows = parseDetails(form.get('details'))
  const parts: { name: string; type: string; data: Buffer }[] = []
  for (const [field, name, types] of accepted) {
    const file = form.get(field)
    if (!file) continue
    if (typeof file === 'string' || !file.size || !Object.hasOwn(types, file.type))
      return reply({ error: 'One attachment has a format Forma cannot send.' }, 400)
    parts.push({
      name: name + '.' + types[file.type],
      type: file.type,
      data: Buffer.from(await file.arrayBuffer()),
    })
  }
  if (!validID(id) || !rows || message.length > 5000 || (!message && !parts.length))
    return reply({ error: 'Describe the problem, or add a recording or picture.' }, 400)

  const now = Date.now(),
    key = user + ':' + id
  for (const [name, entry] of progress) if (now - entry.at > 3600000 && !entry.busy) progress.delete(name)
  let entry = progress.get(key)
  if (entry?.busy) return reply({ error: 'This report is still being sent.' }, 409)
  if (!entry) {
    const times = (recent.get(user) ?? []).filter((at) => now - at < 3600000)
    if (times.length >= hourlyLimit)
      return reply({ error: 'This studio has sent many reports this hour.' }, 429)
    recent.set(user, [...times, now])
    progress.set(key, (entry = { taskId: '', done: new Set(), busy: false, at: now }))
  }
  entry.busy = true
  try {
    entry.taskId ||= (
      await call<{ taskId: string }>('task_create', {
        spaceId: workspace.project,
        type: 'Bug',
        ...describeReport(message, rows, user === 'Guest' ? '' : user, parts.map((p) => p.name)),
        clientRequestId: 'forma-report-' + id,
      })
    ).taskId
    for (const { name, type, data } of parts) {
      if (entry.done.has(name)) continue
      await attach(entry.taskId, name, type, data)
      entry.done.add(name)
    }
    reply({ sent: true })
  } catch (e) {
    if (!(e instanceof Refused)) console.error('Problem report failed', e)
    reply({ error: e instanceof Refused ? e.message : 'The report could not be sent.' }, 502)
  } finally {
    entry.busy = false
  }
}
