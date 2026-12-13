import type { DatabaseSync as DB } from 'node:sqlite'
import { creditSchema } from '../src/suite/credit'
import { join } from 'node:path'
import { unlink } from 'node:fs/promises'
import { validID, names } from '../src/suite/model'

export function shelfTables(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS shelf(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, app TEXT NOT NULL,
    folder INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, bpm REAL);
  CREATE INDEX IF NOT EXISTS shelf_by_folder ON shelf(folder);
  CREATE TABLE IF NOT EXISTS shelf_pins(owner TEXT, item TEXT, PRIMARY KEY(owner,item));
  CREATE TABLE IF NOT EXISTS shelf_terms(item TEXT PRIMARY KEY, doc TEXT NOT NULL);
  CREATE TEMP VIEW shelf_access AS
    SELECT s.*,m.mime,m.bytes,f.owner AS folderOwner,f.guest AS folderGuest
    FROM shelf s JOIN media m ON m.id=s.id LEFT JOIN folders f ON f.id=s.folder;`)
}
const visible = '(owner=$user OR folderOwner=$user OR folderGuest=$user)'
export function shelfMedia(db: DB, user: string, id: string) {
  return db.prepare('SELECT bytes,mime FROM shelf_access WHERE id=$id AND ' + visible).get({ id, user })
}
export function shelfListing(db: DB, user: string) {
  const folders = db
    .prepare('SELECT id,title,owner,guest FROM folders WHERE owner=? OR guest=? ORDER BY title')
    .all(user, user)
  const items = db
    .prepare(
      `SELECT id,name,app,owner,folder,bpm,created,bytes,mime,
   (SELECT doc FROM shelf_terms WHERE item=a.id) AS terms,
   EXISTS(SELECT 1 FROM shelf_pins WHERE owner=$user AND item=a.id) AS pinned
   FROM shelf_access a WHERE ${visible} ORDER BY created DESC,id`,
    )
    .all({ user })
  return {
    folders,
    items: items.map(({ terms, ...item }) =>
      typeof terms === 'string' ? { ...item, credit: JSON.parse(terms) } : item,
    ),
  }
}
type Reply = (data: unknown, status?: number) => void
export function shelfAction(db: DB, dir: string, user: string, args: Record<string, unknown>, reply: Reply) {
  const { action, id, app, bpm, folder, peer } = args
  const name = typeof args.name === 'string' ? args.name.trim() : ''
  const checkName = () => name.length > 0 && name.length <= 256 && !/[\u0000-\u001f]/.test(name)
  const denied = () => reply({ error: 'This item is unavailable or only its owner can change it.' }, 403)
  const invalid = () => reply({ error: 'Check the item name and destination folder.' }, 400)
  if (!validID(id)) return invalid()
  if (action === 'add' || action === 'move') {
    if (typeof folder !== 'number' || !Number.isSafeInteger(folder) || folder < 0) return invalid()
    if (folder) {
      const f = db
        .prepare('SELECT owner,guest FROM folders WHERE id=? AND (owner=? OR guest=?)')
        .get(folder, user, user)
      if (!f) return denied()
      // Require the client to acknowledge the current collaborator. Avoid
      // publishing into a folder whose access changed during a long upload.
      if ((f.owner === user ? f.guest : f.owner) !== (peer || null))
        return reply({ error: 'Folder sharing changed. Refresh and check who can open it.' }, 409)
    }
    if (action === 'add') {
      if (typeof app !== 'string' || !Object.hasOwn(names, app) || !checkName()) return invalid()
      if (!db.prepare('SELECT 1 FROM media WHERE id=? AND uploader=?').get(id, user)) return denied()
      const rate = typeof bpm === 'number' && bpm >= 20 && bpm <= 400 ? bpm : null
      const parsed = creditSchema.optional().safeParse(args.credit)
      if (!parsed.success) return invalid()
      db.exec('BEGIN IMMEDIATE')
      try {
        const added = db
          .prepare('INSERT OR IGNORE INTO shelf(id,owner,name,app,folder,created,bpm) VALUES(?,?,?,?,?,?,?)')
          .run(id, user, name, app, folder, Date.now(), rate)
        if (parsed.data) {
          const doc = JSON.stringify(parsed.data)
          const existing = db
            .prepare(
              'SELECT s.folder, t.doc FROM shelf s LEFT JOIN shelf_terms t ON t.item=s.id WHERE s.id=? AND s.owner=?',
            )
            .get(id, user)
          // Repeat uploads can backfill an uncredited private copy. Never
          // publish into a folder or silently overwrite separately edited terms.
          if (
            !existing ||
            (!added.changes &&
              existing.doc !== doc &&
              (existing.folder !== 0 || folder !== 0 || existing.doc !== null))
          ) {
            db.exec('ROLLBACK')
            return reply(
              {
                error:
                  'Account copy has different terms or is in a folder. Review credits on the account shelf before changing them.',
              },
              409,
            )
          }
          if (existing.doc === null) db.prepare('INSERT INTO shelf_terms VALUES(?,?)').run(id, doc)
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    } else if (!db.prepare('UPDATE shelf SET folder=? WHERE id=? AND owner=?').run(folder, id, user).changes)
      return denied()
  } else if (action === 'credit') {
    const parsed = creditSchema.safeParse(args.credit),
      expected = creditSchema.optional().safeParse(args.expected)
    if (!parsed.success || !expected.success) return invalid()
    const row = db
      .prepare('SELECT doc FROM shelf s LEFT JOIN shelf_terms t ON t.item=s.id WHERE s.id=? AND s.owner=?')
      .get(id, user)
    if (!row) return denied()
    if (row.doc !== (expected.data ? JSON.stringify(expected.data) : null))
      return reply({ error: 'Credits changed. Refresh and review the current terms.' }, 409)
    db.prepare('INSERT OR REPLACE INTO shelf_terms VALUES(?,?)').run(id, JSON.stringify(parsed.data))
  } else if (action === 'rename') {
    if (!checkName()) return invalid()
    if (!db.prepare('UPDATE shelf SET name=? WHERE id=? AND owner=?').run(name, id, user).changes)
      return denied()
  } else if (action === 'remove') {
    db.exec('BEGIN IMMEDIATE')
    let discard = false
    try {
      if (!db.prepare('DELETE FROM shelf WHERE id=? AND owner=?').run(id, user).changes) {
        db.exec('ROLLBACK')
        return denied()
      }
      db.prepare('DELETE FROM shelf_pins WHERE item=?').run(id)
      db.prepare('DELETE FROM shelf_terms WHERE item=?').run(id)
      // Already embedded versions are independent of the shelf entry.
      discard = !!db
        .prepare('DELETE FROM media WHERE id=? AND NOT EXISTS(SELECT 1 FROM attachments WHERE source=?)')
        .run(id, id).changes
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    if (discard) void unlink(join(dir, 'media', id)).catch(() => {})
  } else if (action === 'pin' || action === 'unpin') {
    if (!shelfMedia(db, user, id)) return denied()
    if (action === 'pin') db.prepare('INSERT OR IGNORE INTO shelf_pins VALUES(?,?)').run(user, id)
    else db.prepare('DELETE FROM shelf_pins WHERE owner=? AND item=?').run(user, id)
  } else return invalid()
  return reply(shelfListing(db, user))
}
