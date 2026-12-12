import type { DatabaseSync } from 'node:sqlite'
import { change, requestSchema, subject, type Note, type Page } from '../src/review/model'

export function reviewTables(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS review_seen(owner TEXT,song TEXT,stamp INTEGER,PRIMARY KEY(owner,song))',
  )
  if (!db.prepare("SELECT 1 FROM pragma_table_info('notes') WHERE name='stamp'").get()) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(
        'ALTER TABLE notes ADD COLUMN extra TEXT; ALTER TABLE notes ADD COLUMN stamp INTEGER; ALTER TABLE notes ADD COLUMN actor TEXT; ALTER TABLE notes ADD COLUMN removed INTEGER DEFAULT 0; UPDATE notes SET stamp=created,actor=author; COMMIT',
      )
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS review_order ON notes(song,stamp)')
}
function decode(row: Record<string, unknown>): Note {
  const { song, extra, removed, ...note } = row
  return {
    ...note,
    ...(extra ? JSON.parse(String(extra)) : {}),
    ...(removed ? { removed: true } : {}),
  } as Note
}
export function review(db: DatabaseSync, id: string, user: string, input: unknown): Page {
  const parsed = requestSchema.safeParse(input)
  if (!parsed.success) throw Error('Check the message or shorten the markup.')
  const action = parsed.data
  const last = Number(db.prepare('SELECT max(stamp) AS stamp FROM notes WHERE song=?').get(id)?.stamp || 0)
  let stamp = last,
    focus: number | undefined
  if (action.action === 'list') {
    if (action.since === last) return { stamp }
  } else {
    if (
      action.action === 'post' &&
      action.anchor &&
      action.anchor.kind !== db.prepare('SELECT kind FROM access WHERE id=?').get(id)?.kind
    )
      throw Error('This note belongs to a different workspace.')
    const target = subject(action)
    const row = target && db.prepare('SELECT * FROM notes WHERE song=? AND seq=?').get(id, target)
    const count = Number(db.prepare('SELECT count(*) AS n FROM notes WHERE song=? AND removed=0').get(id)!.n)
    stamp = Math.max(last + 1, Date.now())
    const next = change(row ? decode(row) : undefined, action, user, 0, stamp, count)
    const { seq, message, created, actor, author, removed, stamp: when, ...data } = next
    const extra = JSON.stringify(data)
    if (!seq) {
      const size = Number(
        db
          .prepare('SELECT coalesce(sum(length(extra)),0) AS n FROM notes WHERE song=? AND removed=0')
          .get(id)!.n,
      )
      if (size + extra.length > 6 * 1024 * 1024)
        throw Error('This project has reached its review storage limit.')
      const result = db
        .prepare('INSERT INTO notes(song,author,message,created,extra,stamp,actor) VALUES(?,?,?,?,?,?,?)')
        .run(id, author, message, created, extra, when, actor)
      focus = next.parent || Number(result.lastInsertRowid)
    } else {
      db.prepare('UPDATE notes SET message=?,extra=?,stamp=?,actor=?,removed=? WHERE song=? AND seq=?').run(
        message,
        extra,
        when,
        actor,
        removed ? 1 : 0,
        id,
        seq,
      )
      focus = next.parent || seq
    }
  }
  db.prepare(
    'INSERT INTO review_seen VALUES(?,?,?) ON CONFLICT(owner,song) DO UPDATE SET stamp=max(excluded.stamp,stamp)',
  ).run(user, id, stamp)
  // Keep a removed root only while someone else's replies are still visible.
  const rows = db
    .prepare(
      "SELECT * FROM notes WHERE song=? AND (removed=0 OR seq IN (SELECT json_extract(extra,'$.parent') FROM notes WHERE song=? AND removed=0)) ORDER BY seq",
    )
    .all(id, id)
  return { stamp, rows: rows.map(decode), focus }
}
