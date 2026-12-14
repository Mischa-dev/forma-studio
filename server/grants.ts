import { createHash, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'

const days = 7
const project = z.string().min(1).max(128)
const id = z.string().regex(/^[0-9a-f]{32}$/)
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['create', 'status']), project }),
  z.strictObject({ action: z.literal('revoke'), project, id }),
])

// An owner can have one saved client per project. The bearer is returned once,
// never stored. Revocation also closes an active pipe in this process.
export const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export function projectGrants(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_grants(
    project TEXT PRIMARY KEY, owner TEXT NOT NULL, id TEXT UNIQUE NOT NULL,
    digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL)`)
  const live = new Map<string, () => void>()
  const owns = db.prepare('SELECT 1 FROM access WHERE id=? AND owner=?')
  const find = db.prepare(`SELECT id,digest,expires FROM project_grants
    WHERE project=? AND owner=? AND expires>? AND EXISTS (SELECT 1 FROM access WHERE id=project AND owner=project_grants.owner)`)
  function get(project: string, user: string) {
    return find.get(project, user, Date.now()) as { id: string; digest: string; expires: number } | undefined
  }
  function manage(user: string, data: unknown, reply: (result: unknown, status?: number) => void) {
    const parsed = request.safeParse(data)
    if (!parsed.success) return reply({ error: 'Invalid connection request.' }, 400)
    const entry = parsed.data
    const key = entry.project
    if (!owns.get(key, user)) return reply({ available: false })
    const grant = get(key, user)
    if (entry.action === 'revoke') {
      if (entry.id !== grant?.id) return reply({ error: 'Connection changed. Reopen this panel.' }, 409)
      db.prepare('DELETE FROM project_grants WHERE project=? AND owner=? AND id=?').run(key, user, entry.id)
      live.get(entry.id)?.()
      return reply({ available: true })
    }
    if (entry.action === 'status')
      return reply({ available: true, grant: grant && { id: grant.id, expires: grant.expires } })
    if (grant) return reply({ error: 'Revoke the current connection before creating another.' }, 409)
    const token = 'fg1_' + randomBytes(32).toString('hex')
    const created = { id: randomBytes(16).toString('hex'), expires: Date.now() + days * 86400000 }
    db.prepare(
      'INSERT OR REPLACE INTO project_grants(project,owner,id,digest,expires) VALUES(?,?,?,?,?)',
    ).run(key, user, created.id, digest(token), created.expires)
    return reply({ available: true, grant: created, token })
  }
  function listen(user: string, data: unknown, close: () => void) {
    const result = z.strictObject({ id, project }).safeParse(data)
    if (!result.success) return
    const key = result.data.project
    const g = get(key, user)
    if (!g || g.id !== result.data.id || live.has(g.id)) return
    live.set(g.id, close)
    return {
      key: 'saved:' + g.digest,
      remaining: g.expires - Date.now(),
      current: () => get(key, user)?.id === g.id,
      release: () => {
        if (live.get(g.id) === close) live.delete(g.id)
      },
    }
  }
  return { manage, listen }
}
