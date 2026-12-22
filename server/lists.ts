import type { DatabaseSync as DB } from 'node:sqlite'

// Favorites, brushes, looks and other small things that follow an account to
// every device. Each is one row, and the latest change to it wins.
export const listLimit = 4 * 1024 * 1024
export function listTables(db: DB) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS lists(owner TEXT,item TEXT,at INTEGER,value TEXT,PRIMARY KEY(owner,item))',
  )
}
const kinds = /^(heart|star|palette|brush|chain|synth|tone|look)\/[^\u0000-\u001f]{1,300}$/
export function shareLists(db: DB, user: string, input: unknown) {
  const items = (input as { items?: unknown } | null)?.items
  if (!items || typeof items !== 'object' || Array.isArray(items)) throw Error('Invalid lists')
  const rows = Object.entries(items).map(([key, row]) => {
    if (!kinds.test(key) || !Array.isArray(row) || row.length !== 2 || !Number.isSafeInteger(row[0]) || row[0] < 0)
      throw Error('Invalid list item')
    return [key, row[0] as number, JSON.stringify(row[1] ?? null)] as const
  })
  // On the same moment, both sides pick the same row, as mergeItems does.
  const put = db.prepare(`INSERT INTO lists VALUES(?,?,?,?) ON CONFLICT(owner,item) DO UPDATE
    SET at=excluded.at,value=excluded.value WHERE excluded.at>at OR (excluded.at=at AND excluded.value>value)`)
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [key, at, value] of rows) put.run(user, key, at, value)
    const total = db
      .prepare('SELECT count(*) AS n,coalesce(sum(length(value)),0) AS size FROM lists WHERE owner=?')
      .get(user)!
    if (Number(total.n) > 20000 || Number(total.size) > listLimit * 2) throw Error('Too many saved items')
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return {
    items: Object.fromEntries(
      db
        .prepare('SELECT item,at,value FROM lists WHERE owner=?')
        .all(user)
        .map((r) => [r.item, [Number(r.at), JSON.parse(String(r.value))]]),
    ),
  }
}
