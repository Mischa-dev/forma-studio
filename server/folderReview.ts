import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

// Called only for an owner's currently unshared folder. Review *membership*,
// not remote media contents. A renamed or replaced item invalidates the review,
// while ordinary edits to those same collaborative projects do not.
export function folderReview(db: DatabaseSync, folder: number, owner: string, member: string) {
  const current = db
    .prepare('SELECT id, title FROM folders WHERE id=? AND owner=? AND guest IS NULL')
    .get(folder, owner)
  if (!current) return
  const projects = db
    .prepare(
      'SELECT id, name, kind, owner, CASE WHEN owner=? AND guest=? THEN 1 ELSE 0 END AS direct FROM access WHERE folder=? ORDER BY id',
    )
    .all(owner, member, folder)
  const files = db.prepare('SELECT id, name, owner FROM shelf WHERE folder=? ORDER BY id').all(folder)
  const version = createHash('sha256')
    .update(JSON.stringify([owner, member, current, projects, files]))
    .digest('hex')
  return {
    folder,
    title: current.title,
    member,
    version,
    projects: projects.map((row) => ({ name: row.name, kind: row.kind, direct: !!row.direct })),
    files: files.map((row) => row.name),
  }
}
