import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

export const localCount = '(SELECT count(*) FROM users WHERE NOT EXISTS (SELECT 1 FROM studio_members m WHERE m.name=users.name))'
export function memberTable(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_members(
      issuer TEXT NOT NULL, subject TEXT NOT NULL, name TEXT NOT NULL UNIQUE,
      PRIMARY KEY(issuer,subject))`)
}

// Enable only with a private issuer whose members may all join this studio.
// ID tokens suggest a display name. Only an issuer and subject establish ownership.
export function joinStudio(
  db: DatabaseSync,
  issuer: string,
  subject: string,
  suggested: unknown,
  reserved: Set<string>,
) {
  db.exec('BEGIN IMMEDIATE')
  try {
    memberTable(db)
    const row = db
      .prepare('SELECT name FROM studio_members WHERE issuer=? AND subject=?')
      .get(issuer, subject)
    if (row) {
      if (reserved.has(String(row.name))) throw Error('Conflicting studio binding')
      db.exec('COMMIT')
      return String(row.name)
    }
    let name = typeof suggested === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(suggested) ? suggested : ''
    if (
      !name ||
      reserved.has(name) ||
      db.prepare('SELECT 1 FROM users WHERE name=? COLLATE NOCASE').get(name)
    ) {
      name = 'member-' + randomBytes(10).toString('hex')
    }
    // No password is assigned. Keep the local verifier the same length as a scrypt result.
    db.prepare('INSERT INTO users(name,salt,hash) VALUES(?,?,?)').run(
      name,
      randomBytes(24).toString('hex'),
      randomBytes(64),
    )
    db.prepare('INSERT INTO studio_members(issuer,subject,name) VALUES(?,?,?)').run(issuer, subject, name)
    db.exec('COMMIT')
    return name
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
