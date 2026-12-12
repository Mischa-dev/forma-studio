import type { DatabaseSync as DB } from 'node:sqlite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash } from 'node:crypto'
import { validID } from '../src/suite/model'

export function coverTable(db: DB) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS covers(id TEXT PRIMARY KEY,image BLOB,stamp TEXT,custom INTEGER NOT NULL)',
  )
}
export function cloneCover(db: DB, from: string, to: string) {
  db.prepare('INSERT OR IGNORE INTO covers SELECT ?,image,stamp,custom FROM covers WHERE id=?').run(to, from)
}
const limit = 180 * 1024
export async function covers(
  db: DB,
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
  user: string,
  can: (id: string, user: string) => boolean,
) {
  const fail = (code: number) => res.writeHead(code, { 'Cache-Control': 'no-store' }).end()
  if (!validID(id) || !can(id, user)) return fail(403)
  if (req.method === 'GET') {
    const row = db.prepare('SELECT image FROM covers WHERE id=?').get(id)
    if (!row) return fail(404)
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
    res.end(row.image)
    return
  }
  const data: Buffer[] = []
  let n = 0
  for await (const chunk of req) {
    n += chunk.length
    if (n > limit) return fail(413)
    data.push(chunk)
  }
  if (!can(id, user)) return fail(403)
  const row = db
    .prepare(
      'SELECT owner,editor,(SELECT revision FROM documents WHERE id=song) AS revision FROM details WHERE song=?',
    )
    .get(id)
  const mode = req.headers['x-cover']
  if (!row) return fail(404)
  if (mode === 'reset' || mode === 'custom') {
    if (row.owner !== user) return fail(403)
    if (mode === 'reset') {
      db.prepare('DELETE FROM covers WHERE id=?').run(id)
      return fail(204)
    }
  } else if (mode === 'auto') {
    if (row.editor !== user || Number(row.revision || 0) !== Number(req.headers['x-revision']))
      return fail(204)
    if (db.prepare('SELECT 1 FROM covers WHERE id=? AND custom=1').get(id)) return fail(204)
  } else return fail(400)
  const bytes = Buffer.concat(data)
  if (
    n < 12 ||
    req.headers['content-type'] !== 'image/jpeg' ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[2] !== 255 ||
    bytes[n - 2] !== 255 ||
    bytes[n - 1] !== 217
  )
    return fail(400)
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 18)
  db.prepare(
    `INSERT INTO covers(id,image,stamp,custom) VALUES(?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET image=excluded.image,stamp=excluded.stamp,custom=excluded.custom
   WHERE stamp<>excluded.stamp OR custom<>excluded.custom`,
  ).run(id, bytes, digest, Number(mode === 'custom'))
  return fail(204)
}
