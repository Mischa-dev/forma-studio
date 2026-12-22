import { agenda, agendaTables, indexPlan } from './agenda'
import { shelfMedia } from './shelf'
import { rangeFor } from './stream'
import type { DatabaseSync } from 'node:sqlite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdirSync, createReadStream } from 'node:fs'
import { open, rename, unlink, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'
import { mediaMimes, fontMimes, fontLimit, filesOf, docSchema, validID, type Doc } from '../src/suite/model'

type DB = DatabaseSync
type Access = (id: string, user: string) => boolean
const chunkLimit = 5 * 1024 * 1024,
  docLimit = 12 * 1024 * 1024

export function visualTables(db: DB, dir: string) {
  agendaTables(db)
  mkdirSync(join(dir, 'media'), { recursive: true, mode: 0o700 })
  db.exec(`CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, kind TEXT, name TEXT, updated INTEGER, revision INTEGER, spec TEXT, dimensions TEXT);
 CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, uploader TEXT, bytes INTEGER, mime TEXT, uploaded INTEGER);
 CREATE TABLE IF NOT EXISTS attachments(doc TEXT, source TEXT, PRIMARY KEY(doc,source));
 CREATE TABLE IF NOT EXISTS checkpoints(seq INTEGER PRIMARY KEY, doc TEXT, author TEXT, title TEXT, created INTEGER, spec TEXT);
 CREATE INDEX IF NOT EXISTS versions_by_doc ON checkpoints(doc,seq);`)
}
export function isVisual(db: DB, id: string) {
  return !!db.prepare('SELECT 1 FROM documents WHERE id=?').get(id)
}
function read(db: DB, id: string) {
  const row = db.prepare('SELECT revision,spec FROM documents WHERE id=?').get(id)
  if (!row) throw Error('Missing document')
  return { revision: Number(row.revision), doc: JSON.parse(String(row.spec)) as Doc }
}
function commit(
  db: DB,
  user: string,
  id: string,
  revision: number,
  doc: Doc,
  folder?: number,
  copyOf?: string,
  batch = false,
  imports?: Map<string, string>,
) {
  const json = JSON.stringify(doc)
  if (Buffer.byteLength(json) > docLimit)
    throw Error('Project is larger than 12 MB without media. Flatten a layer or shorten the timeline.')
  const now = Date.now()
  if (!batch) db.exec('BEGIN IMMEDIATE')
  try {
    if (!revision) {
      if (db.prepare('SELECT 1 FROM songs WHERE id=?').get(id))
        throw Error('Name conflict. Reopen the editor.')
      let destination = 0
      if (folder && Number.isSafeInteger(folder)) {
        if (!db.prepare('SELECT 1 FROM folders WHERE id=? AND (owner=? OR guest=?)').get(folder, user, user))
          throw Error('Folder unavailable. Save to your own library.')
        destination = folder
      }
      db.prepare('INSERT INTO details(song,owner,editor,folder) VALUES(?,?,?,?)').run(
        id,
        user,
        user,
        destination,
      )
    }
    const linked = db.prepare('SELECT 1 FROM attachments WHERE doc=? AND source=?')
    const asset = db.prepare('SELECT bytes,mime,uploader FROM media WHERE id=?')
    const attach = db.prepare('INSERT OR IGNORE INTO attachments(doc,source) VALUES(?,?)')
    for (const src of filesOf(doc)) {
      if (src.builtin) continue
      const file = asset.get(src.id)
      // Reuse immutable media in a new document without a network round-trip.
      // Source access was checked by the same synchronous request below.
      const from = imports?.get(src.id)
      if (
        !file ||
        file.bytes !== src.bytes ||
        file.mime !== src.mime ||
        !(file.uploader === user || linked.get(copyOf || id, src.id) || (from && linked.get(from, src.id)))
      )
        throw Error('A media upload has not finished. Retry the save.')
      attach.run(id, src.id)
    }
    db.prepare(
      `INSERT INTO documents VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated=excluded.updated,revision=excluded.revision,spec=excluded.spec,dimensions=excluded.dimensions`,
    ).run(
      id,
      doc.kind,
      doc.name,
      now,
      revision + 1,
      json,
      doc.width + ' × ' + doc.height + (doc.kind === 'video' ? ' · ' + doc.fps + ' fps' : ''),
    )
    indexPlan(db, id, doc)
    db.prepare('UPDATE details SET editor=? WHERE song=?').run(user, id)
    if (!batch) db.exec('COMMIT')
  } catch (e) {
    if (!batch) db.exec('ROLLBACK')
    throw e
  }
  if (!batch) notify(id)
  return { revision: revision + 1 }
}
export function copyVisual(db: DB, user: string, id: string) {
  const doc = read(db, id).doc,
    copy = randomBytes(16).toString('hex')
  commit(db, user, copy, 0, { ...doc, name: doc.name.slice(0, 230) + ' (private copy)' }, 0, id)
  return { id: copy, kind: doc.kind }
}
async function bytes(req: IncomingMessage, max: number) {
  const chunks: Buffer[] = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > max) throw Error('Request too large.')
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}
function reply(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
  res.end(JSON.stringify(value))
}
// A live link replaces its render each time the source changes. Free the ones
// this person uploaded that no project, version or shelf shows any more.
async function retire(db: DB, dir: string, user: string, id: string, sources: string[]) {
  const mine = db.prepare('SELECT 1 FROM media WHERE id=? AND uploader=?')
  const elsewhere = db.prepare(
    `SELECT 1 FROM attachments WHERE source=$source AND doc<>$id UNION ALL SELECT 1 FROM shelf WHERE id=$source`,
  )
  const shown = db.prepare(
    `SELECT 1 FROM documents WHERE id=$id AND instr(spec,$source) UNION ALL
    SELECT 1 FROM checkpoints WHERE doc=$id AND instr(spec,$source)`,
  )
  let freed = 0
  for (const source of sources) {
    if (!mine.get(source, user) || elsewhere.get({ source, id }) || shown.get({ source, id })) continue
    db.prepare('DELETE FROM attachments WHERE doc=? AND source=?').run(id, source)
    db.prepare('DELETE FROM media WHERE id=?').run(source)
    await unlink(join(dir, 'media', source)).catch(() => {})
    freed++
  }
  return freed
}
export async function documents(
  db: DB,
  dir: string,
  req: IncomingMessage,
  res: ServerResponse,
  user: string,
  can: Access,
) {
  if (req.method !== 'POST') return reply(res, {}, 405)
  const input = JSON.parse((await bytes(req, docLimit + 65536)).toString())
  if (input.action === 'agenda') {
    const data = agenda(db, user, can, input)
    return data ? reply(res, data) : reply(res, { error: 'Invalid board list.' }, 400)
  }
  if (input.action === 'release') {
    const { entries, folder } = input
    if (
      !Array.isArray(entries) ||
      !entries.length ||
      entries.length > 4 ||
      !Number.isSafeInteger(folder) ||
      folder < 0
    )
      return reply(res, { error: 'Choose one to four projects.' }, 400)
    const batch: { id: string; doc: Doc }[] = []
    for (const entry of entries) {
      if (!validID(entry?.id) || batch.some((e) => e.id === entry.id) || isVisual(db, entry.id))
        return reply(res, { error: 'Create these projects with new IDs.' }, 409)
      const parsed = docSchema.safeParse(entry.doc)
      if (!parsed.success) return reply(res, { error: 'Invalid release document.' }, 400)
      batch.push({ id: entry.id, doc: parsed.data })
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of batch) commit(db, user, row.id, 0, row.doc, folder, undefined, true)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      return reply(
        res,
        { error: e instanceof Error && e.message.length < 115 ? e.message : 'Could not save the release.' },
        400,
      )
    }
    for (const row of batch) notify(row.id)
    return reply(res, { saved: batch.length })
  }
  const { id, action, revision } = input
  if (!validID(id)) return reply(res, { error: 'Invalid document.' }, 400)
  const row = db.prepare('SELECT kind,revision FROM documents WHERE id=?').get(id)
  if (row ? !can(id, user) : action !== 'save' || revision !== 0)
    return reply(res, { error: 'Project unavailable.' }, 403)
  if (action === 'retire') {
    const { sources } = input
    if (!row || !Array.isArray(sources) || sources.length > 500 || !sources.every(validID))
      return reply(res, { error: 'Invalid media list.' }, 400)
    return reply(res, { freed: await retire(db, dir, user, id, sources) })
  }
  if (action === 'load') return reply(res, revision === row?.revision ? { revision } : read(db, id))
  if (action === 'save') {
    if (revision !== (row?.revision ?? 0)) return reply(res, { conflict: true, ...read(db, id) })
    const parsed = docSchema.safeParse(input.doc)
    if (!parsed.success || (row && row.kind !== parsed.data.kind))
      return reply(res, { error: 'Invalid project data. Check the layer sizes, timing and sources.' }, 400)
    const imports = new Map<string, string>()
    if (input.imports) {
      const links = db.prepare('SELECT 1 FROM attachments WHERE doc=? AND source=?')
      const checked = new Set<string>()
      for (const src of filesOf(parsed.data)) {
        const from = input.imports[src.id]
        if (!from || src.builtin) continue
        if (!validID(from) || (!checked.has(from) && !can(from, user)) || !links.get(from, src.id))
          return reply(
            res,
            { error: 'Source media is no longer available. Undo the import or restore access.' },
            409,
          )
        checked.add(from)
        imports.set(src.id, from)
      }
    }
    try {
      return reply(res, commit(db, user, id, revision, parsed.data, input.folder, undefined, false, imports))
    } catch (e) {
      return reply(
        res,
        {
          error:
            e instanceof Error && e.message.length < 115
              ? e.message
              : 'Unable to save. Check the available server storage.',
        },
        400,
      )
    }
  }
  if (action === 'snapshot') {
    if (typeof input.title !== 'string' || !input.title.trim())
      return reply(res, { error: 'Name this version.' }, 400)
    db.prepare(
      'INSERT INTO checkpoints(doc,author,title,created,spec) SELECT id,?,?,?,spec FROM documents WHERE id=?',
    ).run(user, input.title.slice(0, 80), Date.now(), id)
    db.prepare(
      'DELETE FROM checkpoints WHERE doc=? AND seq NOT IN (SELECT seq FROM checkpoints WHERE doc=? ORDER BY seq DESC LIMIT 20)',
    ).run(id, id)
  }
  if (action === 'versions' || action === 'snapshot')
    return reply(
      res,
      db.prepare('SELECT seq,author,title,created FROM checkpoints WHERE doc=? ORDER BY seq DESC').all(id),
    )
  if (action === 'readVersion') {
    const item = db.prepare('SELECT spec FROM checkpoints WHERE doc=? AND seq=?').get(id, input.seq)
    return item
      ? reply(res, JSON.parse(String(item.spec)))
      : reply(res, { error: 'Version no longer available.' }, 404)
  }
  return reply(res, {}, 400)
}

// Transfer media in small requests. A reconnect only needs the unfinished chunks.
// An uploaded file is never served by its upload ID alone.
const writing = new Set<string>()
export async function media(
  db: DB,
  dir: string,
  req: IncomingMessage,
  res: ServerResponse,
  user: string,
  can: Access,
  path: string,
) {
  const parts = path.split('/'),
    source = parts.at(-1)
  if (!validID(source)) return reply(res, {}, 400)
  const file = join(dir, 'media', source)
  if (req.method === 'POST' && parts.length === 4) {
    const total = Number(req.headers['x-file-size']),
      offset = Number(req.headers['x-file-offset']),
      mime = String(req.headers['x-file-mime'])
    if (
      !(mediaMimes.has(mime) || (fontMimes.has(mime) && total <= fontLimit)) ||
      !Number.isSafeInteger(total) ||
      total < 1 ||
      total > 2147483648 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset >= total
    )
      return reply(res, { error: 'Unsupported format or file size.' }, 400)
    const data = await bytes(req, chunkLimit)
    if (!data.length || offset + data.length > total) return reply(res, {}, 400)
    if (writing.has(source)) return reply(res, { error: 'Upload in progress. Retry shortly.' }, 409)
    writing.add(source)
    try {
      const exists = db.prepare('SELECT uploader,bytes FROM media WHERE id=?').get(source)
      if (exists)
        return exists.uploader === user ? reply(res, { received: exists.bytes }) : reply(res, {}, 409)
      const part = file + '.' + user + '.part'
      const length = (await stat(part).catch(() => null))?.size || 0
      if (offset !== length && length < total) return reply(res, { received: length })
      if (length !== total) {
        const out = await open(part, 'a', 0o600)
        try {
          await out.writeFile(data)
        } finally {
          await out.close()
        }
      }
      const received = length === total ? total : offset + data.length
      if (received === total) {
        await rename(part, file)
        try {
          db.prepare('INSERT INTO media VALUES(?,?,?,?,?)').run(source, user, total, mime, Date.now())
        } catch (e) {
          await unlink(file).catch(() => {})
          throw e
        }
      }
      return reply(res, { received })
    } finally {
      writing.delete(source)
    }
  }
  const doc = parts[3]
  if (
    !['GET', 'HEAD'].includes(req.method || '') ||
    parts.length !== 5 ||
    (doc !== 'shelf' && (!validID(doc) || !can(doc, user)))
  )
    return reply(res, {}, 403)
  const meta =
    doc === 'shelf'
      ? shelfMedia(db, user, source)
      : db
          .prepare(
            'SELECT bytes,mime FROM media JOIN attachments ON source=media.id WHERE doc=? AND source=?',
          )
          .get(doc, source)
  if (!meta) return reply(res, {}, 404)
  const size = Number(meta.bytes),
    range = req.headers.range
  const chunk = rangeFor(res, size, range)
  if (!chunk) return
  const { start, end } = chunk
  res.writeHead(range ? 206 : 200, {
    'Content-Type': String(meta.mime),
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(file, { start, end })
  stream.on('error', () => res.destroy())
  res.once('close', () => stream.destroy())
  stream.pipe(res)
}

// Keep high-frequency presence transient. Only authenticated peers currently
// in this document receive updates. Edits use the revisioned HTTP endpoint.
type Watch = { id: string; name: string; slot: string; allowed: () => boolean; last: number }
const watchers = new Map<WebSocket, Watch>()
function notify(id: string) {
  const list = [...watchers].filter(([ws, w]) => {
    if (w.id !== id || ws.readyState !== WebSocket.OPEN) return false
    if (w.allowed()) return true
    ws.close(4003, 'Access ended')
    return false
  })
  for (const [ws] of list)
    ws.send(
      JSON.stringify({
        peers: list.filter(([x]) => x !== ws).map(([, v]) => ({ name: v.name, slot: v.slot })),
      }),
    )
}
export function reviewWatchers() {
  for (const [ws, w] of watchers) if (!w.allowed()) ws.close(4003, 'Access ended')
}
export function watch(ws: WebSocket, identity: () => string, can: Access) {
  let alive = true
  const heartbeat = setInterval(() => {
    if (!alive || !identity()) {
      ws.terminate()
      return
    }
    alive = false
    ws.ping()
  }, 22000)
  ws.on('error', () => ws.terminate())
  ws.on('pong', () => (alive = true))
  ws.on('message', (raw) => {
    const member = watchers.get(ws)
    if (!member) {
      const id = raw.toString(),
        name = identity()
      if (!name || !validID(id) || !can(id, name)) {
        ws.close(4003, 'Access ended')
        return
      }
      watchers.set(ws, {
        id,
        name,
        slot: randomBytes(5).toString('hex'),
        last: 0,
        allowed: () => identity() === name && can(id, name),
      })
      notify(id)
      return
    }
    const now = Date.now()
    if (now - member.last < 32) return
    member.last = now
    if (!member.allowed()) return ws.close(4003, 'Access ended')
    let input
    try {
      input = JSON.parse(raw.toString())
    } catch {
      return
    }
    const coordinate = (n: unknown) => typeof n === 'number' && Math.abs(n) <= 2000000
    const point = coordinate(input?.x) && coordinate(input?.y) ? { x: input.x, y: input.y } : null
    const time = coordinate(input?.at) && input.at >= 0 && input.at <= 86400 ? input.at : null
    const msg = JSON.stringify({ slot: member.slot, point, time })
    for (const [peer, w] of watchers)
      if (
        peer !== ws &&
        w.id === member.id &&
        peer.readyState === WebSocket.OPEN &&
        peer.bufferedAmount < 32768 &&
        w.allowed()
      )
        peer.send(msg)
  })
  ws.on('close', () => {
    clearInterval(heartbeat)
    const w = watchers.get(ws)
    watchers.delete(ws)
    if (w) notify(w.id)
  })
}
